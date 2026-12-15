import { useState, type CSSProperties } from 'react';
import { Info } from './ui/Info';
import type { KpiResult } from '../domain/kpis';
import { fmtCompact, fmtDeltaPP, fmtDeltaPct, fmtInt, fmtPct, ND } from '../domain/format';
import { PLATFORM_BY_ID } from '../data/catalog';

export function fmtKpi(v: number | null, fmt: 'int' | 'pct' | 'compact'): string {
  if (v === null) return ND;
  return fmt === 'pct' ? fmtPct(v, 2) : fmt === 'int' ? fmtInt(v) : fmtCompact(v);
}

export function KpiCard({ r, hero, big, refDays }: { r: KpiResult; hero?: boolean; big?: boolean; refDays: number }) {
  const { def, value, delta, bench, have, miss } = r;
  const good = def.id === 'lost' ? (delta ?? 0) < 0 : (delta ?? 0) > 0;
  const flat = delta !== null && Math.abs(delta) < 0.05;
  const cls = delta === null || flat ? 'flat' : good ? 'up' : 'down';
  const arrow = delta === null || flat ? '●' : (delta as number) > 0 ? '▲' : '▼';
  const partial = value !== null && miss.length > 0;
  return (
    <div className={`kpi${hero ? ' hero' : ''}${big ? ' big' : ''}${value === null ? ' bad-cov' : ''}`}>
      <div className="k-label">
        <span title={def.hint}>{def.label}</span>
        {partial && <span className="cov" title={`Disponível em: ${have.map((p) => PLATFORM_BY_ID[p].name).join(', ')}. Indisponível em: ${miss.map((p) => PLATFORM_BY_ID[p].name).join(', ')}.`}>{have.length} de {have.length + miss.length} redes</span>}
      </div>
      {value === null ? <div className="k-value k-na">{ND}</div> : <div className="k-value">{fmtKpi(value, def.fmt)}</div>}
      {value === null ? (
        <div className="k-extra">{have.length === 0 ? 'Indisponível para as redes selecionadas.' : 'Sem dados calculáveis no período.'}</div>
      ) : (
        <>
          <div className={`k-delta ${cls}`}>{arrow} {delta === null ? 'variação não calculável' : def.delta === 'pp' ? `${fmtDeltaPP(delta)} vs. período anterior` : `${fmtDeltaPct(delta)} vs. período anterior`}</div>
          {bench ? (
            <div className="k-bench">
              <span>Benchmark ({refDays} d): <b>{fmtKpi(bench.median, def.fmt)}</b></span>
              <span className={`pill ${bench.status}`} title={`Faixa de referência (Q1–Q3): ${fmtKpi(bench.q1, def.fmt)} a ${fmtKpi(bench.q3, def.fmt)} · ${bench.windows} janelas`}>{bench.status === 'acima' ? '▲ acima do padrão' : bench.status === 'abaixo' ? '▼ abaixo do padrão' : '● dentro do padrão'}</span>
            </div>
          ) : def.stock ? <div className="k-bench">Indicador de estoque: veja o crescimento.</div> : <div className="k-bench">Benchmark: histórico insuficiente</div>}
          {r.medianPerPost !== null && <div className="k-extra">Mediana por publicação: <b>{fmtCompact(r.medianPerPost)}</b></div>}
        </>
      )}
    </div>
  );
}

/** Cartão enxuto: apenas o big number e o sinal de variação frente ao período anterior. */
export function KpiLite({ r }: { r: KpiResult }) {
  const { def, value, delta } = r;
  const good = def.id === 'lost' ? (delta ?? 0) < 0 : (delta ?? 0) > 0;
  const flat = delta === null || Math.abs(delta) < 0.05;
  return (
    <div className="kpi lite hero big">
      <div className="k-label"><span>{def.label}</span></div>
      {value === null ? <div className="k-value k-na">{ND}</div> : <div className="k-value">{fmtKpi(value, def.fmt)}</div>}
      {value !== null && <div className={`k-delta ${flat ? 'flat' : good ? 'up' : 'down'}`}>{flat ? '●' : (delta as number) > 0 ? '▲' : '▼'} {delta === null ? 'variação não calculável' : def.delta === 'pp' ? `${fmtDeltaPP(delta)} vs. período anterior` : `${fmtDeltaPct(delta)} vs. período anterior`}</div>}
    </div>
  );
}

const deltaTxt = (r: KpiResult) => (r.delta === null ? 'variação não calculável' : r.def.delta === 'pp' ? `${fmtDeltaPP(r.delta)} vs. anterior` : `${fmtDeltaPct(r.delta)} vs. anterior`);
const deltaCls = (r: KpiResult) => (r.delta === null || Math.abs(r.delta) < 0.05 ? 'flat' : (r.def.id === 'lost' ? r.delta < 0 : r.delta > 0) ? 'up' : 'down');

/** Como cada indicador cruzado é calculado (aparece só no ícone “i”, para não poluir o cartão). */
const FORMULA: Record<string, string> = {
  engPerPost: 'Engajamento total ÷ número de publicações com engajamento completo.',
  er: 'Engajamento ÷ visualizações (ou impressões, conforme a base de cada rede) × 100. Só é consolidada entre redes com a mesma base.',
  viewsPerPost: 'Visualizações ÷ número de publicações com visualizações informadas.',
  imprPerPost: 'Impressões ÷ número de publicações com impressões informadas.',
  viewsPerFollower: '(Visualizações ÷ publicações) ÷ seguidores no fim do período × 100.',
  net: 'Novos seguidores − perdas de seguidores.',
  growth: 'Saldo líquido ÷ seguidores no início do período × 100.',
  engagement: 'Curtidas/reações + comentários/respostas + compartilhamentos/republicações. Salvamentos ficam de fora.',
};
const withInfo = (r: KpiResult) => FORMULA[r.def.id] ? <Info label={`Como ${r.def.label} é calculado`}>{FORMULA[r.def.id]}</Info> : null;

