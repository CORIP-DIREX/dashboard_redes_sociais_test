"""Configuração central: planilha, caminhos, janelas e limites."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# --- Google Sheets (somente leitura) --- #
CAMINHO_CREDENCIAIS = BASE_DIR / "src" / "credentials.json"  # nunca versionar
# ID da planilha "Consolidado Redes Sociais - Simplificado": informe por variável de ambiente.
SPREADSHEET_ID = os.getenv("SPREADSHEET_ID", "1nucAY1rCnKG-lYPMhxRFJQm7U4GV4JrtFntameyFepE")
ABA_CONSOLIDADO = "Consolidado"
GID_CONSOLIDADO = os.getenv("GID_CONSOLIDADO", "1568822592")  # id fixo da aba Consolidado (o `gid` da URL); não muda se renomear
URL_EXPORTACAO = "https://docs.google.com/spreadsheets/d/{id}/export"

# Anotações por publicação (opcional): API do Apps Script (apps_script/anotacoes.gs). Se falhar,
# o flow segue e mantém o `anotacoes.json` anterior. O front usa a mesma URL (frontend/src/data/notes.ts).
URL_ANOTACOES = os.getenv(
    "URL_ANOTACOES",
    "https://script.google.com/macros/s/AKfycbzFKF8sgg2cnd-Jo7lau71N11dBbpWS0FDer-jrbTBV-fmOOO5ibQAxMK64gui1UEeG/exec",
)

# Seguidores diários: CSV local do projeto `seguidores` (não versionado; existe só na máquina de coleta).
# O pipeline o mescla em docs/dados/seguidores_diarios.json, que é o histórico publicado.
CSV_SEGUIDORES = Path(os.getenv("CSV_SEGUIDORES", BASE_DIR.parent / "seguidores" / "dados" / "seguidores.csv"))

# Seguidores mensais: planilha de registro mensal (mês fechado, acumulado e saldo), lida pela mesma
# conta de serviço. Gera docs/dados/seguidores_mensais.json (reescrito por inteiro a cada rodada).
SPREADSHEET_ID_SEGUIDORES_MENSAIS = os.getenv(
    "SPREADSHEET_ID_SEGUIDORES_MENSAIS", "1Iha5PAvL3yxX_cD61K0HJRVX-DYxa7d5lb5702ZZIaA"
)
GID_SEGUIDORES_MENSAIS = os.getenv("GID_SEGUIDORES_MENSAIS", "0")

# --- Cache (gitignored) --- #
PASTA_CACHE = BASE_DIR / "cache"
ARQUIVO_BRUTO = PASTA_CACHE / "bruto.parquet"
ARQUIVO_ESTADO = PASTA_CACHE / "estado.json"

# --- Saída (versionada e publicada) --- #
PASTA_SITE = BASE_DIR / "docs"
PASTA_DADOS = PASTA_SITE / "dados"
PASTA_PUBLICACOES = PASTA_DADOS / "publicacoes"
VERSAO_ESQUEMA = 1

# --- Regras --- #
# Corte estrutural (decisão da equipe): o dashboard só usa dados a partir desta data.
# Vale para todas as saídas (resumo diário, benchmark, conteúdos e partições de publicações).
DATA_INICIO_DADOS = "2025-06-01"
JANELA_BENCHMARK_DIAS = 90
PERIODO_AVALIADO_DIAS = 30  # período avaliado por padrão: últimos N dias de dados
DATA_MINIMA_PLAUSIVEL = "2015-01-01"
LIMITE_DATAS_INVALIDAS = 0.05  # acima de 5% de linhas com data inválida, a validação falha

# Tamanhos-alvo (bytes) por arquivo de `docs/dados/`
TAMANHOS_ALVO = {
    "manifest.json": 5 * 1024,
    "resumo_diario.json": int(1.5 * 1024 * 1024),
    "benchmark.json": 200 * 1024,
    "conteudos_agregado.json": 500 * 1024,
    "anotacoes.json": 50 * 1024,
    "seguidores_diarios.json": 200 * 1024,
    "seguidores_mensais.json": 50 * 1024,
    "dicionario_metricas.json": 50 * 1024,
}
TAMANHO_ALVO_PARTICAO = 1024 * 1024

# --- Transformação (regras de negócio ajustáveis) --- #
JANELAS_BENCHMARK_ALTERNATIVAS = (30, 60, 180)  # além de JANELA_BENCHMARK_DIAS (proposta: janela ajustável)
IDADE_MINIMA_METRICA_DIAS = 7  # post mais novo que isso tem métrica ainda em formação (fora do benchmark)
LIMIAR_COBERTURA_DISPONIVEL = 0.95  # ≥95% das linhas com dado = "disponível"; entre 0 e isso = "parcial"
DESCRICAO_MAX_CARACTERES = 140  # mantém as partições mensais < 1 MB

# Índice de Desempenho (= "Repercussão Composta" da planilha, colunas AV/AW/AX do Consolidado):
#   Interação Composta = compartilhamentos × 0,0875 + comentários × 0,125 + curtidas × 0,025
#   Alcance Composto   = visualizações ('Mtrc - Alcance') × 0,0125
#   Índice             = Interação Composta + Alcance Composto
# Como na planilha, parcela vazia conta como zero; sem nenhuma das quatro métricas -> NA.
# O front recebe estes pesos em benchmark.json (`indice_desempenho.pesos`) e não os repete.
PESOS_INDICE = {
    "compartilhamentos": 0.0875,
    "comentarios": 0.125,
    "curtidas": 0.025,
    "visualizacoes": 0.0125,
}
