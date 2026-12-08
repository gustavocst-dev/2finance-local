export const comparatorCard = 'motion-card min-w-0 rounded-2xl border border-app-border bg-app-surface p-4 text-app-text sm:p-5';
export const comparatorControl = 'block w-full min-w-0 rounded-xl border border-app-muted/80 bg-app-surface px-3 py-2 text-sm text-app-text placeholder:text-app-muted';
export const comparatorPrimary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-petrol px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
export const comparatorSecondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-text disabled:opacity-50';

export function showComparatorValidation(event: React.InvalidEvent<HTMLFormElement>) {
  const field = event.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
  if (field.validity.valueMissing) field.setCustomValidity('Preencha este campo.');
  else if (field.validity.rangeUnderflow || field.validity.rangeOverflow) {
    const input = field as HTMLInputElement;
    field.setCustomValidity(`Informe um valor entre ${input.min} e ${input.max}.`);
  } else if (field.validity.stepMismatch) field.setCustomValidity('Informe um número inteiro.');
  else if (field.validity.badInput) field.setCustomValidity('Informe um valor válido.');
}

export function clearComparatorValidation(event: React.FormEvent<HTMLFormElement>) {
  const field = event.target;
  if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
    field.setCustomValidity('');
  }
}