const miniDelta = (r: KpiResult) => (r.value === null || r.delta === null ? null : <small className={`k-delta ${deltaCls(r)}`}>{r.def.delta === 'pp' ? fmtDeltaPP(r.delta) : fmtDeltaPct(r.delta)}</small>);

const COMPOSICAO: { id: string; color: string }[] = [{ id: 'likes', color: '#0e5a52' }, { id: 'comments', color: '#36c7a6' }, { id: 'shares', color: '#f5a623' }];

/** De que é feito o engajamento: barra única repartida entre curtidas, comentários e compartilhamentos. */
function Composition({ items }: { items: KpiResult[] }) {
  const parts = COMPOSICAO.flatMap((c) => { const r = items.find((x) => x.def.id === c.id); return r && r.value ? [{ ...c, label: r.def.label, value: r.value }] : []; });
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return null;
  return (
    <div className="sb-comp">
      <span className="sb-drawer-h">De que é feito o engajamento</span>
      <div className="sb-bar" aria-hidden>{parts.map((p) => <i key={p.id} style={{ flexGrow: p.value, background: p.color }} />)}</div>
      <ul>{parts.map((p) => <li key={p.id}><i style={{ background: p.color }} />{p.label} <b>{fmtPct((p.value / total) * 100, 1)}</b></li>)}</ul>
    </div>
  );
}

export interface ScoreItem { id: string; title: string; principal?: boolean; main: KpiResult; others: KpiResult[]; note?: string }

/** saldo de seguidores é lido como ganho ou perda no período */
const saldo = (r: KpiResult) => (r.def.id !== 'net' || r.value === null ? null : r.value > 0 ? { cls: 'up', txt: '▲ Ganho no período' } : r.value < 0 ? { cls: 'down', txt: '▼ Perda no período' } : { cls: 'flat', txt: '● Sem variação no período' });

/** saldo mostra o sinal: +4,6 mil / -1.200 */
const show = (r: KpiResult) => (r.def.id === 'net' && r.value !== null && r.value > 0 ? '+' : '') + fmtKpi(r.value, r.def.fmt);

/**
 * Placar: os números principais lado a lado; os indicadores de apoio de cada um abrem numa gaveta abaixo da faixa
 * (uma por vez). Se o indicador principal não tem dado, o primeiro de apoio com valor assume o destaque.
 */
export function ScoreBoard({ items }: { items: ScoreItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const cards = items.map((it) => {
    if (it.main.value !== null) return it;
    const alt = it.others.find((r) => r.value !== null);
    return alt ? { ...it, main: alt, others: [it.main, ...it.others.filter((r) => r !== alt)] } : it;
  });
  const idx = cards.findIndex((c) => c.id === open);
  const cur = idx >= 0 ? cards[idx] : null;
  return (
    <div className="sb">
      {cards.map((c, i) => (
        <section key={c.id} className={`sb-card${c.principal ? ' hero' : ''}${open === c.id ? ' open' : ''}`} style={{ '--o': i } as CSSProperties} aria-label={c.title}>
          <h4><span><i className="dot" />{c.title}</span>{c.principal && <span className="sb-tag">KPI principal</span>}</h4>
          <span className="sb-label">{c.main.def.label}{withInfo(c.main)}</span>
          <span className="sb-big">{show(c.main)}</span>
          <span className={`k-delta ${saldo(c.main) ? saldo(c.main)!.cls : deltaCls(c.main)}`}>{c.main.value === null ? 'Indisponível no recorte' : saldo(c.main) ? `${saldo(c.main)!.txt}${c.main.delta === null ? '' : ` · ${deltaTxt(c.main)}`}` : c.main.delta === null ? '\u00a0' : deltaTxt(c.main)}</span>
          <button type="button" className="sb-toggle" aria-expanded={open === c.id} aria-controls="sb-drawer" onClick={() => setOpen(open === c.id ? null : c.id)}>
            {open === c.id ? 'Recolher' : `Ver ${c.others.length} ${c.others.length === 1 ? 'indicador' : 'indicadores'}`}<span className="sb-chev" aria-hidden>▾</span>
          </button>
        </section>
      ))}
      {cur && (
        <div key={cur.id} id="sb-drawer" className="sb-drawer" style={{ '--o': idx } as CSSProperties} role="region" aria-label={`Indicadores de apoio: ${cur.title}`}>
          <span className="sb-drawer-h">{cur.title} · indicadores de apoio</span>
          <ul className="sb-tiles">
            {cur.others.map((r) => (
              <li key={r.def.id} title={r.def.hint}>
                <span>{r.def.label}{withInfo(r)}</span>
                <b>{show(r)}</b>
                {miniDelta(r)}
              </li>
            ))}
          </ul>
          <Composition items={cur.others} />
          {cur.note && <p className="small muted sb-note">{cur.note}</p>}
        </div>
      )}
    </div>
  );
}
