import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Columns3, Plus } from 'lucide-react';
import { COMPARATOR_MODELS, compareByScore, weightedScore, type Comparator } from '../types/comparators';
import type { ViewSpaceMode } from '../types/finance';
import { apiRequest } from '../services/api';
import { comparatorDemo } from './comparatorDemo';
import { ComparatorOptions } from './ComparatorOptions';
import { ComparatorForm, newComparatorDetails, type ComparatorDetails } from './ComparatorForm';
import { comparatorCard as card, comparatorPrimary as primary, comparatorSecondary as secondary } from './comparatorStyles';

const scoreText = (score: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(score);

export function ComparatorsView({ viewMode, renderLegacy, onFinanceChange, demo = false }: {
  viewMode: ViewSpaceMode;
  demo?: boolean;
  onFinanceChange?: () => Promise<void>;
  renderLegacy?: (id: string) => ReactNode;
}) {
  const [comparators, setComparators] = useState<Comparator[] | null>(() => demo ? comparatorDemo : null);
  const [draft, setDraft] = useState<ComparatorDetails | null>(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const writeLock = useRef(false);
  const createId = useRef('');
  const alertRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState('');
  const [showLegacy, setShowLegacy] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const query = `?viewMode=${viewMode}`;
  const selected = comparators?.find(item => item.id === selectedId);

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setError('');
    void apiRequest<{ comparators: Comparator[] }>('/api/comparators' + query, { signal: controller.signal })
      .then(data => setComparators(data.comparators))
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [demo, query, refresh]);

  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  function reload() {
    setSelectedId('');
    setEditingDetails(false);
    setShowLegacy(false);
    setDraft(null);
    setComparators(null);
    setRefresh(previous => previous + 1);
  }

  async function save(path: string, payload: object, method = 'PUT') {
    if (demo || writeLock.current) return false;
    writeLock.current = true;
    setBusy(true);
    setError('');
    try {
      const { comparator } = await apiRequest<{ comparator: Comparator }>(`/api/comparators/${path}${query}`, {
        method, body: JSON.stringify(payload),
      });
      setComparators(items => items?.some(item => item.id === comparator.id)
        ? items.map(item => item.id === comparator.id ? comparator : item)
        : [...(items ?? []), comparator]);
      setSelectedId(comparator.id);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o comparador.');
      return false;
    } finally {
      setBusy(false);
      writeLock.current = false;
    }
  }

  function start(model: keyof typeof COMPARATOR_MODELS) {
    createId.current = crypto.randomUUID();
    setSelectedId('');
    setShowLegacy(false);
    setDraft(newComparatorDetails(model));
  }

  async function saveDetails(details: ComparatorDetails) {
    const id = editingDetails && selected ? selected.id : createId.current;
    if (await save(id, { ...details, revision: selected?.revision, create: !editingDetails })) {
      setDraft(null);
      setEditingDetails(false);
    }
  }

  return <section className={`grid min-w-0 gap-4 ${demo ? '' : 'pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0'}`}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-extrabold"><Columns3 className="h-6 w-6 text-app-accent" />Comparadores</h2>
        <p className="text-sm text-app-muted">Compare opções, custos e prioridades antes de decidir.</p>
      </div>
      {!demo && <button className={primary} disabled={!comparators || busy} onClick={() => { setEditingDetails(false); start('blank'); }}>
        <Plus className="h-4 w-4" />Novo comparador
      </button>}
    </header>
    {error && <div ref={alertRef} role="alert" tabIndex={-1} className={`${card} flex flex-wrap items-center gap-2 text-sm`}>
      <p>{error}</p>
      <button className={secondary} disabled={busy} onClick={reload}>{comparators ? 'Recarregar lista' : 'Tentar novamente'}</button>
    </div>}
    {!comparators && !error && <p role="status">Carregando comparadores…</p>}
    {comparators?.length === 0 && draft === null && <>
      <h3 className="font-bold">Comece com um modelo</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(COMPARATOR_MODELS) as Array<keyof typeof COMPARATOR_MODELS>).map(model =>
          <button key={model} className={`${card} text-left font-bold`}
            onClick={() => start(model)}>{COMPARATOR_MODELS[model]}</button>)}
      </div>
    </>}
    {draft && <ComparatorForm key={createId.current} initial={draft} editing={false}
      busy={busy} onSave={details => void saveDetails(details)} onCancel={() => setDraft(null)} />}
    {!selected && draft === null && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {comparators?.map(item => {
        const ranked = item.options.filter(option => option.status !== 'rejected').sort((a, b) => compareByScore(item.criteria, a, b));
        const best = ranked[0];
        const score = best ? weightedScore(item.criteria, best.ratings) : null;
        const decided = item.options.some(option => option.status === 'chosen');
        return <button key={item.id} className={`${card} grid gap-2 text-left`} onClick={() => setSelectedId(item.id)}>
          <span className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="text-app-muted">{COMPARATOR_MODELS[item.model]}</span>
            <span className="font-semibold text-app-accent">{decided ? 'Decidido' : 'Comparando'}</span>
          </span>
          <strong className="break-words text-lg">{item.name}</strong>
          <span className="text-sm text-app-muted">{item.options.length} {item.options.length === 1 ? 'opção' : 'opções'}</span>
          <span className="break-words text-sm">{best && score !== null ? `Melhor nota: ${best.name} · ${scoreText(score)}/5` : 'Nenhuma opção avaliada'}</span>
        </button>;
      })}
    </div>}
    {selected && <>
      <div className={`${card} grid gap-3`}>
        <div><button className={secondary} disabled={busy} onClick={() => { setSelectedId(''); setShowLegacy(false); setEditingDetails(false); }}>Voltar aos comparadores</button></div>
        <div>
          <h3 className="break-words text-lg font-extrabold">{selected.name}</h3>
          <p className="break-words text-sm text-app-muted">
            {selected.legacyType ?? COMPARATOR_MODELS[selected.model]}
            {selected.quantity && ` · ${selected.quantity.amount.toLocaleString('pt-BR')} ${selected.quantity.label}`}
          </p>
        </div>
        {!demo && <div><button className={secondary} disabled={busy} onClick={() => { setShowLegacy(false); setEditingDetails(!editingDetails); }}>Editar comparador</button></div>}
        {selected.legacyType && renderLegacy && <div>
          <button className={secondary} disabled={busy} aria-expanded={showLegacy}
            onClick={() => { setEditingDetails(false); setShowLegacy(!showLegacy); }}>
            {showLegacy ? 'Fechar projeto original' : 'Ver projeto original'}
          </button>
        </div>}
      </div>
      {editingDetails && <ComparatorForm key={selected.id} initial={selected} editing busy={busy}
        onSave={details => void saveDetails(details)} onCancel={() => setEditingDetails(false)} />}
      {showLegacy && renderLegacy?.(selected.id)}
      {!showLegacy && !editingDetails && <ComparatorOptions key={selected.id} comparator={selected} busy={busy} save={save}
        demo={demo} shared={viewMode === 'shared'} onFinanceChange={onFinanceChange} />}
    </>}
  </section>;
}
