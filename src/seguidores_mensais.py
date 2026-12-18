"""Seguidores mensais: lê a planilha de registro mensal e grava `docs/dados/seguidores_mensais.json`.

A planilha traz uma linha por rede e mês fechado (`01 - Data` = "novembro de 2026"):
`05 - Seguidores - Evolução` é o acumulado no fim do mês e `06 - Seguidores - Novos` é o saldo
líquido do mês (pode ser negativo; não separa novos de perdas). É a fonte de verdade do histórico
mensal, então o JSON é reescrito por inteiro a cada rodada (só de `DATA_INICIO_DADOS` em diante).
Regras:
- célula vazia é n/d, nunca zero; mês repetido na mesma rede vale o último;
- falha de leitura ou planilha sem dados nunca apaga o JSON publicado (o flow mantém o anterior);
- a planilha é somente leitura.
"""
import io
import re

import pandas as pd
from prefect import task

from config.redes import NOMES_CANONICOS
from src import config
from src.carga import _gravar_json
from src.coleta import ErroColeta, _baixar_csv, _com_retry
from src.transformacao.limpeza import MESES, _para_float

ARQUIVO = "seguidores_mensais.json"
COLUNAS = ["rede", "mes", "seguidores", "saldo"]  # mes = "AAAA-MM"
COL_REDE, COL_MES, COL_SEGUIDORES, COL_SALDO = (
    "02 - Rede", "01 - Data", "05 - Seguidores - Evolução", "06 - Seguidores - Novos",
)
# redes que só existem nesta planilha (não estão em NOMES_CANONICOS)
REDES_EXTRAS = {"kwai": "Kwai", "pinterest": "Pinterest"}
_RE_MES = re.compile(r"^\s*([a-zçã]+)\s+de\s+(\d{4})\s*$", re.IGNORECASE)


def _rede(valor) -> str | None:
    chave = str(valor).strip().lower()
    return NOMES_CANONICOS.get(chave) or REDES_EXTRAS.get(chave)


def _mes(valor) -> str | None:
    """'novembro de 2026' -> '2026-11'; ilegível -> None."""
    m = _RE_MES.match(str(valor)) if isinstance(valor, str) else None
    numero = MESES.get(m.group(1).lower()) if m else None
    return f"{m.group(2)}-{numero:02d}" if numero else None


def _mes_anterior(mes: str) -> str:
    ano, n = int(mes[:4]), int(mes[5:])
    return f"{ano - 1}-12" if n == 1 else f"{ano}-{n - 1:02d}"


def _ler_csv(conteudo: bytes) -> pd.DataFrame:
    """CSV exportado -> (rede, mes, seguidores, saldo), só de DATA_INICIO_DADOS em diante."""
    bruto = pd.read_csv(io.BytesIO(conteudo), dtype=str, encoding="utf-8-sig")
    bruto.columns = [str(c).strip() for c in bruto.columns]
    faltando = [c for c in (COL_REDE, COL_MES, COL_SEGUIDORES, COL_SALDO) if c not in bruto.columns]
    if faltando:
        raise ErroColeta(
            f"Planilha de seguidores mensais com cabeçalho inesperado: faltam as colunas {faltando}. "
            "A leitura foi interrompida; o seguidores_mensais.json anterior foi mantido."
        )
    df = pd.DataFrame({
        "rede": bruto[COL_REDE].map(_rede),
        "mes": bruto[COL_MES].map(_mes),
        "seguidores": bruto[COL_SEGUIDORES].map(_para_float),
        "saldo": bruto[COL_SALDO].map(_para_float),
    })
    desconhecidas = sorted(set(bruto.loc[df["rede"].isna(), COL_REDE].dropna().astype(str)))
    if desconhecidas:
        print(f"Aviso: redes ignoradas na planilha de seguidores mensais (nome desconhecido): {desconhecidas}")
    ilegiveis = int((df["mes"].isna() & bruto[COL_MES].notna()).sum())
    if ilegiveis:
        print(f"Aviso: {ilegiveis} linha(s) da planilha de seguidores mensais com mês ilegível; ignoradas.")
    df = df.dropna(subset=["rede", "mes", "seguidores"])
    df = df[df["seguidores"] >= 0]
    repetidas = int(df.duplicated(["rede", "mes"], keep="last").sum())
    if repetidas:
        print(f"Aviso: {repetidas} mês(es) repetido(s) na mesma rede; vale a última linha.")
    df = df.drop_duplicates(["rede", "mes"], keep="last")
    df = df[df["mes"] >= config.DATA_INICIO_DADOS[:7]]
    df = df.sort_values(["rede", "mes"]).reset_index(drop=True)
    df["seguidores"] = df["seguidores"].astype("int64")
    df["saldo"] = pd.Series([None if pd.isna(v) else int(v) for v in df["saldo"]], dtype=object, index=df.index)
    return df[COLUNAS]


def _conferir(df: pd.DataFrame) -> None:
    """Avisos (não bloqueiam): meses faltando na série e saldo diferente da diferença entre meses."""
    for rede, g in df.groupby("rede"):
        valor = dict(zip(g["mes"], g["seguidores"]))
        meses = sorted(valor)
        faltam = []
        for atual, proximo in zip(meses, meses[1:]):
            m = _mes_anterior(proximo)
            while m > atual:
                faltam.append(m)
                m = _mes_anterior(m)
        if faltam:
            print(f"Aviso: {rede}: mês(es) sem registro entre {meses[0]} e {meses[-1]}: {sorted(faltam)}")
        diverge = [
            m for m, s in zip(g["mes"], g["saldo"])
            if s is not None and _mes_anterior(m) in valor and valor[m] - valor[_mes_anterior(m)] != s
        ]
        if diverge:
            print(f"Aviso: {rede}: saldo da planilha difere da diferença entre meses em {diverge}.")


@task(name="Atualizar seguidores mensais", log_prints=True, retries=1, retry_delay_seconds=60)
def atualizar_seguidores_mensais() -> dict:
    """Lê a planilha mensal e reescreve o JSON. Levanta erro se indisponível; o flow mantém o anterior."""
    conteudo = _com_retry(
        lambda: _baixar_csv(config.SPREADSHEET_ID_SEGUIDORES_MENSAIS, config.GID_SEGUIDORES_MENSAIS),
        "baixar planilha de seguidores mensais",
    )
    tabela = _ler_csv(conteudo)
    if tabela.empty:
        raise ErroColeta("A planilha de seguidores mensais não trouxe nenhum registro válido no período.")
    _conferir(tabela)
    _gravar_json(config.PASTA_DADOS / ARQUIVO, {"colunas": COLUNAS, "linhas": tabela.astype(object).values.tolist()})
    resumo = {
        "inicio": tabela["mes"].min(), "fim": tabela["mes"].max(),
        "meses": int(tabela["mes"].nunique()), "redes": sorted(tabela["rede"].unique()),
    }
    print(f"Seguidores mensais: {len(tabela)} registros, {resumo['inicio']} a {resumo['fim']}, {len(resumo['redes'])} redes.")
    return resumo
