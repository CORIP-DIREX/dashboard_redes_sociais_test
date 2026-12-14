import { useMemo, useRef, useState, type ReactNode } from 'react';
import { FORMATS, FORMAT_BY_ID, PLATFORM_BY_ID } from '../data/catalog';
import { activePlatforms, filterPosts, median } from '../domain/aggregate';
import { fmtDMY, prevRange, weekday, type Range } from '../domain/dates';
import { fmtCompact, fmtDeltaPP, fmtDeltaPct, fmtInt, fmtPct, ND } from '../domain/format';
import { makeBuckets, type Granularity } from '../domain/series';
import {
  BENCH_MIN_N, QUADRANTS, benchIndex, concentration, inViews, networkMedians, quadrantMedians, quadrantOf, relative, scored, summarize,
  type IndexBench, type Quadrant, type Scored,
} from '../domain/performance';
import { useStore } from '../state/store';
import type { IndexWeights, PlatformId } from '../types';
import { EffortScatter, HBars, HeatTable, LineChart, Legend, PngButton, StackedBars, SwatchLegend, useWidth } from '../components/charts/charts';
import { DataTable, Empty, ExportButtons, Note, Panel, PlatformBadge, Section, Segmented, Select, Well, type Col } from '../components/ui/ui';
import type { Table } from '../utils/export';

/** índice em pontos: decimais nos valores pequenos (como na planilha), compacto nos grandes */
export const fmtIdx = (v: number | null): string => (v === null ? ND : Math.abs(v) < 10 ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.abs(v) < 1000 ? v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : fmtCompact(v));
const fmtX = (v: number | null) => (v === null ? ND : `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })}×`);
const variation = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : ((a - b) / b) * 100);

const PART_COLORS = { shares: '#7a56d6', comments: '#36c7a6', likes: '#f5a623', views: '#134e5e' };
const PART_LABEL = { shares: 'Compartilhamentos', comments: 'Comentários', likes: 'Curtidas', views: 'Visualizações' };
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function Performance() {
  const { ds, state } = useStore();
  const w = ds.meta.indexWeights;
  if (!w) return <div className="stack"><Empty>Os dados publicados ainda não trazem o Índice de Desempenho. Rode o pipeline atualizado (<code>python main.py --sem-publicar</code>) para gerar os pesos em <code>benchmark.json</code>.</Empty></div>;
  return <PerformanceBody w={w} range={state.range} />;
}

function PerformanceBody({ w, range }: { w: IndexWeights; range: Range }) {
  const { ds, state, setOpenPost } = useStore();
  const { sel, benchDays } = state;
  const active = activePlatforms(sel);
  const prev = prevRange(range);

  const cur = useMemo(() => scored(filterPosts(ds, sel, range.start, range.end), w), [ds, sel, range, w]);
  const old = useMemo(() => scored(filterPosts(ds, sel, prev.start, prev.end), w), [ds, sel, prev.start, prev.end, w]);
  const ref = useMemo(() => scored(filterPosts(ds, sel, range.start - benchDays, range.start - 1), w), [ds, sel, range.start, benchDays, w]);
  const S = useMemo(() => summarize(cur), [cur]);
  const P = useMemo(() => summarize(old), [old]);
  const meds = useMemo(() => networkMedians(cur), [cur]);
  const qmeds = useMemo(() => quadrantMedians(cur), [cur]);
  const conc = useMemo(() => concentration(cur), [cur]);
  const nets = active.filter((p) => cur.some((s) => s.p.platform === p));
  const noViews = nets.filter((p) => cur.filter((s) => s.p.platform === p).every((s) => s.x.reach === null));

  if (!cur.length) return <div className="stack"><Empty>Sem publicações com as métricas do índice para os filtros e o período selecionados.</Empty></div>;

  return (
    <div className="stack">
      <Explainer w={w} />
      {noViews.length > 0 && (
        <Note warn><b>{noViews.map((p) => PLATFORM_BY_ID[p].name).join(', ')}</b>: a planilha não traz visualizações, então o índice dessas redes tem só a parte de interação (o Alcance Composto conta como zero, como na planilha). Compare essas redes pelo <b>índice relativo</b>, não pelo valor absoluto.</Note>
      )}
      <Headline S={S} P={P} cur={cur} ref_={ref} conc={conc} benchDays={benchDays} />
      <Insights cur={cur} S={S} conc={conc} meds={meds} qmeds={qmeds} />
      <Evolution cur={cur} range={range} nets={nets} meds={meds} />
      <Anatomy cur={cur} ref_={ref} nets={nets} />
      <EffortSection cur={cur} range={range} />
      <QuadrantSection cur={cur} qmeds={qmeds} nets={nets} onPost={setOpenPost} />
      <MatrixSection cur={cur} nets={nets} />
      <Ranking cur={cur} meds={meds} qmeds={qmeds} onPost={setOpenPost} themeName={(id) => ds.themes.find((t) => t.id === id)?.name ?? id} />
    </div>
  );
}

