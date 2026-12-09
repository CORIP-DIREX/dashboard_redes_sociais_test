"""Regras de cálculo da proposta. Funções puras: sem I/O.

- Engajamento básico = curtidas + comentários + compartilhamentos (salvos e demais ficam fora).
  Só é calculado com as TRÊS parcelas presentes (`engajamento_completo`); com parcela faltando
  é dado INCOMPLETO (ex.: Stories do Instagram não trazem curtidas) e fica NA, nunca um valor
  menor disfarçado. A soma parcial é guardada em `engajamento_parcial` (não publicada).
- Taxa = engajamento ÷ denominador × 100; denominador = visualizações (coluna 'Mtrc - Alcance',
  que na origem equivale a visualizações), senão impressões (valor > 0), sempre acompanhado de
  `denominador_tipo`. A planilha não traz alcance de contas únicas.
- Nunca soma visualizações e impressões num total único.
"""
import pandas as pd

from src import config

PARCELAS_ENGAJAMENTO = ["curtidas", "comentarios", "compartilhamentos"]
# Base das taxas consolidadas (resumo diário e agregado de conteúdos)
BASE_TAXA_CONSOLIDADA = "visualizações"
ORDEM_DENOMINADOR = [
    ("visualizacoes", "visualizações"),
    ("impressoes", "impressões"),
]


def adicionar_metricas(df: pd.DataFrame) -> pd.DataFrame:
    """Acrescenta engajamento, denominador_valor, denominador_tipo e taxa_engajamento."""
    df = df.copy()
    parcelas = df[PARCELAS_ENGAJAMENTO]
    df["engajamento_completo"] = parcelas.notna().all(axis=1)
    df["engajamento_parcial"] = parcelas.sum(axis=1, min_count=1).astype("Float64")
    df["engajamento"] = df["engajamento_parcial"].where(df["engajamento_completo"]).astype("Float64")

    valor = pd.Series(pd.NA, index=df.index, dtype="Float64")
    tipo = pd.Series(None, index=df.index, dtype="object")
    for coluna, nome in ORDEM_DENOMINADOR:
        usar = valor.isna() & df[coluna].notna() & (df[coluna].fillna(0) > 0)
        valor = valor.where(~usar, df[coluna])
        tipo = tipo.where(~usar, nome)
    df["denominador_valor"] = valor
    df["denominador_tipo"] = tipo
    df["taxa_engajamento"] = (df["engajamento"] / valor * 100).astype("Float64")
    return df


PARCELAS_INTERACAO_COMPOSTA = ["compartilhamentos", "comentarios", "curtidas"]


def adicionar_indice_desempenho(df: pd.DataFrame, pesos: dict | None = None) -> pd.DataFrame:
    """Acrescenta `interacao_composta`, `alcance_composto` e `indice_desempenho`.

    Reproduz as colunas AV/AW/AX da planilha ("Repercussão Composta" = Índice de Desempenho).
    Como na fórmula da origem, parcela vazia conta como zero; cada componente só fica NA se
    TODAS as suas parcelas forem NA, e o índice só fica NA se os dois componentes forem NA.
    `indice_completo` marca os posts com as quatro métricas presentes (comparação justa).
    """
    pesos = pesos or config.PESOS_INDICE
    df = df.copy()
    inter = df[PARCELAS_INTERACAO_COMPOSTA]
    df["interacao_composta"] = sum(
        inter[c].astype("Float64").fillna(0) * pesos[c] for c in PARCELAS_INTERACAO_COMPOSTA
    ).where(inter.notna().any(axis=1)).astype("Float64")
    df["alcance_composto"] = (df["visualizacoes"].astype("Float64") * pesos["visualizacoes"]).astype("Float64")
    comp = df[["interacao_composta", "alcance_composto"]]
    df["indice_desempenho"] = comp.sum(axis=1, min_count=1).astype("Float64")
    df["indice_completo"] = df[PARCELAS_INTERACAO_COMPOSTA + ["visualizacoes"]].notna().all(axis=1)
    return df


def _com_indice(df: pd.DataFrame) -> pd.DataFrame:
    """Garante as colunas do índice (chamadores antigos/testes passam a base sem elas)."""
    return df if "indice_desempenho" in df else adicionar_indice_desempenho(df)


def taxa_consolidada(df: pd.DataFrame) -> dict:
    """Σ engajamento ÷ Σ denominador × 100, só com bases compatíveis (mesmo tipo)."""
    base = df[df["engajamento"].notna() & df["denominador_valor"].notna()]
    if base.empty:
        return {"taxa": None, "denominador_tipo": None, "n": 0, "motivo": "sem base"}
    tipos = sorted(base["denominador_tipo"].unique())
    if len(tipos) > 1:
        return {"taxa": None, "denominador_tipo": None, "n": len(base),
                "motivo": f"bases incompatíveis: {tipos}"}
    taxa = float(base["engajamento"].sum() / base["denominador_valor"].sum() * 100)
    return {"taxa": taxa, "denominador_tipo": tipos[0], "n": len(base), "motivo": None}


