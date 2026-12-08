import { useRef, useState, type FormEvent } from 'react';
import type { ComparatorOption } from '../types/comparators';
import { comparatorControl as control, comparatorSecondary as secondary, showComparatorValidation, clearComparatorValidation } from './comparatorStyles';

export function ComparatorComments({ comments, busy, add }: {
  comments: ComparatorOption['comments'];
  busy: boolean;
  add?: (body: { id: string; text: string }) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const request = useRef<{ id: string; text: string } | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !add) {
      setError('Escreva um comentário antes de enviar.');
      return;
    }
    setError('');
    if (request.current?.text !== text) request.current = { id: crypto.randomUUID(), text };
    if (await add(request.current)) {
      request.current = null;
      setDraft('');
    }
  }
  return <details className="border-t border-app-border pt-2 text-sm">
    <summary className="cursor-pointer font-bold">Comentários ({comments.length})</summary>
    {comments.length === 0 && <p className="mt-2 text-app-muted">Ainda não há comentários.</p>}
    {comments.length > 0 && <ul className="mt-2 grid gap-2">
      {comments.map(comment => <li key={comment.id} className="min-w-0 border-b border-app-border pb-2">
        <time className="text-xs text-app-muted" dateTime={comment.date}>
          {new Date(comment.date).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
        </time>
        <p className="whitespace-pre-wrap break-words">{comment.text}</p>
      </li>)}
    </ul>}
    {add && <form className="mt-2 grid gap-2" onSubmit={event => void submit(event)} onInvalidCapture={showComparatorValidation} onInputCapture={clearComparatorValidation}>
      <label className="grid gap-1 font-semibold">Adicionar comentário
        <textarea className={control} rows={2} required maxLength={1000} disabled={busy || comments.length >= 30}
          value={draft} onChange={event => setDraft(event.target.value)} />
      </label>
      <div><button className={secondary} disabled={busy || comments.length >= 30}>Enviar comentário</button></div>
      {comments.length >= 30 && <p className="text-app-muted">Esta opção atingiu o limite de 30 comentários.</p>}
      {error && <p role="alert">{error}</p>}
    </form>}
  </details>;
}