/* ---------------------------------------------------------------- fórmula e equivalências */
function Explainer({ w }: { w: IndexWeights }) {
  const eq = (k: keyof IndexWeights) => inViews(w, k);
  const n = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  return (
    <Section title="Como o índice é calculado" sub="Mesma fórmula das colunas 'Interação Composta', 'Alcance Composto' e 'Repercussão Composta' da planilha. Os pesos vêm do pipeline (src/config.py). Parcela vazia conta como zero, como na planilha.">
      <div className="idx-formula">
        <div className="idx-block">
          <span className="idx-tag">Interação Composta</span>
          <div className="idx-terms">
            <span className="idx-term" style={{ borderColor: PART_COLORS.shares }}>Compartilhamentos × {n(w.compartilhamentos)}</span>
            <b>+</b>
            <span className="idx-term" style={{ borderColor: PART_COLORS.comments }}>Comentários × {n(w.comentarios)}</span>
            <b>+</b>
            <span className="idx-term" style={{ borderColor: PART_COLORS.likes }}>Curtidas × {n(w.curtidas)}</span>
          </div>
        </div>
        <b className="idx-op">+</b>
        <div className="idx-block">
          <span className="idx-tag">Alcance Composto</span>
          <div className="idx-terms"><span className="idx-term" style={{ borderColor: PART_COLORS.views }}>Visualizações × {n(w.visualizacoes)}</span></div>
        </div>
        <b className="idx-op">=</b>
        <div className="idx-block idx-result"><span className="idx-tag">Índice de Desempenho</span><div className="idx-terms"><span>pontos</span></div></div>
      </div>
      <p className="small" style={{ marginTop: 10 }}>
        Na prática, pelos pesos: <b>1 comentário vale {fmtInt(eq('comentarios') ?? 0)} visualizações</b>, 1 compartilhamento vale {fmtInt(eq('compartilhamentos') ?? 0)} e 1 curtida vale {fmtInt(eq('curtidas') ?? 0)}.
        Quem comenta dá mais trabalho do que quem compartilha ou curte, e por isso pesa mais.
      </p>
    </Section>
  );
}

/* ---------------------------------------------------------------- cartões */
function Card({ label, value, delta, foot, hero, hint }: { label: string; value: string; delta?: { v: number | null; pp?: boolean }; foot?: ReactNode; hero?: boolean; hint?: string }) {
  const d = delta?.v ?? null;
  const cls = d === null || Math.abs(d) < 0.05 ? 'flat' : d > 0 ? 'up' : 'down';
  return (
    <div className={`kpi${hero ? ' hero' : ''}`}>
      <div className="k-label"><span title={hint}>{label}</span></div>
      <div className="k-value">{value}</div>
      {delta && <div className={`k-delta ${cls}`}>{d === null || Math.abs(d) < 0.05 ? '●' : d > 0 ? '▲' : '▼'} {d === null ? 'variação não calculável' : `${delta.pp ? fmtDeltaPP(d) : fmtDeltaPct(d)} vs. período anterior`}</div>}
      {foot && <div className="k-bench">{foot}</div>}
    </div>
  );
}

function Headline({ S, P, cur, ref_, conc, benchDays }: { S: ReturnType<typeof summarize>; P: ReturnType<typeof summarize>; cur: Scored[]; ref_: Scored[]; conc: ReturnType<typeof concentration>; benchDays: number }) {
  const b = benchIndex(cur, ref_);
  return (
    <Section title="Resumo do período" sub="Variação frente ao período anterior de mesma duração. O benchmark compara a mediana do período com a faixa Q1–Q3 das publicações dos dias anteriores ao período (exclui o próprio período).">
      <div className="grid g4 idx-kpis">
        <Card hero label="Índice médio por publicação" value={`${fmtIdx(S.mean)} pts`} delta={{ v: variation(S.mean, P.mean) }} foot={<span>{fmtInt(S.n)} publicações com índice</span>} hint="Média do índice das publicações do período (pontos)" />
        <Card label="Índice mediano por publicação" value={`${fmtIdx(S.median)} pts`} delta={{ v: variation(S.median, P.median) }}
          foot={b.status === 'insuficiente' ? <span>Benchmark: histórico insuficiente</span> : <><span>Benchmark ({benchDays} d): <b>{fmtIdx(b.refMedian)}</b></span><BenchPill b={b} /></>} hint="A publicação típica: metade fica acima, metade abaixo" />
        <Card label="Índice total do período" value={`${fmtIdx(S.total)} pts`} delta={{ v: variation(S.total, P.total) }} foot={<span>Soma de todas as publicações: depende do volume publicado</span>} />
        <Card label="Peso da interação no índice" value={S.interactionShare === null ? ND : fmtPct(S.interactionShare, 1)} delta={{ v: S.interactionShare !== null && P.interactionShare !== null ? S.interactionShare - P.interactionShare : null, pp: true }}
          foot={<span>Os 10% melhores somam <b>{conc.top(10) === null ? ND : fmtPct(conc.top(10) as number, 0)}</b> do índice</span>} hint="Parte do índice que vem da Interação Composta; o resto vem das visualizações" />
      </div>
    </Section>
  );
}

const BenchPill = ({ b }: { b: IndexBench }) => (
  b.status === 'insuficiente' ? <span className="pill dentro">amostra insuficiente</span>
    : <span className={`pill ${b.status}`} title={`Faixa de referência (Q1–Q3): ${fmtIdx(b.q1)} a ${fmtIdx(b.q3)} · ${b.nRef} publicações`}>{b.status === 'acima' ? '▲ acima do padrão' : b.status === 'abaixo' ? '▼ abaixo do padrão' : '● dentro do padrão'}</span>
);

