import json
from datetime import date

import pandas as pd

from src import config, seguidores


def _csv(tmp_path, texto):
    caminho = tmp_path / "seguidores.csv"
    caminho.write_text(texto, encoding="utf-8")
    return caminho


def test_csv_largo_vira_longo_sem_celulas_vazias(tmp_path):
    df = seguidores._ler_csv(_csv(tmp_path, "data,instagram,x,youtube\n2026-12-08,100,,1500000\n2026-12-09,110,,1500000\n"))
    assert set(df["rede"]) == {"Instagram", "YouTube"}  # X vazio não vira linha nem zero
    assert len(df) == 4


def test_ganho_so_entre_dias_consecutivos():
    base = pd.DataFrame({"rede": "Instagram", "data": [date(2026, 12, 8), date(2026, 12, 9), date(2026, 12, 12)], "seguidores": [100, 130, 200]})
    r = seguidores._com_ganho(base)
    assert r["ganho"].tolist()[0] is None          # sem dia anterior
    assert r["ganho"].tolist()[1] == 30
    assert r["ganho"].tolist()[2] is None          # lacuna de 3 dias: não calculável


def test_ganho_negativo_e_preservado():
    base = pd.DataFrame({"rede": "Bluesky", "data": [date(2026, 12, 8), date(2026, 12, 9)], "seguidores": [6466, 6465]})
    assert seguidores._com_ganho(base)["ganho"].tolist()[1] == -1


def test_mesclar_csv_vale_e_celula_vazia_nao_apaga(tmp_path):
    publicado = pd.DataFrame({"rede": ["Instagram", "X"], "data": [date(2026, 12, 8)] * 2, "seguidores": [100, 50]})
    csv = seguidores._ler_csv(_csv(tmp_path, "data,instagram,x\n2026-12-08,105,\n2026-12-09,120,\n"))
    r = seguidores.mesclar(publicado, csv).set_index(["rede", "data"])
    assert r.loc[("Instagram", date(2026, 12, 8)), "seguidores"] == 105   # CSV vence
    assert r.loc[("X", date(2026, 12, 8)), "seguidores"] == 50           # vazio no CSV não apaga o publicado
    assert r.loc[("Instagram", date(2026, 12, 9)), "ganho"] == 15


def test_corte_de_data_inicio():
    antigo = pd.DataFrame({"rede": "Instagram", "data": [date(2025, 5, 31)], "seguidores": [1]})
    assert seguidores.mesclar(antigo, antigo.iloc[0:0]).empty


def test_sem_csv_mantem_json_anterior(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CSV_SEGUIDORES", tmp_path / "nao_existe.csv")
    monkeypatch.setattr(config, "PASTA_DADOS", tmp_path)
    anterior = tmp_path / seguidores.ARQUIVO
    anterior.write_text(json.dumps({"colunas": seguidores.COLUNAS, "linhas": [["X", "2026-12-08", 5, None]]}), encoding="utf-8")
    assert seguidores.atualizar_seguidores_diarios.fn() is None
    assert json.loads(anterior.read_text(encoding="utf-8"))["linhas"] == [["X", "2026-12-08", 5, None]]


def test_atualizar_grava_json(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CSV_SEGUIDORES", _csv(tmp_path, "data,instagram\n2026-12-08,100\n2026-12-09,110\n"))
    monkeypatch.setattr(config, "PASTA_DADOS", tmp_path)
    resumo = seguidores.atualizar_seguidores_diarios.fn()
    obj = json.loads((tmp_path / seguidores.ARQUIVO).read_text(encoding="utf-8"))
    assert obj["linhas"] == [["Instagram", "2026-12-08", 100, None], ["Instagram", "2026-12-09", 110, 10]]
    assert resumo["dias"] == 2
