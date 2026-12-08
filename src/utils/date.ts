/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Retorna o mês e ano atual no formato YYYY-MM baseado na data local do usuário.
 */
export function getCurrentMonth(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Retorna a data de hoje no formato YYYY-MM-DD.
 */
export function getTodayDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Retorna o mês anterior (YYYY-MM).
 */
export function getPreviousMonth(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const date = new Date(y, m - 1 - 1, 1);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Retorna o próximo mês (YYYY-MM).
 */
export function getNextMonth(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const date = new Date(y, m - 1 + 1, 1);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/**
 * Retorna o nome amigável do mês em português (ex: "Novembro de 2026").
 */
export function formatMonthName(monthStr: string): string {
  if (!monthStr || !monthStr.includes('-')) return '';
  const [y, m] = monthStr.split('-').map(Number);
  const name = MONTH_NAMES[m - 1] || '';
  return `${name} de ${y}`;
}

/**
 * Converte data ISO YYYY-MM-DD para formato brasileiro DD/MM/AAAA.
 */
export function formatDateToBR(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  return dateStr;
}

/**
 * Verifica se um lançamento está atrasado (status pendente e data de vencimento anterior à data de hoje).
 */
export function isOverdue(dueDateStr: string, status: string): boolean {
  if (status !== 'pending') return false;
  const today = getTodayDateString();
  return dueDateStr < today;
}

/**
 * Verifica se vence hoje.
 */
export function isDueToday(dueDateStr: string, status: string): boolean {
  if (status !== 'pending') return false;
  return dueDateStr === getTodayDateString();
}

/**
 * Verifica se vence nos próximos N dias (padrão 7 dias).
 */
export function isDueSoon(dueDateStr: string, status: string, daysAhead: number = 7): boolean {
  if (status !== 'pending') return false;
  const today = getTodayDateString();
  if (dueDateStr < today) return false;

  const due = new Date(dueDateStr + 'T00:00:00');
  const now = new Date(today + 'T00:00:00');
  const diffDays = Math.round((due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays >= 0 && diffDays <= daysAhead;
}

/**
 * Retorna o mês limite futuro permitido para navegação mensal (Mês atual + N meses, padrão 12 meses)
 */
export function getMaxAllowedMonth(monthsAhead: number = 12): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + monthsAhead, 1);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Verifica se pode navegar para o mês anterior respeitando o início histórico
 */
export function canNavigatePrevious(currentMonth: string, startMonth?: string): boolean {
  if (!startMonth) return true;
  return currentMonth > startMonth;
}

/**
 * Verifica se pode navegar para o mês seguinte respeitando o limite móvel de 12 meses
 */
export function canNavigateNext(currentMonth: string, maxMonth?: string): boolean {
  const max = maxMonth || getMaxAllowedMonth(12);
  return currentMonth < max;
}

/**
 * Formata data de forma amigável: "Hoje", "Ontem" ou "DD/MM/AAAA"
 */
export function formatFriendlyDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = dateStr.split('T')[0];
  const today = getTodayDateString();

  if (clean === today) return 'Hoje';

  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = getTodayDateString(yesterdayDate);
  if (clean === yesterday) return 'Ontem';

  return formatDateToBR(clean);
}
