import type { IndexWeights, PlatformId, Post } from '../types';
import { median, quantile } from './aggregate';

/**
 * Índice de Desempenho (= "Repercussão Composta" da planilha). Regras puras, sem React.
 *   Interação Composta = compartilhamentos × p1 + comentários × p2 + curtidas × p3
 *   Alcance Composto   = visualizações × p4
 *   Índice             = Interação Composta + Alcance Composto
 * Os pesos vêm do pipeline (benchmark.json › indice_desempenho.pesos), não são repetidos aqui.
 * Como na planilha (e no pipeline), parcela vazia conta como zero; sem nenhuma das quatro → null.
 */
export interface IndexParts {
  shares: number;
  comments: number;
  likes: number;
  views: number;
  /** Interação Composta (null se a publicação não traz nenhuma das três interações) */
  interaction: number | null;
  /** Alcance Composto (null se a rede não traz visualizações) */
  reach: number | null;
  index: number;
  /** as quatro métricas presentes: comparação justa entre publicações */
  complete: boolean;
}

const cache = new WeakMap<Post, IndexParts | null>();

export function postIndex(p: Post, w: IndexWeights): IndexParts | null {
  if (cache.has(p)) return cache.get(p)!;
  const { shares: s, comments: c, likes: l, views: v } = p.metrics;
  let r: IndexParts | null = null;
  if (s !== null || c !== null || l !== null || v !== null) {
    const shares = (s ?? 0) * w.compartilhamentos, comments = (c ?? 0) * w.comentarios, likes = (l ?? 0) * w.curtidas, views = (v ?? 0) * w.visualizacoes;
    const interaction = s === null && c === null && l === null ? null : shares + comments + likes;
    const reach = v === null ? null : views;
    r = { shares, comments, likes, views, interaction, reach, index: (interaction ?? 0) + (reach ?? 0), complete: s !== null && c !== null && l !== null && v !== null };
  }
  cache.set(p, r);
  return r;
}

export interface Scored { p: Post; x: IndexParts }
export const scored = (posts: Post[], w: IndexWeights): Scored[] =>
  posts.flatMap((p) => { const x = postIndex(p, w); return x ? [{ p, x }] : []; });

export interface IndexSummary {
  n: number;
  total: number | null;
  median: number | null;
  mean: number | null;
  /** participação da interação no índice (%) */
  interactionShare: number | null;
  parts: { shares: number; comments: number; likes: number; views: number };
}

export function summarize(xs: Scored[]): IndexSummary {
  const parts = { shares: 0, comments: 0, likes: 0, views: 0 };
  let total = 0;
  for (const { x } of xs) { parts.shares += x.shares; parts.comments += x.comments; parts.likes += x.likes; parts.views += x.views; total += x.index; }
  const vals = xs.map((s) => s.x.index);
  return {
    n: xs.length,
    total: xs.length ? total : null,
    median: median(vals),
    mean: xs.length ? total / xs.length : null,
    interactionShare: total > 0 ? ((parts.shares + parts.comments + parts.likes) / total) * 100 : null,
    parts,
  };
}

/** Mediana do índice por rede: base do "índice relativo" (1 = publicação típica da rede). */
export function networkMedians(xs: Scored[]): Map<PlatformId, number> {
  const by = new Map<PlatformId, number[]>();
  xs.forEach(({ p, x }) => (by.get(p.platform) ?? by.set(p.platform, []).get(p.platform)!).push(x.index));
  const out = new Map<PlatformId, number>();
  by.forEach((v, k) => { const m = median(v); if (m !== null && m > 0) out.set(k, m); });
  return out;
}
export const relative = (s: Scored, med: Map<PlatformId, number>): number | null => {
  const m = med.get(s.p.platform);
  return m ? s.x.index / m : null;
};

