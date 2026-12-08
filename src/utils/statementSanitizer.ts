/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Sanitiza texto de extrato/fatura 100% localmente no navegador antes de qualquer chamada de rede.
 * Remove ou mascara PII (CPF, CNPJ, agência/conta, chaves Pix, e-mails, telefones e cabeçalhos de titular),
 * mantendo apenas datas, descrições de transações e valores.
 */
export function sanitizeStatementText(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  const lines = rawText.split(/\r?\n/);
  const sanitizedLines: string[] = [];

  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // 1. Remove linhas de cabeçalho que identificam o titular ou metadados bancários pessoais
    if (
      /^(?:titular|cliente|nome(?:\s+do\s+(?:cliente|titular|portador))?|portador|cpf\s*:|cnpj\s*:|endere[çc]o\s*:|cep\s*:|ag[êe]ncia(?:\s*\/\s*conta)?\s*:|conta(?:\s+corrente|\s+poupan[çc]a|\s+pagamento)?\s*:|ol[áa],\s+[a-zA-ZÀ-ÿ])/i.test(
        trimmed
      )
    ) {
      continue;
    }

    // Remove tags OFX de identificação bancária da conta do titular
    if (/^<(?:BANKID|BRANCHID|ACCTID|ACCTTYPE|ORG|FID)>/i.test(trimmed)) {
      continue;
    }

    // 2. Mascara CPFs formatados (000.000.000-00), parcialmente mascarados (***.000.000-**) ou rotulados
    line = line.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]');
    line = line.replace(/\*{3}\.\d{3}\.\d{3}-\*{2}/g, '[CPF]');
    line = line.replace(/\bcpf\s*:?\s*\d{11}\b/gi, '[CPF]');

    // 3. Mascara CNPJs (00.000.000/0000-00 ou rotulados)
    line = line.replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[CNPJ]');
    line = line.replace(/\bcnpj\s*:?\s*\d{14}\b/gi, '[CNPJ]');

    // 4. Mascara chaves Pix aleatórias (UUID v4 / EVP)
    line = line.replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      '[CHAVE_PIX]'
    );

    // 5. Mascara e-mails
    line = line.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]');

    // 6. Mascara números de telefone (com DDD)
    line = line.replace(/(?:\+55\s?)?(?:\(?\d{2}\)?\s?)9?\d{4}-\d{4}\b/g, '[TELEFONE]');

    // 7. Mascara números explícitos de agência e conta bancária
    line = line.replace(/\b(?:ag[êe]ncia|ag\.?)\s*:?\s*\d{3,6}(?:-[\dxX])?\b/gi, '[AGENCIA]');
    line = line.replace(
      /\b(?:conta(?:\s+corrente|\s+poupan[çc]a|\s+pagamento)?|c\/c|cc)\s*:?\s*[\d\.]{3,14}-[\dxX]\b/gi,
      '[CONTA]'
    );
    line = line.replace(/<(?:BANKID|BRANCHID|ACCTID)>[^<\r\n]+/gi, '');

    // 8. Mascara sequências isoladas de 11 dígitos que não sejam tags OFX de data (DTPOSTED/FITID)
    if (!/<(?:DTPOSTED|FITID|DTSTART|DTEND)>/i.test(line)) {
      line = line.replace(/(?<![\d.,/])\d{11}(?![\d.,/])/g, '[DOC]');
    }

    const cleanedLine = line.replace(/\s{2,}/g, ' ').trim();
    if (cleanedLine) {
      sanitizedLines.push(cleanedLine);
    }
  }

  return sanitizedLines.join('\n').trim();
}

/**
 * Verifica se o texto colado no chat se parece com um extrato ou fatura com múltiplas linhas/lançamentos.
 */
export function looksLikeStatementText(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;

  // Arquivo OFX colado diretamente
  if (/<OFX>/i.test(trimmed) || /<STMTTRN>/i.test(trimmed)) {
    return true;
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;

  const dateRegex =
    /\b(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez))\b/i;
  const amountRegex = /(?:r\$\s*)?-?\d{1,3}(?:\.\d{3})*,\d{2}|\b-?\d+\.\d{2}\b/i;

  let linesWithDateAndAmount = 0;
  let linesWithAmount = 0;

  for (const line of lines) {
    const hasAmount = amountRegex.test(line);
    const hasDate = dateRegex.test(line);
    if (hasAmount) linesWithAmount++;
    if (hasAmount && hasDate) linesWithDateAndAmount++;
  }

  // Pelo menos 2 linhas com data + valor, ou 3+ linhas tabulares com valores
  return linesWithDateAndAmount >= 2 || (lines.length >= 3 && linesWithAmount >= 3);
}
