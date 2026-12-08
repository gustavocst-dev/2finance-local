import type { AssistantResponse } from './assistantService.js';
import { projectPlans, projectScope, projectView } from './projects.js';
import { formatCentsToBRL as brl } from '../src/utils/currency.js';

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function answerProjectQuestion(userId: string, message: string, today: string, shared: boolean,
  projectId?: string, lastQuestion?: string): AssistantResponse | undefined {
  const words = normalize(message);
  const info = /\b(quanto|quantos|qual|quais|estamos|como|mostre|temos|vence|vencem|resumo)\b/.test(words);
  if (!info || /^(registre|crie|lance|pague|adicione|transfira|edite|remova|marque)\b/.test(words)) return;
  const explicit = /\bprojetos?\b/.test(words) || /\b(noss[oa]|meu|minha|a|o) (casamento|reforma|viagem)\b/.test(words);
  const scope = projectScope(userId, shared);
  const reply = (message: string, status: AssistantResponse['status'] = 'success'): AssistantResponse =>
    ({ message, status, actionTaken: 'none' });
  if (!scope) return explicit || projectId ? reply('Abra um espaço compartilhado ativo para consultar seus projetos.', 'clarification') : undefined;

  const plans = projectPlans(scope);
  const inText = (value: string) => plans.filter(plan => {
    const name = normalize(plan.name);
    return name.length >= 3 && (' ' + value + ' ').includes(' ' + name + ' ');
  });
  const matches = inText(words);
  if (!matches.length && !explicit && !projectId) return;
  const named = matches.length ? matches : plans.filter(plan =>
    (plan.type === 'wedding' && /\bcasamento\b/.test(words)) ||
    (plan.type === 'renovation' && /\breforma\b/.test(words)) ||
    (plan.type === 'trip' && /\bviagem\b/.test(words)));
  const previous = lastQuestion ? inText(normalize(lastQuestion)) : [];
  const choices = named.length ? named : projectId ? plans.filter(plan => plan.id === projectId)
    : previous.length ? previous : explicit && /\b(meu|nosso|neste|esse|do) projeto\b/.test(words) ? plans : [];
  if (choices.length !== 1) {
    return reply(choices.length > 1 ? 'Qual projeto você quer consultar? ' + choices.map(plan => plan.name).join(', ') + '.'
      : 'Diga o nome de um projeto deste espaço ou abra o assistente pelo projeto.', 'clarification');
  }

  const plan = projectView(choices[0], scope, today);
  const s = plan.summary;
  const pending = [...plan.legacyTransactions, ...plan.expenses.flatMap(item => item.transactions)]
    .filter(tx => tx.status === 'pending').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const displayDate = (value: string) => value.split('-').reverse().join('/');
  const entry = (tx: typeof pending[number]) => tx.description + ' · ' + brl(tx.amountCents) + ' · ' + displayDate(tx.dueDate);
  const title = plan.name + '\n\n';

  if (/\b(proxim[oa]s?|vencem|vencimento|parcelas|atrasad[oa]s?)\b/.test(words) && !/quanto falta pagar/.test(words)) {
    if (/\bproxim[oa]\b/.test(words)) {
      const next = pending.find(tx => tx.dueDate >= today);
      const overdue = pending.filter(tx => tx.dueDate < today).length;
      return reply(title + (next ? 'Próximo pagamento: ' + entry(next) + '.' : 'Nenhum próximo vencimento agendado.') +
        (overdue ? '\nParcelas atrasadas: ' + overdue + '.' : ''));
    }
    const list = /atrasad/.test(words) ? pending.filter(tx => tx.dueDate < today)
      : /este mes|nesse mes|neste mes/.test(words) ? pending.filter(tx => tx.dueDate.startsWith(today.slice(0, 7))) : pending;
    return reply(title + (list.length ? list.slice(0, 15).map(entry).join('\n') +
      (list.length > 15 ? '\nMais ' + (list.length - 15) + ' na agenda do projeto.' : '') : 'Nenhuma parcela pendente no período.'));
  }
  if (/contribu|cada pessoa|cada um|divisao/.test(words)) {
    return reply(title + plan.contributions.map(item =>
      item.name + ' pagou ' + brl(item.paidCents) + ' e tem ' + brl(item.shareCents) + ' de responsabilidade no orçamento.').join('\n'));
  }
  if (/guardar|economizar|guardado|reserva/.test(words)) {
    const monthly = s.monthlyNeededCents;
    return reply(title + 'Guardado: ' + brl(s.savedCents) + '. Faltam ' + brl(s.savingsGapCents) + ' para a meta.' +
      (monthly === null ? ' Defina um prazo futuro para calcular o valor mensal.' : monthly > 0
        ? ' Para chegar ao prazo, guarde ' + brl(monthly) + ' por mês, incluindo o mês atual.' : ' A meta de economia foi atingida.'));
  }
  if (/orcamento|planejado/.test(words)) {
    const difference = s.plannedCents - Math.max(s.contractedCents, s.pendingCents + s.paidCents);
    return reply(title + 'Orçamento: ' + brl(s.plannedCents) + '. Contratado: ' + brl(s.contractedCents) +
      '. Pago: ' + brl(s.paidCents) + '. ' + (difference < 0 ? 'Compromissos acima do orçamento em ' :
        'Margem do orçamento após compromissos de ') + brl(Math.abs(difference)) + '.');
  }
  if (/falta pagar|saldo restante|pendente|em aberto/.test(words)) {
    return reply(title + 'Faltam pagar ' + brl(s.pendingCents) + '.' +
      (s.undatedCents ? ' Desse total, ' + brl(s.undatedCents) + ' ainda não têm vencimento definido.' : ''));
  }
  if (/gast|quanto.*pag|quanto.*contrat/.test(words)) {
    return reply(title + 'Já foi pago ' + brl(s.paidCents) + '. O total contratado é ' + brl(s.contractedCents) + '.');
  }
  return reply(title + 'Planejado: ' + brl(s.plannedCents) + '. Contratado: ' + brl(s.contractedCents) +
    '. Pago: ' + brl(s.paidCents) + '. Pendente: ' + brl(s.pendingCents) + '. Guardado: ' + brl(s.savedCents) + '.');
}
