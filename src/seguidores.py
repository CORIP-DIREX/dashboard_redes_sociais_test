"""Seguidores diários: lê o CSV do projeto de coleta (local) e acumula em `docs/dados/seguidores_diarios.json`.

O CSV (`dados/seguidores.csv` do projeto `seguidores`) existe só na máquina de quem coleta e não é
versionado. O JSON publicado é o histórico: a cada rodada, os dias do CSV são mesclados nele.
Regras:
- célula vazia no CSV é n/d e **nunca apaga** um valor já publicado; nunca vira zero;
- o ganho diário é (dia - dia anterior) e só existe entre dois dias **consecutivos** preenchidos;
- se o CSV não existir (outra máquina), o JSON anterior é mantido como está.
"""
import json
from datetime import timedelta

import pandas as pd
from prefect import task

from src import config
from src.carga import _gravar_json

COLUNAS = ["rede", "data", "seguidores", "ganho"]
# coluna do CSV -> nome canônico da rede (como em config/redes.py)
REDES_CSV = {
    "instagram": "Instagram", "tiktok": "TikTok", "bluesky": "Bluesky", "facebook": "Facebook",
    "threads": "Threads", "x": "X", "youtube": "YouTube", "pinterest": "Pinterest", "kwai": "Kwai",
}
ARQUIVO = "seguidores_diarios.json"


def _ler_csv(caminho) -> pd.DataFrame:
    """CSV largo (uma linha por data) -> longo (rede, data, seguidores), sem células vazias."""
    bruto = pd.read_csv(caminho, dtype=str)
    if "data" not in bruto.columns:
        raise ValueError(f"CSV de seguidores sem a coluna 'data': {caminho}")
    longo = bruto.melt(id_vars="data", var_name="coluna", value_name="seguidores")
    longo["rede"] = longo["coluna"].str.strip().str.lower().map(REDES_CSV)
    desconhecidas = sorted(set(longo.loc[longo["rede"].isna(), "coluna"]))
    if desconhecidas:
        print(f"Aviso: colunas do CSV de seguidores ignoradas (rede desconhecida): {desconhecidas}")
    longo["data"] = pd.to_datetime(longo["data"], errors="coerce").dt.date
    longo["seguidores"] = pd.to_numeric(longo["seguidores"], errors="coerce")
    longo = longo.dropna(subset=["rede", "data", "seguidores"])
    longo = longo[longo["seguidores"] >= 0]
    return longo[["rede", "data", "seguidores"]].astype({"seguidores": "int64"})


def _ler_publicado(caminho) -> pd.DataFrame:
    if not caminho.exists():
        return pd.DataFrame(columns=["rede", "data", "seguidores"])
    obj = json.loads(caminho.read_text(encoding="utf-8"))
    df = pd.DataFrame(obj.get("linhas", []), columns=obj.get("colunas", COLUNAS))
    df["data"] = pd.to_datetime(df["data"]).dt.date
    return df[["rede", "data", "seguidores"]]


def _com_ganho(df: pd.DataFrame) -> pd.DataFrame:
    """Acrescenta `ganho`: valor do dia menos o do dia anterior, só se o anterior existir (D-1)."""
    df = df.sort_values(["rede", "data"]).reset_index(drop=True)
    valor = {(r, d): s for r, d, s in zip(df["rede"], df["data"], df["seguidores"])}
    ganhos = [
        int(s - valor[(r, d - timedelta(days=1))]) if (r, d - timedelta(days=1)) in valor else None
        for r, d, s in zip(df["rede"], df["data"], df["seguidores"])
    ]
    df["ganho"] = pd.Series(ganhos, dtype=object, index=df.index)  # object: mantém inteiros e None
    return df


def mesclar(publicado: pd.DataFrame, csv: pd.DataFrame) -> pd.DataFrame:
    """Une o histórico publicado e o CSV; para a mesma (rede, data) vale o CSV."""
    junto = pd.concat([publicado, csv], ignore_index=True)
    junto = junto.drop_duplicates(subset=["rede", "data"], keep="last")
    junto = junto[junto["data"] >= pd.Timestamp(config.DATA_INICIO_DADOS).date()]
    return _com_ganho(junto)


@task(name="Atualizar seguidores diários", log_prints=True)
def atualizar_seguidores_diarios() -> dict | None:
    """Mescla o CSV local no JSON de seguidores diários. Devolve um resumo, ou None se o CSV não existe."""
    destino = config.PASTA_DADOS / ARQUIVO
    if not config.CSV_SEGUIDORES.exists():
        print(f"CSV de seguidores não encontrado ({config.CSV_SEGUIDORES}); mantendo {ARQUIVO} anterior.")
        return None
    tabela = mesclar(_ler_publicado(destino), _ler_csv(config.CSV_SEGUIDORES))
    _gravar_json(destino, {"colunas": COLUNAS, "linhas": tabela[COLUNAS].astype(object).values.tolist()})
    resumo = {
        "inicio": str(tabela["data"].min()), "fim": str(tabela["data"].max()),
        "dias": int(tabela["data"].nunique()), "redes": sorted(tabela["rede"].unique()),
    }
    print(f"Seguidores diários: {len(tabela)} registros, {resumo['inicio']} a {resumo['fim']}.")
    return resumo
