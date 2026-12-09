import pandas as pd

from src.transformacao.limpeza import limpar
from src.transformacao.metricas import (
    adicionar_metricas, agregado_conteudos, crescimento_seguidores, taxa_consolidada,
    variacao_pct, variacao_pp,
)
from src.transformacao.publicacoes import preparar_publicacoes


def _base(bruto):
    df, _ = limpar(bruto)
    df, _ = preparar_publicacoes(df)
    return adicionar_metricas(df)


def test_engajamento_e_taxa_com_denominador(bruto):
    df = _base(bruto)
    ig = df[df["link"] == "https://ig.com/1"].iloc[0]  # 10+2+3 (salvos fora) sobre 'Mtrc - Alcance' 100 (= visualizações)
    assert ig["engajamento"] == 15
    assert ig["denominador_tipo"] == "visualizações"
    assert ig["taxa_engajamento"] == 15.0


def test_sem_visualizacoes_usa_impressoes_e_sem_parcelas_fica_na(bruto):
    df = _base(bruto)
    bs = df[df["link"] == "https://bs.com/1"].iloc[0]
    assert pd.isna(bs["engajamento"])            # NA, não 0
    assert bs["denominador_tipo"] == "impressões"
    assert pd.isna(bs["taxa_engajamento"])


def test_variacao_anterior_zero_nao_calculavel():
    assert variacao_pct(10, 0) is None
    assert variacao_pct(10, None) is None
    assert variacao_pct(110, 100) == 10.0
    assert variacao_pct(50, 100) == -50.0
    assert variacao_pp(12.5, 10.0) == 2.5
    assert crescimento_seguidores(50, 1000) == 5.0
    assert crescimento_seguidores(50, 0) is None


def test_taxa_consolidada_so_com_bases_compativeis():
    df = pd.DataFrame({
        "engajamento": pd.array([10, 20], dtype="Float64"),
        "denominador_valor": pd.array([100, 300], dtype="Float64"),
        "denominador_tipo": ["visualizações", "visualizações"],
    })
    r = taxa_consolidada(df)
    assert r["taxa"] == 30 / 400 * 100 and r["denominador_tipo"] == "visualizações"
    df.loc[1, "denominador_tipo"] = "impressões"
    r = taxa_consolidada(df)
    assert r["taxa"] is None and "incompat" in r["motivo"]


def test_agregado_traz_n_inclusive_grupo_de_um_post(bruto):
    df = _base(bruto)
    ag = agregado_conteudos(df)
    assert (ag["n"] >= 1).all()
    linha = ag[(ag["rede"] == "Bluesky")].iloc[0]
    assert linha["n"] == 1 and linha["engajamento_n"] == 0 and pd.isna(linha["engajamento_mediana"])


# ----------------------------------------------------------------------------- Índice de Desempenho
def _indice(linhas):
    from src.transformacao.metricas import adicionar_indice_desempenho
    cols = ["compartilhamentos", "comentarios", "curtidas", "visualizacoes"]
    df = pd.DataFrame(linhas, columns=cols).astype("Float64")
    return adicionar_indice_desempenho(df)


def test_indice_reproduz_formula_da_planilha():
    # 1 compartilhamento, 0 comentário, 1,5 curtida... : usa valores redondos da fórmula AV/AW/AX
    df = _indice([[2, 4, 10, 1000]])
    r = df.iloc[0]
    assert abs(r["interacao_composta"] - (2 * 0.0875 + 4 * 0.125 + 10 * 0.025)) < 1e-9  # 0,925
    assert abs(r["alcance_composto"] - 12.5) < 1e-9
    assert abs(r["indice_desempenho"] - 13.425) < 1e-9
    assert bool(r["indice_completo"])


def test_indice_parcela_vazia_conta_zero_como_na_planilha():
    df = _indice([[None, None, 5, None], [None, None, None, 800], [None, None, None, None]])
    so_curtidas, so_views, nada = df.iloc[0], df.iloc[1], df.iloc[2]
    assert abs(so_curtidas["indice_desempenho"] - 0.125) < 1e-9
    assert pd.isna(so_curtidas["alcance_composto"])
    assert abs(so_views["indice_desempenho"] - 10.0) < 1e-9
    assert pd.isna(so_views["interacao_composta"])
    assert pd.isna(nada["indice_desempenho"])  # sem nenhuma métrica: NA, nunca 0
    assert not df["indice_completo"].any()
