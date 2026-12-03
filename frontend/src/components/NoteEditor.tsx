import { useState } from 'react';
import { canAnnotate, MAX_NOTE, noteKey } from '../data/notes';
import { useStore } from '../state/store';
import { Note } from './ui/ui';

const PASS_KEY = 'camara.notes.senha'; // sessionStorage: some ao fechar a aba
const readPass = () => { try { return sessionStorage.getItem(PASS_KEY) ?? ''; } catch { return ''; } };
const keepPass = (v: string) => { try { if (v) sessionStorage.setItem(PASS_KEY, v); else sessionStorage.removeItem(PASS_KEY); } catch { /* sem armazenamento: pede de novo */ } };

const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

/** Anotação única de uma publicação ou de um pico (`link`). Depois de salva, não é editada nem excluída pelo site. Use `key` para não levar o rascunho a outro alvo. */
export function NoteEditor({ link, title }: { link: string; title?: string }) {
  const { notes, notesStatus, writeNote } = useStore();
  const note = notes.get(noteKey(link)) ?? null;
  const [draft, setDraft] = useState<string | null>(null);
  const [password, setPassword] = useState(readPass);
  const [askPass, setAskPass] = useState(() => !readPass());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editable = notesStatus === 'online' && canAnnotate(link);
  const editing = draft !== null;
  // outra pessoa anotou enquanto este rascunho estava aberto: não sobrescreve
  const taken = editing && note !== null;

  // a senha pode ter sido digitada em outro editor da mesma tela: relê ao abrir
  const syncPass = () => { const saved = readPass(); if (saved) setPassword(saved); setAskPass(!saved); setError(null); };

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await writeNote({ action: 'salvar', link, password, text: draft?.trim(), version: 0 });
    setBusy(false);
    if (r.ok) {
      keepPass(password);
      setAskPass(false);
      setDraft(null);
      return;
    }
    if (r.error === 'nao_autorizado') { keepPass(''); setAskPass(true); }
    setError(r.message);
  };

  const passField = askPass && (
    <label className="small">Senha da equipe{' '}
      <input className="inp" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
    </label>
  );

  return (
    <section aria-label="Anotação">
      {title && <h4 style={{ margin: '16px 0 6px' }}>{title}</h4>}
      {note ? (
        <>
          <p style={{ whiteSpace: 'pre-line', margin: '0 0 4px' }}>{note.text}</p>
          <p className="small muted" style={{ margin: '0 0 8px' }}>Atualizada em {fmtWhen(note.updatedAt)}</p>
        </>
      ) : !editing && <p className="small muted">Sem anotação.</p>}

      {notesStatus === 'carregando' && <p className="small muted">Carregando anotações…</p>}
      {notesStatus === 'reserva' && <Note warn>Serviço de anotações indisponível: exibindo a última cópia publicada, somente leitura.</Note>}
      {!canAnnotate(link) && <p className="small muted">Esta publicação não tem um link válido na planilha e não aceita anotação.</p>}

      {editable && !editing && !note && (
        <div className="flex">
          <button className="btn sm" onClick={() => { syncPass(); setDraft(''); }}>Adicionar anotação</button>
        </div>
      )}

      {editing && (
        <form className="grid" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (draft.trim() && password && !taken) void send(); }}>
          <textarea className="inp" rows={5} maxLength={MAX_NOTE} aria-label="Texto da anotação" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <span className="small muted">{draft.length}/{MAX_NOTE} · visível a qualquer visitante do dashboard; não inclua dados pessoais. Depois de salva, não pode ser alterada pelo site.</span>
          {taken && !busy && <Note warn>Outra pessoa salvou uma anotação aqui enquanto você escrevia. O seu texto não será salvo; copie-o se precisar.</Note>}
          {passField}
          <div className="flex">
            <button className="btn sm primary" type="submit" disabled={busy || taken || !draft.trim() || !password}>{busy ? 'Salvando…' : 'Salvar'}</button>
            <button className="btn sm" type="button" disabled={busy} onClick={() => { setDraft(null); setError(null); }}>Cancelar</button>
          </div>
        </form>
      )}

      {error && <Note warn>{error}</Note>}
    </section>
  );
}
