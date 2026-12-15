import type { Dataset, FormatId, Post, PlatformId } from '../types';
import { PLATFORM_BY_ID, PLATFORM_IDS } from '../data/catalog';
import { DAYS, dayOf } from './dates';

export interface Selection {
  platforms: PlatformId[]; // vazio = todas
  profileIds: string[]; // vazio = todos
  themeIds: string[];
  formats: FormatId[];
  paid: 'all' | 'organico' | 'pago';
  /** Tipo e Subtipo de classificação (vazio = todos); o subtipo é correlacionado ao tipo escolhido */
  types: string[];
  subtypes: string[];
  /** coluna "Projeto?" da planilha: todas, só "Sim" ou só "Não" */
  project: 'all' | 'sim' | 'nao';
}

export const EMPTY_SELECTION: Selection = { platforms: [], profileIds: [], themeIds: [], formats: [], paid: 'all', types: [], subtypes: [], project: 'all' };

export const activePlatforms = (s: Selection): PlatformId[] => (s.platforms.length ? s.platforms : PLATFORM_IDS);
export const hasContentFilter = (s: Selection) => s.themeIds.length > 0 || s.formats.length > 0 || s.paid !== 'all' || s.types.length > 0 || s.subtypes.length > 0 || s.project !== 'all';

/** rótulo usado quando a planilha não traz tipo/subtipo (o mesmo da aba Classificação) */
const NO_CLASS = 'Não informado';
/** coluna "Projeto?": "Sim" → publicação de projeto; qualquer outro valor (inclusive vazio) → não */
export const isProject = (p: Post): boolean => (p.project ?? '').trim().toLowerCase() === 'sim';

export type ErBase = 'views' | 'impressions';

type SeriesKey =
  | 'views' | 'impressions' | 'likes' | 'comments' | 'shares' | 'saves' | 'clicks'
  | 'posts' | 'postsViews' | 'postsImpr' | 'postsEng' | 'engagement' | 'erNum' | 'erDen'
  | 'followers' | 'newF' | 'lostF' | 'net' | 'netDays';

/** dias sem coleta em que o último valor de seguidores ainda vale como "atual" */
const FOLLOWER_CARRY_DAYS = 3;
const KEYS: SeriesKey[] = ['views', 'impressions', 'likes', 'comments', 'shares', 'saves', 'clicks', 'posts', 'postsViews', 'postsImpr', 'postsEng', 'engagement', 'erNum', 'erDen', 'followers', 'newF', 'lostF', 'net', 'netDays'];

export interface DailyTable {
  sel: Selection;
  platforms: PlatformId[];
  erBase: ErBase | null;
  erPlatforms: PlatformId[];
  s: Record<SeriesKey, Float64Array>;
  cum: Record<SeriesKey, Float64Array>;
  /** saldo líquido e base de seguidores no início da janela [a,b], rede a rede (null = sem saldo na janela) */
  netGrowth: (a: number, b: number) => { net: number; base: number } | null;
  /** soma no intervalo [a,b] (inclusive) */
  sum: (k: SeriesKey, a: number, b: number) => number;
}

/** Engajamento básico calculado pelo pipeline (null = incompleto/indisponível, nunca zero). */
export const postEngagement = (p: Post): number | null => p.metrics.engagement;
export const postDenominator = (p: Post, base: ErBase | null): number | null => (base ? p.metrics[base] : null);

export function postMatches(p: Post, s: Selection, plats: Set<PlatformId>): boolean {
  if (!plats.has(p.platform)) return false;
  if (s.profileIds.length && !s.profileIds.includes(p.profileId)) return false;
  if (s.themeIds.length && !s.themeIds.includes(p.themeId)) return false;
  if (s.formats.length && !s.formats.includes(p.format)) return false;
  if (s.types.length && !s.types.includes(p.classification || NO_CLASS)) return false;
  if (s.subtypes.length && !s.subtypes.includes(p.subclassification || NO_CLASS)) return false;
  if (s.project !== 'all' && isProject(p) !== (s.project === 'sim')) return false;
  if (s.paid === 'organico' && p.paid) return false;
  if (s.paid === 'pago' && !p.paid) return false;
  return true;
}

const cache = new WeakMap<Dataset, Map<string, DailyTable>>();

