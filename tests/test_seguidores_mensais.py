import json

import pytest

from src import config, seguidores_mensais as sm
from src.coleta import ErroColeta

CAB = "02 - Rede,02 - Rede local post,01 - Data,03 - Link,05 - Seguidores - Evolução,06 - Seguidores - Novos,07 - % Ano\n"


def _csv(*linhas: str) -> bytes:
    return (CAB + "\n".join(linhas) + "\n").encode("utf-8")


def test_mes_e_rede():
    assert sm._mes(" janeiro de 2017") == "2017-01"
    assert sm._mes("março de 2026") == "2026-03"
    assert sm._mes("lixo") is None and sm._mes(None) is None
    assert sm._rede("Rede X") == "X" and sm._rede("Tiktok") == "TikTok" and sm._rede("Linkedin") == "LinkedIn"
    assert sm._rede("Kwai") == "Kwai" and sm._rede("Orkut") is None


def test_ler_csv_corte_milhar_e_negativo():
    df = sm._ler_csv(_csv(
        "Instagram,, maio de 2025,,100.000,5,",      # antes do corte (2025-06)
        "Instagram,, junho de 2025,,101.500,1.500,",
        "Instagram,, julho de 2025,,101.000,-500,",
        "Rede X,, julho de 2025,,,,",                # seguidores vazio: n/d, não vira zero
    ))
    assert df["mes"].tolist() == ["2025-06", "2025-07"]
    assert df["seguidores"].tolist() == [101500, 101000]
    assert df["saldo"].tolist() == [1500, -500]


def test_ler_csv_repetido_vale_o_ultimo_e_rede_desconhecida_ignorada():
    df = sm._ler_csv(_csv(
        "Facebook,, junho de 2025,,10,1,", "Facebook,, junho de 2025,,12,2,", "Orkut,, junho de 2025,,9,1,",
    ))
    assert len(df) == 1 and df.iloc[0]["seguidores"] == 12


def test_cabecalho_inesperado_falha():
    with pytest.raises(ErroColeta):
        sm._ler_csv(b"a,b\n1,2\n")


def test_conferir_avisa_lacuna_e_divergencia(capsys):
    df = sm._ler_csv(_csv(
        "Threads,, junho de 2025,,100,10,", "Threads,, setembro de 2025,,130,30,", "Threads,, outubro de 2025,,140,99,",
    ))
    sm._conferir(df)
    saida = capsys.readouterr().out
    assert "2025-07" in saida and "2025-08" in saida      # lacuna
    assert "2025-10" in saida                              # saldo 99 != 140-130


def test_tarefa_grava_json_e_nao_apaga_em_falha(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "PASTA_DADOS", tmp_path)
    monkeypatch.setattr(sm, "_baixar_csv", lambda *_: _csv("Bluesky,, junho de 2025,,50,3,"))
    resumo = sm.atualizar_seguidores_mensais.fn()
    obj = json.loads((tmp_path / sm.ARQUIVO).read_text(encoding="utf-8"))
    assert obj["colunas"] == sm.COLUNAS and obj["linhas"] == [["Bluesky", "2025-06", 50, 3]]
    assert resumo["redes"] == ["Bluesky"] and resumo["meses"] == 1

    monkeypatch.setattr(sm, "_baixar_csv", lambda *_: _csv("Bluesky,, maio de 2020,,50,3,"))  # tudo antes do corte
    with pytest.raises(ErroColeta):
        sm.atualizar_seguidores_mensais.fn()
    assert json.loads((tmp_path / sm.ARQUIVO).read_text(encoding="utf-8")) == obj  # intacto
