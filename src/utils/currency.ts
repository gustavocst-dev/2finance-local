/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Converte centavos inteiros (ex: 4550) para string formatada em Real (ex: "R$ 45,50").
 */
export function formatCentsToBRL(cents: number = 0): string {
  const safeCents = Math.round(Number(cents) || 0);
  const reais = safeCents / 100;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(reais);
}

/**
 * Converte valor em reais (float ou int) para centavos inteiros.
 * Evita problemas de precisão de ponto flutuante com Math.round.
 */
export function reaisToCents(reais: number): number {
  return Math.round(Number(reais || 0) * 100);
}

/**
 * Converte centavos para valor numérico em reais (ex: 4550 -> 45.50).
 */
export function centsToReais(cents: number): number {
  return (Number(cents) || 0) / 100;
}

/**
 * Limpa uma string de entrada monetária, removendo qualquer caractere inválido (letras, sinais, símbolos).
 * Retorna apenas os dígitos numéricos.
 */
export function sanitizeCurrencyInput(input: string): string {
  if (!input) return '';
  // Remove tudo que não for dígito
  return input.replace(/\D/g, '');
}

/**
 * Converte dígitos brutos de digitação para centavos inteiros.
 * Exemplo: "4550" -> 4550 centavos (R$ 45,50).
 * Exemplo: "5" -> 5 centavos (R$ 0,05).
 */
export function digitsToCents(digits: string): number {
  const clean = sanitizeCurrencyInput(digits);
  if (!clean) return 0;
  return parseInt(clean, 10);
}

/**
 * Formata dígitos brutos para exibição monetária amigável enquanto o usuário digita.
 * Exemplo: "4550" -> "R$ 45,50"
 * Exemplo: "" -> "R$ 0,00"
 */
export function formatDigitsToMask(digits: string): string {
  const cents = digitsToCents(digits);
  return formatCentsToBRL(cents);
}

/**
 * Faz o parse seguro de uma string informada pelo usuário (ex: "1250,75", "1.250,75", "45", "45.50")
 * para centavos inteiros, validando e rejeitando caracteres malformados.
 */
export function parseStringToCents(valueStr: string): number {
  if (!valueStr) return 0;
  let str = valueStr.trim().replace(/^R\$\s?/, '');

  // Se tiver caracteres inválidos como letras, sinais + ou -, notação científica
  if (/[a-zA-Z\+\-\*\/]/.test(str)) {
    // Extrai apenas os números se houver dígitos
    str = str.replace(/[^\d,\.]/g, '');
  }

  // Se tem ponto e vírgula (ex: 1.250,75)
  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',')) {
    // Apenas vírgula decimal (ex: 45,50)
    str = str.replace(',', '.');
  }

  const num = parseFloat(str);
  if (isNaN(num)) return 0;
  return Math.round(num * 100);
}