export function buildTable(ds: Dataset, sel: Selection): DailyTable {
  let m = cache.get(ds);
  if (!m) { m = new Map(); cache.set(ds, m); }
  const key = JSON.stringify([sel.platforms, sel.profileIds, sel.themeIds, sel.formats, sel.paid, sel.types, sel.subtypes, sel.project]);
  const hit = m.get(key);
  if (hit) return hit;

  const platforms = activePlatforms(sel);
  const plats = new Set(platforms);
  const s = Object.fromEntries(KEYS.map((k) => [k, new Float64Array(DAYS)])) as Record<SeriesKey, Float64Array>;
  // Taxa consolidada só entre bases compatíveis: usa a base (visualizações › impressões) que alguma rede do recorte tem,
  // e soma apenas publicações cuja taxa (do pipeline) foi calculada com essa mesma base.
  const erBase: ErBase | null = platforms.some((p) => PLATFORM_BY_ID[p].available.er && PLATFORM_BY_ID[p].available.views) ? 'views'
    : platforms.some((p) => PLATFORM_BY_ID[p].available.er && PLATFORM_BY_ID[p].available.impressions) ? 'impressions' : null;
  const erPlatforms = erBase ? platforms.filter((p) => PLATFORM_BY_ID[p].available.er && PLATFORM_BY_ID[p].available[erBase]) : [];

  for (const p of ds.posts) {
    if (!postMatches(p, sel, plats)) continue;
    const d = p.day;
    if (d < 0 || d >= DAYS) continue;
    const mt = p.metrics;
    s.posts[d] += 1;
    if (mt.views !== null) { s.views[d] += mt.views; s.postsViews[d] += 1; }
    if (mt.impressions !== null) { s.impressions[d] += mt.impressions; s.postsImpr[d] += 1; }
    if (mt.likes !== null) s.likes[d] += mt.likes;
    if (mt.comments !== null) s.comments[d] += mt.comments;
    if (mt.shares !== null) s.shares[d] += mt.shares;
    if (mt.saves !== null) s.saves[d] += mt.saves;
    if (mt.clicks !== null) s.clicks[d] += mt.clicks;
    const eng = mt.engagement;
    if (eng !== null) { s.engagement[d] += eng; s.postsEng[d] += 1; }
    if (erBase && eng !== null && mt.er !== null && mt.erBase === erBase) {
      const den = mt[erBase];
      if (den) { s.erNum[d] += eng; s.erDen[d] += den; }
    }
  }
  for (const a of ds.account) {
    const prof = ds.profiles.find((x) => x.id === a.profileId);
    if (!prof || !plats.has(prof.platform)) continue;
    if (sel.profileIds.length && !sel.profileIds.includes(a.profileId)) continue;
    s.followers[a.day] += a.followers;
    s.net[a.day] += a.net;
    if (a.newFollowers !== null) s.newF[a.day] += a.newFollowers;
    if (a.lost !== null) s.lostF[a.day] += a.lost;
  }
  // Registro diário próprio de seguidores (dados da conta: respondem só à rede). Estoque com preenchimento
  // de até FOLLOWER_CARRY_DAYS dias sem coleta (para a soma entre redes não cair por uma falha pontual).
  // Saldo/crescimento ficam indisponíveis até haver pelo menos 1 semana de registro (decisão da equipe).
  const byNet = new Map<string, Map<number, number>>();
  const recs = new Map<PlatformId, { d: number; f: number; g: number | null }[]>();
  for (const f of ds.followersDaily) {
    if (!plats.has(f.platform)) continue;
    const d = dayOf(f.date);
    if (d < 0 || d >= DAYS) continue;
    (byNet.get(f.platform) ?? byNet.set(f.platform, new Map()).get(f.platform)!).set(d, f.followers);
    (recs.get(f.platform) ?? recs.set(f.platform, []).get(f.platform)!).push({ d, f: f.followers, g: f.gain });
    // saldo diário informado pelo registro (contra o dia anterior); dia sem D-1 não tem saldo
    if (f.gain !== null) { s.net[d] += f.gain; s.netDays[d] += 1; }
  }
  byNet.forEach((m) => {
    const first = Math.min(...m.keys());
    for (let d = first; d < DAYS; d++) {
      for (let k = 0; k <= FOLLOWER_CARRY_DAYS; k++) {
        const v = m.get(d - k);
        if (v !== undefined) { s.followers[d] += v; break; }
      }
    }
  });
  const cum = Object.fromEntries(KEYS.map((k) => {
    const c = new Float64Array(DAYS + 1);
    for (let i = 0; i < DAYS; i++) c[i + 1] = c[i] + s[k][i];
    return [k, c];
  })) as Record<SeriesKey, Float64Array>;
  const sum = (k: SeriesKey, a: number, b: number) => cum[k][Math.min(DAYS, b + 1)] - cum[k][Math.max(0, a)];
  // Saldo e base por rede: a base é o número de seguidores no dia anterior ao primeiro saldo da rede na janela,
  // para que o crescimento (saldo ÷ base) compare o mesmo período de cada rede mesmo com registros de tamanhos diferentes.
  const netGrowth = (a: number, b: number) => {
    let net = 0, base = 0, any = false;
    recs.forEach((rs) => {
      const g = rs.filter((r) => r.g !== null && r.d >= a && r.d <= b).sort((x, y) => x.d - y.d);
      if (!g.length) return;
      any = true;
      net += g.reduce((acc, r) => acc + (r.g as number), 0);
      base += g[0].f - (g[0].g as number);
    });
    return any ? { net, base } : null;
  };
  const t: DailyTable = { sel, platforms, erBase, erPlatforms, s, cum, sum, netGrowth };
  m.set(key, t);
  return t;
}

/** Posts que atendem à seleção (para rankings, picos e estatísticas de conteúdo). */
export function filterPosts(ds: Dataset, sel: Selection, a: number, b: number): Post[] {
  const plats = new Set(activePlatforms(sel));
  return ds.posts.filter((p) => p.day >= a && p.day <= b && postMatches(p, sel, plats));
}

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const quantile = (sorted: number[], q: number): number => {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