/** Curva de concentração: % das publicações (do maior para o menor índice) × % acumulado do índice. */
export function concentration(xs: Scored[], points = 100): { curve: [number, number][]; top: (pct: number) => number | null } {
  const v = xs.map((s) => s.x.index).sort((a, b) => b - a);
  const tot = v.reduce((a, b) => a + b, 0);
  const cum: number[] = [];
  v.reduce((acc, x, i) => (cum[i] = acc + x), 0);
  const at = (pct: number) => { if (!v.length || tot <= 0) return null; const k = Math.max(1, Math.round((pct / 100) * v.length)); return (cum[k - 1] / tot) * 100; };
  const curve: [number, number][] = [[0, 0]];
  if (v.length && tot > 0) for (let i = 1; i <= points; i++) curve.push([i, at(i) as number]);
  return { curve, top: at };
}

/** Benchmark interno do índice: mediana do período × faixa Q1–Q3 da janela anterior (exclui o período). */
export interface IndexBench { n: number; nRef: number; median: number | null; q1: number | null; q3: number | null; refMedian: number | null; status: 'acima' | 'dentro' | 'abaixo' | 'insuficiente' }
export const BENCH_MIN_N = 5;
export function benchIndex(cur: Scored[], ref: Scored[]): IndexBench {
  const r = ref.map((s) => s.x.index).sort((a, b) => a - b);
  const med = median(cur.map((s) => s.x.index));
  if (r.length < BENCH_MIN_N || med === null) return { n: cur.length, nRef: r.length, median: med, q1: null, q3: null, refMedian: median(r), status: 'insuficiente' };
  const q1 = quantile(r, 0.25), q3 = quantile(r, 0.75);
  return { n: cur.length, nRef: r.length, median: med, q1, q3, refMedian: median(r), status: med < q1 ? 'abaixo' : med > q3 ? 'acima' : 'dentro' };
}

/**
 * Perfil de desempenho de uma publicação, comparando seus componentes com as medianas da própria rede:
 * alcance e interação acima ou abaixo do típico.
 */
export type Quadrant = 'destaque' | 'conversa' | 'vitrine' | 'discreto';
export const QUADRANTS: { id: Quadrant; label: string; hint: string; color: string }[] = [
  { id: 'destaque', label: 'Destaque', hint: 'alcance e interação acima da mediana da rede', color: '#17705f' },
  { id: 'conversa', label: 'Conversa', hint: 'interação acima e alcance abaixo da mediana: engaja quem vê', color: '#7a56d6' },
  { id: 'vitrine', label: 'Vitrine', hint: 'alcance acima e interação abaixo da mediana: muito visto, pouco engajado', color: '#f5a623' },
  { id: 'discreto', label: 'Discreto', hint: 'alcance e interação abaixo da mediana da rede', color: '#9bb0b4' },
];
export function quadrantMedians(xs: Scored[]): Map<PlatformId, { r: number; i: number }> {
  const by = new Map<PlatformId, { r: number[]; i: number[] }>();
  xs.forEach(({ p, x }) => { if (x.reach === null || x.interaction === null) return; const g = by.get(p.platform) ?? by.set(p.platform, { r: [], i: [] }).get(p.platform)!; g.r.push(x.reach); g.i.push(x.interaction); });
  const out = new Map<PlatformId, { r: number; i: number }>();
  by.forEach((g, k) => out.set(k, { r: median(g.r) ?? 0, i: median(g.i) ?? 0 }));
  return out;
}
export function quadrantOf(s: Scored, med: Map<PlatformId, { r: number; i: number }>): Quadrant | null {
  const m = med.get(s.p.platform);
  if (!m || s.x.reach === null || s.x.interaction === null) return null;
  const hiR = s.x.reach > m.r, hiI = s.x.interaction > m.i;
  return hiR && hiI ? 'destaque' : hiI ? 'conversa' : hiR ? 'vitrine' : 'discreto';
}

/** "1 comentário vale N visualizações": equivalência dos pesos em visualizações. */
export const inViews = (w: IndexWeights, k: keyof IndexWeights) => (w.visualizacoes > 0 ? w[k] / w.visualizacoes : null);