/* ---------------------------------------------------------------- leitura automática */
function Insights({ cur, S, conc, meds, qmeds }: { cur: Scored[]; S: ReturnType<typeof summarize>; conc: ReturnType<typeof concentration>; meds: Map<PlatformId, number>; qmeds: ReturnType<typeof quadrantMedians> }) {
  const lines: ReactNode[] = [];
  const t1 = conc.top(1), t10 = conc.top(10);
  if (t1 !== null && cur.length >= 100) lines.push(<>O índice é muito concentrado: <b>1% das publicações ({fmtInt(Math.max(1, Math.round(cur.length / 100)))}) responde por {fmtPct(t1, 0)}</b> de todo o índice do período, e os 10% melhores por {fmtPct(t10 ?? 0, 0)}. Por isso a mediana descreve melhor a publicação típica do que a média.</>);
  if (S.interactionShare !== null) lines.push(<>{fmtPct(100 - S.interactionShare, 0)} do índice vem das <b>visualizações</b> e {fmtPct(S.interactionShare, 0)} das interações. Para subir o índice, alcance pesa mais no total; para se destacar dentro da rede, a interação é o diferencial.</>);
  // formato com maior índice relativo (comparável entre redes)
  const byFmt = new Map<string, number[]>();
  cur.forEach((s) => { const r = relative(s, meds); if (r !== null) (byFmt.get(s.p.format) ?? byFmt.set(s.p.format, []).get(s.p.format)!).push(r); });
  const fm = [...byFmt.entries()].filter(([, v]) => v.length >= 20).map(([k, v]) => [k, median(v) as number] as const).sort((a, b) => b[1] - a[1]);
  if (fm.length >= 2) lines.push(<>Comparando cada publicação com a mediana da própria rede, o formato <b>{FORMAT_BY_ID[fm[0][0] as keyof typeof FORMAT_BY_ID]?.name ?? fm[0][0]}</b> rende {fmtX(fm[0][1])} o típico da rede; <b>{FORMAT_BY_ID[fm[fm.length - 1][0] as keyof typeof FORMAT_BY_ID]?.name ?? fm[fm.length - 1][0]}</b> fica em {fmtX(fm[fm.length - 1][1])} (formatos com 20 ou mais publicações).</>);
  const qs = cur.map((s) => quadrantOf(s, qmeds)).filter((q): q is Quadrant => q !== null);
  if (qs.length >= 20) {
    const pct = (id: Quadrant) => (qs.filter((q) => q === id).length / qs.length) * 100;
    lines.push(<><b>{fmtPct(pct('destaque'), 0)}</b> das publicações ficam acima da mediana da rede em alcance <i>e</i> em interação (perfil Destaque); {fmtPct(pct('vitrine'), 0)} são muito vistas mas pouco engajadas (Vitrine) e {fmtPct(pct('conversa'), 0)} engajam acima do que alcançam (Conversa).</>);
  }
  if (!lines.length) return null;
  return (
    <Section title="Leitura rápida" sub="Frases geradas a partir dos dados filtrados. Coincidência entre resultado e acontecimento é hipótese, não causalidade.">
      <Panel light><ul className="idx-insights">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul></Panel>
    </Section>
  );
}

/* ---------------------------------------------------------------- evolução */
type EvoStat = 'mediana' | 'total' | 'relativo';
function Evolution({ cur, range, nets, meds }: { cur: Scored[]; range: Range; nets: PlatformId[]; meds: Map<PlatformId, number> }) {
  const [g, setG] = useState<Granularity>(range.end - range.start > 120 ? 'mes' : 'semana');
  const [stat, setStat] = useState<EvoStat>('total');
  const [net, setNet] = useState<'all' | PlatformId>('all');
  const [off, setOff] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const buckets = useMemo(() => makeBuckets(range, g), [range, g]);
  const series = useMemo(() => nets.filter((p) => net === 'all' || p === net).map((p) => {
    const ps = cur.filter((s) => s.p.platform === p);
    const values = buckets.map((b) => {
      const xs = ps.filter((s) => s.p.day >= b.start && s.p.day <= b.end);
      if (!xs.length) return null;
      if (stat === 'total') return xs.reduce((a, s) => a + s.x.index, 0);
      if (stat === 'relativo') return median(xs.map((s) => relative(s, meds)).filter((v): v is number => v !== null));
      return median(xs.map((s) => s.x.index));
    });
    const P = PLATFORM_BY_ID[p];
    return { id: p, label: P.name, color: P.color, dash: P.dash, values };
  }), [cur, nets, net, buckets, stat, meds]);
  const shown = series.filter((s) => !off.includes(s.id));
  const fmt = stat === 'relativo' ? (v: number) => fmtX(v) : (v: number) => fmtIdx(v);
  const exportT = (): Table => ({ name: 'indice-evolucao', headers: ['Período', ...series.map((s) => `${s.label} — ${stat === 'total' ? 'índice total' : stat === 'relativo' ? 'mediana relativa (× mediana da rede no período)' : 'índice mediano por publicação'}`)], rows: buckets.map((b, i) => [b.label, ...series.map((s) => s.values[i])]) });
  return (
    <Section title="Evolução do índice" sub="Por rede, na granularidade escolhida. 'Relativo' divide cada publicação pela mediana da sua rede no período: 1× é o típico da rede, o que permite comparar redes de escalas diferentes.">
      <Panel title={stat === 'total' ? 'Índice total (pontos)' : stat === 'relativo' ? 'Índice relativo à mediana da rede (×)' : 'Índice mediano por publicação (pontos)'} tools={<><PngButton target={box} name="indice-evolucao" /><ExportButtons table={exportT} /></>}>
        <div className="f-row" style={{ marginBottom: 10 }}>
          <div className="f-group"><span className="f-label">Medida</span><Segmented value={stat} label="Medida" options={[{ id: 'total', label: 'Total' }, { id: 'mediana', label: 'Mediana' }, { id: 'relativo', label: 'Relativo à rede' }]} onChange={setStat} /></div>
          <div className="f-group"><span className="f-label">Rede</span><Select label="Rede da evolução" value={net} options={[{ id: 'all', label: 'Todas as redes' }, ...nets.map((p) => ({ id: p as string, label: PLATFORM_BY_ID[p].name }))]} onChange={(v) => setNet(v as 'all' | PlatformId)} /></div>
          <div className="f-group"><span className="f-label">Granularidade</span><Segmented value={g} label="Granularidade" options={[{ id: 'semana', label: 'Semana' }, { id: 'mes', label: 'Mês' }]} onChange={setG} /></div>
        </div>
        <Well><div ref={box}><LineChart labels={buckets.map((b) => b.label)} series={shown} fmt={fmt} height={280} aria="Evolução do Índice de Desempenho por rede" /></div></Well>
        <Legend items={series.map((s) => ({ id: s.id, label: s.label, color: s.color, dash: s.dash }))} off={off} toggle={(id) => setOff((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))} />
      </Panel>
    </Section>
  );
}