def variacao_pct(atual, anterior) -> float | None:
    """(atual − anterior) ÷ anterior × 100; anterior zero/ausente -> None (não calculável)."""
    if atual is None or anterior is None or pd.isna(atual) or pd.isna(anterior) or anterior == 0:
        return None
    return float((atual - anterior) / anterior * 100)


def variacao_pp(atual, anterior) -> float | None:
    """Diferença de taxas em pontos percentuais."""
    if atual is None or anterior is None or pd.isna(atual) or pd.isna(anterior):
        return None
    return float(atual - anterior)


def crescimento_seguidores(saldo_liquido, seguidores_inicio) -> float | None:
    """Saldo líquido ÷ seguidores no início × 100."""
    return variacao_pct_base(saldo_liquido, seguidores_inicio)


def variacao_pct_base(numerador, base) -> float | None:
    if numerador is None or base is None or pd.isna(numerador) or pd.isna(base) or base == 0:
        return None
    return float(numerador / base * 100)


def _ultimo(serie: pd.Series):
    validos = serie.dropna()
    return validos.iloc[-1] if len(validos) else pd.NA


COLUNAS_SOMA_DIARIA = [
    "visualizacoes", "impressoes", "curtidas", "comentarios", "compartilhamentos",
    "salvos", "cliques_link", "engajamento",
    "interacao_composta", "alcance_composto", "indice_desempenho",
]


def resumo_diario(df: pd.DataFrame) -> pd.DataFrame:
    """Rede × dia (data de PUBLICAÇÃO do post; a planilha não traz série diária da conta).

    - Somas com `min_count=1`: dia sem nenhum valor fica NA (não 0).
    - `posts_com_visualizacoes` e `posts_engajamento` são os n que sustentam média/mediana por
      publicação (sem diluir por posts que não têm a métrica).
    - `taxa_num`/`taxa_den`: Σ engajamento ÷ Σ visualizações só dos posts com as duas coisas, para o
      front recalcular a taxa consolidada em qualquer período/granularidade.
    - Seguidores: último valor do dia (a planilha atual não os traz: coluna toda NA).
    - Visualizações e impressões ficam em colunas separadas (nunca somados entre si).
    """
    d = _com_indice(df).sort_values(["rede", "data", "linha_planilha"]).copy()
    base_taxa = d["engajamento"].notna() & (d["denominador_tipo"] == BASE_TAXA_CONSOLIDADA)
    d["taxa_num"] = d["engajamento"].where(base_taxa)
    d["taxa_den"] = d["denominador_valor"].where(base_taxa)
    d["tem_visualizacoes"] = d["visualizacoes"].notna() & d["eh_post"]
    d["tem_engajamento"] = d["engajamento"].notna() & d["eh_post"]
    d["tem_indice"] = d["indice_desempenho"].notna() & d["eh_post"]
    g = d.groupby(["rede", "data"], sort=True)
    return pd.DataFrame({
        "posts": g["eh_post"].sum(),
        "posts_com_visualizacoes": g["tem_visualizacoes"].sum(),
        "posts_engajamento": g["tem_engajamento"].sum(),
        "posts_indice": g["tem_indice"].sum(),
        "seguidores": g["seguidores"].agg(_ultimo),
        "seguidores_novos": g["seguidores_novos"].agg(_ultimo),
        **{c: g[c].sum(min_count=1) for c in COLUNAS_SOMA_DIARIA},
        "taxa_num": g["taxa_num"].sum(min_count=1),
        "taxa_den": g["taxa_den"].sum(min_count=1),
    }).reset_index()


def _taxa_grupo(g: pd.DataFrame) -> tuple[float | None, int]:
    """Taxa consolidada do grupo: Σ engajamento ÷ Σ visualizações (só posts com ambos)."""
    b = g[g["engajamento"].notna() & (g["denominador_tipo"] == BASE_TAXA_CONSOLIDADA)]
    den = float(b["denominador_valor"].sum()) if len(b) else 0.0
    return (float(b["engajamento"].sum()) / den * 100 if den > 0 else None), int(len(b))


def agregado_conteudos(df: pd.DataFrame) -> pd.DataFrame:
    """Tema × formato × rede (só publicações): n, soma, média e mediana. `n` em todo grupo.

    `taxa_consolidada` = Σ engajamento ÷ Σ visualizações (forma correta de agregar taxas);
    `taxa_engajamento_*` são estatísticas das taxas por publicação."""
    df = _com_indice(df)
    posts = df[df["eh_post"]]
    registros = []
    for (tema, formato, rede), g in posts.groupby(["tema", "formato", "rede"], sort=True):
        reg = {"tema": tema, "formato": formato, "rede": rede, "n": int(len(g))}
        for metrica in ("engajamento", "visualizacoes", "taxa_engajamento", "indice_desempenho"):
            s = g[metrica].dropna().astype(float)
            reg[f"{metrica}_n"] = int(len(s))
            reg[f"{metrica}_soma"] = float(s.sum()) if len(s) and metrica != "taxa_engajamento" else None
            reg[f"{metrica}_media"] = float(s.mean()) if len(s) else None
            reg[f"{metrica}_mediana"] = float(s.median()) if len(s) else None
        reg["taxa_consolidada"], reg["taxa_consolidada_n"] = _taxa_grupo(g)
        registros.append(reg)
    return pd.DataFrame(registros)
