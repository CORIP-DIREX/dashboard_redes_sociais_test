import { useMemo, useState } from 'react';
import { FORMAT_BY_ID, PLATFORM_BY_ID } from '../data/catalog';
import { noteKey, parsePeakKey } from '../data/notes';
import { dayOf, fmtDMY } from '../domain/dates';
import { useStore } from '../state/store';
import type { Post } from '../types';
import type { Table } from '../utils/export';
import { Empty, ExportButtons, PlatformBadge, Segmented } from './ui/ui';

const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};
const fmtPeriod = (a: string, b: string) => (a === b ? fmtDMY(dayOf(a)) : `${fmtDMY(dayOf(a))} a ${fmtDMY(dayOf(b))}`);

interface Item { key: string; kind: 'pico' | 'post'; when: string; text: string; updatedAt: string; post: Post | null; start?: string; end?: string }

/** "Minhas anotações": tudo o que foi anotado neste navegador (não há login), com opção de ver a equipe toda e exportar. */
export function MyNotes() {
  const { ds, notes, myNotes, setOpenPost } = useStore();
  const [scope, setScope] = useState<'minhas' | 'todas'>('minhas');
  const byKey = useMemo(() => new Map(ds.posts.map((p) => [noteKey(p.url), p])), [ds.posts]);

  const all = useMemo<Item[]>(() => [...notes.values()].map((n) => {
    const pk = parsePeakKey(n.key);
    const post = pk ? null : byKey.get(n.key) ?? null;
    return { key: n.key, kind: pk ? 'pico' : 'post', when: pk ? fmtPeriod(pk.start, pk.end) : post ? fmtDMY(post.day) : '', text: n.text, updatedAt: n.updatedAt, post, start: pk?.start, end: pk?.end } as Item;
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [notes, byKey]);

  const mine = useMemo(() => all.filter((i) => myNotes.has(i.key)), [all, myNotes]);
  const items = scope === 'minhas' ? mine : all;

  const table = (): Table => ({
    name: scope === 'minhas' ? 'minhas-anotacoes' : 'anotacoes-da-equipe',
    headers: ['Tipo', 'Data ou período', 'Rede', 'Formato', 'Publicação', 'Link', 'Anotação', 'Atualizada em'],
    rows: items.map((i) => [i.kind === 'pico' ? 'Pico' : 'Publicação', i.when, i.post ? PLATFORM_BY_ID[i.post.platform].name : null, i.post ? FORMAT_BY_ID[i.post.format].name : null, i.post?.title ?? null, i.post?.url ?? null, i.text, fmtWhen(i.updatedAt)]),
  });

  return (
    <div className="mynotes">
      <div className="mn-bar">
        <Segmented value={scope} label="Quais anotações listar" onChange={setScope} options={[{ id: 'minhas', label: `Minhas (${mine.length})` }, { id: 'todas', label: `Da equipe (${all.length})` }]} />
        <span className="flex"><span className="small muted">Exportar {items.length} {items.length === 1 ? 'anotação' : 'anotações'}</span><ExportButtons table={table} /></span>
      </div>
      {items.length === 0 ? (
        <Empty>{scope === 'minhas' ? 'Você ainda não registrou anotações neste navegador. As que você salvar em publicações e picos aparecem aqui.' : 'Sem anotações registradas.'}</Empty>
      ) : (
        <ol className="mn-list">
          {items.map((i) => (
            <li key={i.key} className={`mn-item ${i.kind}`}>
              <div className="mn-side"><span className={`mn-pill ${i.kind}`}>{i.kind === 'pico' ? 'Pico' : 'Publicação'}</span><span className="small muted">{i.when}</span></div>
              <div className="mn-body">
                {i.post && <span className="flex"><PlatformBadge id={i.post.platform} /><b className="mn-title">{i.post.title}</b></span>}
                {i.kind === 'pico' && <b className="mn-title">Pico em {i.when}</b>}
                {!i.post && i.kind === 'post' && <b className="mn-title muted">Publicação fora da base atual</b>}
                <p className="mn-text">{i.text}</p>
                <span className="small muted">Atualizada em {fmtWhen(i.updatedAt)}</span>
              </div>
              <div className="mn-act">
                {i.post && <button type="button" className="btn sm" onClick={() => setOpenPost(i.post)}>Abrir detalhamento</button>}
                {i.post && <a className="btn sm" href={i.post.url} target="_blank" rel="noopener noreferrer">Abrir publicação ↗</a>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
