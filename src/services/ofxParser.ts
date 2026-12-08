/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ParsedExtratoItem {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // in Reais (float)
  type: 'income' | 'expense';
  suggestedCategory: string;
}

/**
 * Categorizador inteligente baseado em palavras-chave bancárias brasileiras
 */
export function guessCategory(description: string, type: 'income' | 'expense'): string {
  const desc = description.toLowerCase();

  if (type === 'income') {
    if (desc.includes('salario') || desc.includes('folha') || desc.includes('remunera') || desc.includes('ted recebid')) {
      return 'Salário';
    }
    if (desc.includes('pix recebid') || desc.includes('transferencia recebid')) {
      return 'Pix Recebido';
    }
    return 'Outras Receitas';
  }

  // Despesas
  if (desc.includes('mercado') || desc.includes('supermercado') || desc.includes('carrefour') || desc.includes('pao de acucar') || desc.includes('assai') || desc.includes('atacad')) {
    return 'Supermercado';
  }
  if (desc.includes('ifood') || desc.includes('restaurante') || desc.includes('mcdonald') || desc.includes('burger') || desc.includes('cafe') || desc.includes('padaria') || desc.includes('lanchonete')) {
    return 'Alimentação';
  }
  if (desc.includes('uber') || desc.includes('99app') || desc.includes('combustivel') || desc.includes('posto') || desc.includes('gasolina') || desc.includes('estacionamento') || desc.includes('pedagio')) {
    return 'Transporte';
  }
  if (desc.includes('aluguel') || desc.includes('condominio') || desc.includes('enel') || desc.includes('cpfl') || desc.includes('sabesp') || desc.includes('luz') || desc.includes('agua') || desc.includes('gas') || desc.includes('internet') || desc.includes('claro') || desc.includes('vivo')) {
    return 'Moradia & Contas';
  }
  if (desc.includes('farmacia') || desc.includes('droga') || desc.includes('hospital') || desc.includes('consulta') || desc.includes('laboratorio')) {
    return 'Saúde';
  }
  if (desc.includes('netflix') || desc.includes('spotify') || desc.includes('cinema') || desc.includes('steam') || desc.includes('hbo') || desc.includes('disney')) {
    return 'Lazer';
  }
  return 'Outras Despesas';
}

/**
 * Converte strings de datas de extrato para formato padrão YYYY-MM-DD
 */
export function normalizeExtratoDate(raw: string): string {
  const cleaned = raw.trim();

  // Caso YYYYMMDD ou YYYYMMDDHHMMSS (OFX)
  if (/^\d{8}/.test(cleaned)) {
    const y = cleaned.substring(0, 4);
    const m = cleaned.substring(4, 6);
    const d = cleaned.substring(6, 8);
    return `${y}-${m}-${d}`;
  }

  // Caso DD/MM/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(cleaned)) {
    const [d, m, y] = cleaned.split('/');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Caso YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return cleaned;
  }

  const now = new Date();
  return now.toISOString().split('T')[0];
}

/**
 * Parser de arquivos OFX (Open Financial Exchange - bancos brasileiros como Nubank, Itaú, Bradesco, Inter, Caixa, BB)
 */
export function parseOfxContent(ofxText: string): ParsedExtratoItem[] {
  const items: ParsedExtratoItem[] = [];

  // Localiza cada bloco <STMTTRN>...</STMTTRN>
  const stmtRegex = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|$)/gi;
  let match: RegExpExecArray | null;

  while ((match = stmtRegex.exec(ofxText)) !== null) {
    const block = match[1];

    const getTagValue = (tag: string): string => {
      // Tags podem vir fechadas <TAG>val</TAG> ou abertas estilo SGML <TAG>val\n
      const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
      const res = regex.exec(block);
      return res ? res[1].trim() : '';
    };

    const trnType = getTagValue('TRNTYPE');
    const dtPosted = getTagValue('DTPOSTED');
    const trnAmt = getTagValue('TRNAMT').replace(',', '.');
    const memo = getTagValue('MEMO') || getTagValue('NAME') || 'Lançamento bancário';
    const fitId = getTagValue('FITID') || Math.random().toString(36).substring(2, 9);

    const amountFloat = parseFloat(trnAmt);
    if (isNaN(amountFloat) || amountFloat === 0) continue;

    const isExpense = amountFloat < 0 || trnType.toUpperCase() === 'DEBIT';
    const absoluteAmount = Math.abs(amountFloat);
    const dateFormatted = normalizeExtratoDate(dtPosted);
    const type: 'income' | 'expense' = isExpense ? 'expense' : 'income';

    items.push({
      id: fitId,
      date: dateFormatted,
      description: memo,
      amount: absoluteAmount,
      type,
      suggestedCategory: guessCategory(memo, type),
    });
  }

  return items;
}

/**
 * Parser de arquivos CSV comuns de extratos bancários brasileiros (Nubank, Itaú, Inter, etc)
 */
export function parseCsvContent(csvText: string): ParsedExtratoItem[] {
  const items: ParsedExtratoItem[] = [];
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (lines.length < 2) return items;

  // Detecta separador (, ou ;)
  const firstLine = lines[0];
  const separator = firstLine.includes(';') ? ';' : ',';

  // Identifica índices de colunas com base no cabeçalho
  const headerCols = firstLine.split(separator).map((c) => c.trim().toLowerCase().replace(/["']/g, ''));

  let dateIdx = headerCols.findIndex((c) => c.includes('data') || c.includes('date'));
  let descIdx = headerCols.findIndex((c) => c.includes('desc') || c.includes('hist') || c.includes('memo') || c.includes('título') || c.includes('titulo'));
  let amtIdx = headerCols.findIndex((c) => c.includes('valor') || c.includes('amount') || c.includes('total'));

  // Fallbacks razoáveis caso não haja cabeçalho explícito padrão
  if (dateIdx === -1) dateIdx = 0;
  if (descIdx === -1) descIdx = 1;
  if (amtIdx === -1) amtIdx = headerCols.length > 2 ? 2 : 1;

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine.trim()) continue;

    // Split respeitando aspas
    const cols = rawLine.split(separator).map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length <= Math.max(dateIdx, amtIdx)) continue;

    const rawDate = cols[dateIdx];
    const rawDesc = cols[descIdx] || 'Lançamento extrato';
    let rawAmount = cols[amtIdx] || '0';

    // Limpa valor: remove R$, pontos de milhar e troca vírgula decimal por ponto
    rawAmount = rawAmount.replace(/R\$\s*/g, '').trim();
    if (rawAmount.includes(',') && rawAmount.includes('.')) {
      rawAmount = rawAmount.replace(/\./g, '').replace(',', '.');
    } else if (rawAmount.includes(',')) {
      rawAmount = rawAmount.replace(',', '.');
    }

    const amountFloat = parseFloat(rawAmount);
    if (isNaN(amountFloat) || amountFloat === 0) continue;

    const isExpense = amountFloat < 0;
    const absVal = Math.abs(amountFloat);
    const dateFormatted = normalizeExtratoDate(rawDate);
    const type: 'income' | 'expense' = isExpense ? 'expense' : 'income';

    items.push({
      id: `csv-${i}-${Math.random().toString(36).substring(2, 6)}`,
      date: dateFormatted,
      description: rawDesc,
      amount: absVal,
      type,
      suggestedCategory: guessCategory(rawDesc, type),
    });
  }

  return items;
}