/* ---------------------------------------------------------------- anatomia: ranking por rede + mix da interação */
const INTERACTION_KEYS = ['shares', 'comments', 'likes'] as const;
const MIX_KEYS = ['views', 'shares', 'comments', 'likes'] as const;
function Anatomy({ cur, ref_, nets }: { cur: Scored[]; ref_: Scored[]; nets: PlatformId[] }) {
  const boxA = useRef<HTMLDivElement>(null);
  const boxB = useRef<HTMLDivElement>(null);
  const data = nets.map((p) => {
    const mine = cur.filter((x) => x.p.platform === p);
    const s = summarize(mine);
    const b = benchIndex(mine, ref_.filter((x) => x.p.platform === p));
    const hasViews = mine.some((x) => x.x.reach !== null);
    const tot = (s.parts.shares + s.parts.comments + s.parts.likes + s.parts.views) || 1;
    const inter = s.parts.shares + s.parts.comments + s.parts.likes;
    return { p, name: PLATFORM_BY_ID[p].name, s, b, hasViews, viewsShare: (s.parts.views / tot) * 100, inter };
  });
  const ranked = [...data].sort((x, y) => (y.s.median ?? -1) - (x.s.median ?? -1));
  const mix = data.filter((d) => d.inter > 0 || d.s.parts.views > 0);
  const totOf = (d: (typeof data)[number]) => (d.s.parts.shares + d.s.parts.comments + d.s.parts.likes + d.s.parts.views) || 1;
  const exportA = (): Table => ({ name: 'indice-por-rede', headers: ['Rede', 'Publicações', 'Índice mediano por publicação (pts)', 'Índice médio por publicação (pts)', 'Benchmark Q1 (pts)', 'Benchmark mediana (pts)', 'Benchmark Q3 (pts)', 'Publicações no benchmark', 'Peso das visualizações no índice (%)'],
    rows: ranked.map((d) => [d.name, d.s.n, d.s.median, d.s.mean, d.b.q1, d.b.refMedian, d.b.q3, d.b.nRef, d.hasViews ? Math.round(d.viewsShare * 10) / 10 : null]) });
  const exportB = (): Table => ({ name: 'indice-composicao', headers: ['Rede', 'Publicações', ...MIX_KEYS.map((k) => `${PART_LABEL[k]} (% do índice)`)],
    rows: mix.map((d) => [d.name, d.s.n, ...MIX_KEYS.map((k) => Math.round((d.s.parts[k] / totOf(d)) * 1000) / 10)]) });
  return (
    <Section title="Índice por rede" sub="À esquerda, o resultado da publicação típica de cada rede. À direita, a composição do índice. As visualizações ocupam a maior parte das barras; os trechos de interação são pequenos, mas os valores aparecem ao passar o mouse.">
      <div className="grid g2">
        <Panel title="Índice mediano por publicação" sub="Pontos, em ordem decrescente. À direita, a faixa Q1–Q3 das publicações dos dias anteriores ao período (benchmark). Barras esmaecidas: menos de 5 publicações no período; cor clara: rede sem visualizações (índice só de interação)." tools={<><PngButton target={boxA} name="indice-por-rede" /><ExportButtons table={exportA} /></>}>
          <Well><div ref={boxA}><HBars aria="Índice mediano por publicação, por rede" labelW={120} right={150} max={Math.max(1e-9, ...ranked.map((d) => d.s.median ?? 0))}
            rows={ranked.map((d) => ({
              key: d.p as string, label: d.name, value: d.s.median, text: `${fmtIdx(d.s.median)} pts`,
              color: d.hasViews ? undefined : '#9fc3c4', faded: d.s.n < BENCH_MIN_N,
              sub: d.b.status === 'insuficiente' ? 'sem histórico' : `ref. ${fmtIdx(d.b.q1)}–${fmtIdx(d.b.q3)}`,
              tip: `${d.name}: ${fmtInt(d.s.n)} publicações · mediana ${fmtIdx(d.s.median)} pts · média ${fmtIdx(d.s.mean)} pts${d.b.status === 'insuficiente' ? ' · benchmark: histórico insuficiente' : ` · benchmark ${fmtIdx(d.b.q1)} a ${fmtIdx(d.b.q3)} pts (${fmtInt(d.b.nRef)} publicações)`}${d.hasViews ? ` · visualizações = ${fmtPct(d.viewsShare, 0)} do índice` : ' · sem visualizações na planilha'}`,
            }))} /></div></Well>
        </Panel>
        <Panel title="Composição do índice" sub="Quanto de cada métrica, já com os pesos, compõe o índice de cada rede (% do índice total da rede no período). Passe o mouse nos trechos pequenos para ver o valor." tools={<><PngButton target={boxB} name="indice-composicao" /><ExportButtons table={exportB} /></>}>
          <Well><div ref={boxB}><StackedBars aria="Composição do índice por rede" labelW={120}
            rows={mix.map((d) => ({ key: d.p as string, label: d.name, segs: MIX_KEYS.map((k) => ({ label: PART_LABEL[k], value: (d.s.parts[k] / totOf(d)) * 100, color: PART_COLORS[k] })) }))} /></div></Well>
          <SwatchLegend items={MIX_KEYS.map((k) => ({ label: PART_LABEL[k], color: PART_COLORS[k] }))} />
        </Panel>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- esforço × retorno */
function EffortSection({ cur, range }: { cur: Scored[]; range: Range }) {
  const { ds, state } = useStore();
  const { sel } = state;
  const box = useRef<HTMLDivElement>(null);
  const posts = useMemo(() => filterPosts(ds, sel, range.start, range.end), [ds, sel, range]);
  const all = activePlatforms(sel).filter((p) => !sel.profileIds.length || sel.profileIds.some((id) => id.startsWith(p + '-'))).map((p) => {
    const mine = cur.filter((s) => s.p.platform === p);
    const s = summarize(mine);
    return { p, posts: posts.filter((x) => x.platform === p).length, withIndex: s.n, total: s.total ?? 0, mean: s.mean };
  });
  // a escala logarítmica não comporta zero: rede sem índice no recorte fica fora e é citada
  const rows = all.filter((r) => r.posts > 0 && r.total > 0).sort((a, b) => a.total - b.total);
  const missing = all.filter((r) => !(r.posts > 0 && r.total > 0)).map((r) => PLATFORM_BY_ID[r.p].name);
  const med = rows.length >= 3 ? { x: median(rows.map((r) => r.total))!, y: median(rows.map((r) => r.posts))! } : null;
  const exp = (): Table => ({
    name: 'esforco-x-retorno', headers: ['Rede', 'Quantidade de publicações', 'Publicações com índice', 'Índice de Desempenho total (pts)', 'Índice médio por publicação (pts)'],
    rows: rows.map((r) => [PLATFORM_BY_ID[r.p].name, r.posts, r.withIndex, r.total, r.mean]),
  });
  return (
    <Section title="Esforço x Retorno" sub="Quantas publicações cada rede recebeu e quanto Índice de Desempenho elas somaram no período">
      <Panel title="Índice de Desempenho x quantidade de publicações" sub="Da esquerda para a direita, da rede com menor para a com maior índice total. Escalas logarítmicas. As linhas tracejadas marcam a mediana das redes exibidas (aparecem com 3 redes ou mais)." tools={<><ExportButtons table={exp} /><PngButton target={box} name="esforco-x-retorno" /></>}>
        <Well><div ref={box}>
          {rows.length ? (
            <EffortScatter aria="Esforço e retorno por rede: Índice de Desempenho total e quantidade de publicações" median={med}
              xLabel="Índice de Desempenho" yLabel="Quantidade de publicações" fmtX={fmtCompact} fmtY={fmtCompact}
              points={rows.map((r) => ({
                key: r.p, label: PLATFORM_BY_ID[r.p].name, x: r.total, y: r.posts,
                tip: [['Publicações', fmtInt(r.posts)], ['Com índice', fmtInt(r.withIndex)], ['Índice total', `${fmtIdx(r.total)} pts`], ['Média por publicação', `${fmtIdx(r.mean)} pts`]],
              }))} />
          ) : <p className="small muted">Nenhuma rede do recorte tem índice no período.</p>}
        </div></Well>
        {missing.length > 0 && <p className="small muted" style={{ marginTop: 8 }}>Fora do gráfico, sem índice no recorte: {missing.join(', ')}.</p>}
      </Panel>
    </Section>
  );
}

/* ---------------------------------------------------------------- mapa de perfis (quadrantes) */
function QuadrantSection({ cur, qmeds, nets, onPost }: { cur: Scored[]; qmeds: ReturnType<typeof quadrantMedians>; nets: PlatformId[]; onPost: (p: Scored['p']) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [net, setNet] = useState<'all' | PlatformId>('all');
  const pts = useMemo(() => {
    const out: { s: Scored; rx: number; ry: number; q: Quadrant }[] = [];
    for (const s of cur) {
      if (net !== 'all' && s.p.platform !== net) continue;
      const m = qmeds.get(s.p.platform), q = quadrantOf(s, qmeds);
      if (!m || !q || !s.x.reach || !s.x.interaction || m.r <= 0 || m.i <= 0) continue;
      out.push({ s, rx: s.x.reach / m.r, ry: s.x.interaction / m.i, q });
    }
    return out;
  }, [cur, qmeds, net]);
  const counts = (p: PlatformId) => { const qs = cur.filter((s) => s.p.platform === p).map((s) => quadrantOf(s, qmeds)).filter((q): q is Quadrant => q !== null); return { n: qs.length, pct: (id: Quadrant) => (qs.length ? (qs.filter((q) => q === id).length / qs.length) * 100 : null) }; };
  const usable = nets.filter((p) => qmeds.has(p));
  const exportT = (): Table => ({ name: 'indice-perfis', headers: ['Rede', 'Publicações com alcance e interação', ...QUADRANTS.map((q) => `${q.label} (%)`)], rows: usable.map((p) => { const c = counts(p); return [PLATFORM_BY_ID[p].name, c.n, ...QUADRANTS.map((q) => c.pct(q.id))]; }) });
  return (
    <Section title="Mapa de perfis de desempenho" sub="Cada publicação comparada com a mediana da própria rede no período, nos dois componentes do índice. Eixos em escala logarítmica: 1× é a publicação típica da rede. Publicações sem visualizações ou sem interação ficam fora do mapa.">
      <div className="grid g2">
        <Panel title="Alcance × interação, relativos à rede" tools={<><Select label="Rede do mapa" value={net} options={[{ id: 'all', label: 'Todas as redes' }, ...usable.map((p) => ({ id: p as string, label: PLATFORM_BY_ID[p].name }))]} onChange={(v) => setNet(v as never)} /><PngButton target={box} name="indice-mapa-perfis" /></>}>
          <Well><div ref={box}><QuadrantChart pts={pts} onPost={(s) => onPost(s.p)} /></div></Well>
          <SwatchLegend items={QUADRANTS.map((q) => ({ label: q.label, color: q.color }))} />
          <p className="small muted" style={{ marginTop: 6 }}>Clique em um ponto para abrir a publicação. {fmtInt(pts.length)} publicações no mapa{pts.length > MAX_DOTS ? ` (mostradas ${fmtInt(MAX_DOTS)}, priorizando as de maior índice)` : ''}.</p>
        </Panel>
        <Panel title="Perfil das publicações por rede" sub="Participação de cada perfil nas publicações da rede. Destaque: alcance e interação acima da mediana da rede; Conversa: só interação acima; Vitrine: só alcance acima; Discreto: os dois abaixo." tools={<ExportButtons table={exportT} />}>
          <Well><StackedBars rows={usable.map((p) => { const c = counts(p); return { key: p as string, label: PLATFORM_BY_ID[p].name, segs: QUADRANTS.map((q) => ({ label: q.label, value: c.pct(q.id) ?? 0, color: q.color })) }; })} aria="Perfil das publicações por rede" labelW={120} /></Well>
          <ul className="idx-quads">{QUADRANTS.map((q) => <li key={q.id}><i style={{ background: q.color }} /><b>{q.label}</b>: {q.hint}</li>)}</ul>
        </Panel>
      </div>
    </Section>
  );
}

const MAX_DOTS = 1500;
function QuadrantChart({ pts, onPost }: { pts: { s: Scored; rx: number; ry: number; q: Quadrant }[]; onPost: (s: Scored) => void }) {
  const [ref, W] = useWidth();
  const [hov, setHov] = useState<number | null>(null);
  const H = 340, L = 50, R = 12, T = 12, B = 40;
  const shown = useMemo(() => (pts.length > MAX_DOTS ? [...pts].sort((a, b) => b.s.x.index - a.s.x.index).slice(0, MAX_DOTS) : pts), [pts]);
  const lg = (v: number) => Math.log10(Math.min(1000, Math.max(0.001, v)));
  const xs = shown.map((p) => lg(p.rx)), ys = shown.map((p) => lg(p.ry));
  const span = (vs: number[]) => [Math.floor(Math.min(-1, ...vs)), Math.ceil(Math.max(1, ...vs))] as const;
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  const px = (v: number) => L + ((lg(v) - x0) / (x1 - x0)) * (W - L - R), py = (v: number) => T + (H - T - B) * (1 - (lg(v) - y0) / (y1 - y0));
  const ticks = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => 10 ** (a + i));
  const tl = (v: number) => (v >= 1 ? `${fmtInt(v)}×` : `${v.toLocaleString('pt-BR')}×`);
  const color = Object.fromEntries(QUADRANTS.map((q) => [q.id, q.color]));
  const h = hov !== null ? shown[hov] : null;
  const label = (id: Quadrant, x: number, y: number, anchor: 'start' | 'end') => <text x={x} y={y} textAnchor={anchor} fontSize={13} fontWeight={800} fill={color[id]} opacity={0.9}>{QUADRANTS.find((q) => q.id === id)!.label}</text>;
  return (
    <div className="chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Mapa de perfis: alcance e interação relativos à mediana da rede" style={{ display: 'block' }} onMouseLeave={() => setHov(null)}>
        {ticks(x0, x1).map((t) => <g key={`x${t}`}><line x1={px(t)} x2={px(t)} y1={T} y2={H - B} stroke="#d5e3e4" /><text x={px(t)} y={H - B + 16} textAnchor="middle" fontSize={11.5} fill="#4f6b70">{tl(t)}</text></g>)}
        {ticks(y0, y1).map((t) => <g key={`y${t}`}><line x1={L} x2={W - R} y1={py(t)} y2={py(t)} stroke="#d5e3e4" /><text x={L - 6} y={py(t) + 4} textAnchor="end" fontSize={11.5} fill="#4f6b70">{tl(t)}</text></g>)}
        <line x1={px(1)} x2={px(1)} y1={T} y2={H - B} stroke="#07333a" strokeWidth={1.4} />
        <line x1={L} x2={W - R} y1={py(1)} y2={py(1)} stroke="#07333a" strokeWidth={1.4} />
        {label('destaque', W - R - 6, T + 16, 'end')}{label('conversa', L + 6, T + 16, 'start')}{label('vitrine', W - R - 6, H - B - 8, 'end')}{label('discreto', L + 6, H - B - 8, 'start')}
        {shown.map((p, i) => <circle key={p.s.p.id} cx={px(p.rx)} cy={py(p.ry)} r={hov === i ? 6 : 3.4} fill={color[p.q]} fillOpacity={hov === i ? 1 : 0.55} stroke={hov === i ? '#07333a' : 'none'} onMouseEnter={() => setHov(i)} onClick={() => onPost(p.s)} style={{ cursor: 'pointer' }} />)}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize={12} fontWeight={700} fill="#4f6b70">Alcance Composto ÷ mediana da rede</text>
        <text x={12} y={T + (H - T - B) / 2} textAnchor="middle" fontSize={12} fontWeight={700} fill="#4f6b70" transform={`rotate(-90 12 ${T + (H - T - B) / 2})`}>Interação Composta ÷ mediana da rede</text>
      </svg>
      {h && <div className="tip" style={{ left: Math.min(px(h.rx) + 10, W - 250), top: Math.max(0, py(h.ry) - 70), maxWidth: 240 }}><b>{h.s.p.title}</b><div className="row"><span>{PLATFORM_BY_ID[h.s.p.platform].name} · {fmtDMY(h.s.p.day)}</span></div><div className="row"><span>Índice</span><span>{fmtIdx(h.s.x.index)} pts</span></div><div className="row"><span>Alcance</span><span>{fmtX(h.rx)} a mediana</span></div><div className="row"><span>Interação</span><span>{fmtX(h.ry)} a mediana</span></div></div>}
    </div>
  );
}

/* ---------------------------------------------------------------- matriz rede × formato/tipo e dia da semana */
function MatrixSection({ cur, nets }: { cur: Scored[]; nets: PlatformId[] }) {
  const [dim, setDim] = useState<'formato' | 'tipo'>('formato');
  const [minN, setMinN] = useState(3);
  const colOf = (s: Scored) => (dim === 'formato' ? s.p.format : s.p.classification || 'Não informado');
  const cols = dim === 'formato'
    ? FORMATS.filter((f) => cur.some((s) => s.p.format === f.id)).map((f) => ({ key: f.id as string, label: f.name }))
    : [...new Set(cur.map(colOf))].map((k) => ({ key: k, label: k })).sort((a, b) => cur.filter((s) => colOf(s) === b.key).length - cur.filter((s) => colOf(s) === a.key).length).slice(0, 10);
  const cellOf = (r: string, c: string) => { const v = cur.filter((s) => s.p.platform === r && colOf(s) === c).map((s) => s.x.index); const m = median(v); return { value: m, text: fmtIdx(m), n: v.length }; };
  const exportT = (): Table => ({ name: `indice-rede-${dim}`, headers: ['Rede', ...cols.flatMap((c) => [`${c.label} — índice mediano`, `${c.label} — publicações`])], rows: nets.map((p) => [PLATFORM_BY_ID[p].name, ...cols.flatMap((c) => { const x = cellOf(p, c.key); return [x.value, x.n]; })]) });
  // dia da semana: mediana do índice relativo à rede (comparável entre redes)
  const meds = networkMedians(cur);
  const box = useRef<HTMLDivElement>(null);
  const days = [1, 2, 3, 4, 5, 6, 0].map((d) => { const v = cur.filter((s) => weekday(s.p.day) === d).map((s) => relative(s, meds)).filter((x): x is number => x !== null); return { d, n: v.length, m: median(v) }; });
  const best = Math.max(...days.map((x) => x.m ?? 0));
  return (
    <Section title="Onde o índice rende mais" sub="Índice mediano por publicação em cada combinação. As cores comparam as colunas dentro de cada rede, porque as escalas das redes são muito diferentes. Passe o mouse para ver o número de publicações.">
      <div className="grid g2" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)' }}>
        <Panel title={`Rede × ${dim === 'formato' ? 'formato' : 'tipo de classificação'}`} tools={<ExportButtons table={exportT} />}>
          <div className="f-row" style={{ marginBottom: 10 }}>
            <div className="f-group"><span className="f-label">Colunas</span><Segmented value={dim} label="Colunas da matriz" options={[{ id: 'formato', label: 'Formato' }, { id: 'tipo', label: 'Tipo' }]} onChange={setDim} /></div>
            <div className="f-group"><span className="f-label">Amostra mínima (n)</span><Select label="Amostra mínima" value={minN} options={[1, 3, 5, 10].map((n) => ({ id: n, label: `n ≥ ${n}` }))} onChange={setMinN} /></div>
          </div>
          <HeatTable byRow rowHead="Rede" rows={nets.map((p) => ({ key: p as string, label: PLATFORM_BY_ID[p].name }))} cols={cols} minN={minN} cell={cellOf} />
        </Panel>
        <Panel title="Dia da semana" sub="Mediana do índice relativo: cada publicação dividida pela mediana da sua rede no período (1× = típico). Assim, redes grandes não dominam o resultado. Data de publicação; a planilha não traz a hora." tools={<PngButton target={box} name="indice-dia-semana" />}>
          <Well><div ref={box}><HBars aria="Índice relativo mediano por dia da semana" labelW={56} rowH={56} barH={30} right={70} max={Math.max(1e-9, ...days.map((x) => x.m ?? 0))}
            rows={days.map((x) => ({ key: `dia${x.d}`, label: DIAS[x.d], value: x.m ?? 0, text: fmtX(x.m), color: x.m === best ? '#17705f' : '#9fc3c4', faded: x.n < BENCH_MIN_N, tip: `${DIAS[x.d]}: ${fmtX(x.m)} a mediana da rede · ${fmtInt(x.n)} publicações` }))} /></div></Well>
        </Panel>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- ranking */
function Ranking({ cur, meds, qmeds, onPost, themeName }: { cur: Scored[]; meds: Map<PlatformId, number>; qmeds: ReturnType<typeof quadrantMedians>; onPost: (p: Scored['p']) => void; themeName: (id: string) => string }) {
  const [quad, setQuad] = useState<'all' | Quadrant>('all');
  const [search, setSearch] = useState('');
  const rows = useMemo(() => {
    let r = cur;
    if (quad !== 'all') r = r.filter((s) => quadrantOf(s, qmeds) === quad);
    if (search.trim()) { const q = search.toLowerCase(); r = r.filter((s) => s.p.caption.toLowerCase().includes(q) || s.p.title.toLowerCase().includes(q) || s.p.url.toLowerCase().includes(q)); }
    return [...r].sort((a, b) => b.x.index - a.x.index);
  }, [cur, quad, search, qmeds]);
  const qinfo = Object.fromEntries(QUADRANTS.map((q) => [q.id, q]));
  const cols: Col<Scored>[] = [
    { id: 't', label: 'Publicação', render: (s) => <span><b>{s.p.title}</b><br /><small className="muted">{FORMAT_BY_ID[s.p.format].name} · {themeName(s.p.themeId)}</small></span>, sort: (s) => s.p.title },
    { id: 'r', label: 'Rede', render: (s) => <PlatformBadge id={s.p.platform} />, sort: (s) => s.p.platform },
    { id: 'd', label: 'Data', render: (s) => fmtDMY(s.p.day), sort: (s) => s.p.day },
    { id: 'i', label: 'Índice (pts)', num: true, render: (s) => <b>{fmtIdx(s.x.index)}</b>, sort: (s) => s.x.index },
    { id: 'rel', label: '× mediana da rede', num: true, render: (s) => fmtX(relative(s, meds)), sort: (s) => relative(s, meds) },
    { id: 'ic', label: 'Interação Composta', num: true, render: (s) => (s.x.interaction === null ? <span className="nd">{ND}</span> : fmtIdx(s.x.interaction)), sort: (s) => s.x.interaction },
    { id: 'ac', label: 'Alcance Composto', num: true, render: (s) => (s.x.reach === null ? <span className="nd" title="A rede não traz visualizações">{ND}</span> : fmtIdx(s.x.reach)), sort: (s) => s.x.reach },
    { id: 'mix', label: 'Composição', render: (s) => <MixBar s={s} /> },
    { id: 'q', label: 'Perfil', render: (s) => { const q = quadrantOf(s, qmeds); return q ? <span className="pill" style={{ background: qinfo[q].color, color: q === 'discreto' || q === 'vitrine' ? '#07333a' : '#fff' }} title={qinfo[q].hint}>{qinfo[q].label}</span> : <span className="nd">{ND}</span>; }, sort: (s) => quadrantOf(s, qmeds) },
    { id: 'l', label: 'Link', render: (s) => <a className="link" href={s.p.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>abrir</a> },
  ];
  const exportT = (): Table => ({ name: 'indice-ranking', headers: ['Data', 'Rede', 'Descrição', 'Formato', 'Tema', 'Compartilhamentos', 'Comentários', 'Curtidas', 'Visualizações', 'Interação Composta', 'Alcance Composto', 'Índice de Desempenho', 'Índice ÷ mediana da rede', 'Perfil', 'Link'],
    rows: rows.map((s) => [s.p.date, PLATFORM_BY_ID[s.p.platform].name, s.p.caption, FORMAT_BY_ID[s.p.format].name, themeName(s.p.themeId), s.p.metrics.shares, s.p.metrics.comments, s.p.metrics.likes, s.p.metrics.views, s.x.interaction, s.x.reach, s.x.index, relative(s, meds), (() => { const q = quadrantOf(s, qmeds); return q ? qinfo[q].label : null; })(), s.p.url]) });
  return (
    <Section title="Ranking pelo Índice de Desempenho" sub="Ordenado pelo Índice de Desempenho, do maior para o menor. A coluna '× mediana da rede' divide o índice pela mediana da rede no período, para comparar redes de escalas diferentes. Clique no título de outra coluna para reordenar.">
      <Panel light title="Publicações" tools={<><input className="inp" placeholder="Buscar texto ou link" aria-label="Buscar publicações" value={search} onChange={(e) => setSearch(e.target.value)} /><ExportButtons table={exportT} /></>}>
        <div className="f-row" style={{ marginBottom: 10 }}>
          <div className="f-group"><span className="f-label">Perfil</span><Segmented value={quad} label="Perfil" options={[{ id: 'all', label: 'Todos' }, ...QUADRANTS.map((q) => ({ id: q.id, label: q.label }))]} onChange={(v) => setQuad(v as 'all' | Quadrant)} /></div>
        </div>
        <DataTable rows={rows} defaultSort="i" cols={cols} rowKey={(s) => s.p.id} onRowClick={(s) => onPost(s.p)} pageSize={10} />
        <p className="small muted" style={{ marginTop: 8 }}>Composição: participação de visualizações, compartilhamentos, comentários e curtidas (já com os pesos) no índice da publicação. Clique em uma linha para ver o detalhe.</p>
      </Panel>
    </Section>
  );
}

function MixBar({ s }: { s: Scored }) {
  const t = s.x.index || 1;
  const parts = (['views', 'shares', 'comments', 'likes'] as const).map((k) => ({ k, v: (s.x[k] / t) * 100 }));
  return (
    <span className="idx-mix" title={parts.map((p) => `${PART_LABEL[p.k]}: ${fmtPct(p.v, 1)}`).join(' · ')}>
      {parts.map((p) => (p.v > 0 ? <i key={p.k} style={{ width: `${p.v}%`, background: PART_COLORS[p.k] }} /> : null))}
    </span>
  );
}

