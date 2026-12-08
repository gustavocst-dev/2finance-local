/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Configura o worker local do PDF.js (100% client-side, sem envio de binário pela rede)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_PDF_SIZE_BYTES = 2 * 1024 * 1024; // 2MB
export const MAX_TEXT_SIZE_BYTES = 500 * 1024; // 500KB
export const ALLOWED_STATEMENT_EXTENSIONS = ['.pdf', '.csv', '.ofx', '.txt'] as const;

export type StatementFileExtension = (typeof ALLOWED_STATEMENT_EXTENSIONS)[number];

export class StatementImportError extends Error {
  code: 'UNSUPPORTED_EXTENSION' | 'FILE_TOO_LARGE' | 'SCANNED_PDF' | 'EMPTY_CONTENT' | 'READ_ERROR';

  constructor(
    code: 'UNSUPPORTED_EXTENSION' | 'FILE_TOO_LARGE' | 'SCANNED_PDF' | 'EMPTY_CONTENT' | 'READ_ERROR',
    message: string
  ) {
    super(message);
    this.name = 'StatementImportError';
    this.code = code;
  }
}

/**
 * Valida extensão e tamanho máximo antes de ler ou processar o arquivo.
 */
export function validateStatementFile(file: File): StatementFileExtension {
  const fileName = (file.name || '').toLowerCase().trim();
  const ext = ALLOWED_STATEMENT_EXTENSIONS.find((allowed) => fileName.endsWith(allowed));

  if (!ext) {
    throw new StatementImportError(
      'UNSUPPORTED_EXTENSION',
      'Formato não suportado. Envie arquivos .pdf, .csv, .ofx ou .txt, ou cole o texto do extrato diretamente no chat.'
    );
  }

  if (ext === '.pdf' && file.size > MAX_PDF_SIZE_BYTES) {
    throw new StatementImportError(
      'FILE_TOO_LARGE',
      'O arquivo PDF excede o limite de 2 MB. Tente exportar um período menor ou usar CSV/OFX.'
    );
  }

  if (ext !== '.pdf' && file.size > MAX_TEXT_SIZE_BYTES) {
    throw new StatementImportError(
      'FILE_TOO_LARGE',
      'O arquivo de texto/extrato excede o limite de 500 KB.'
    );
  }

  if (file.size === 0) {
    throw new StatementImportError('EMPTY_CONTENT', 'O arquivo selecionado está vazio.');
  }

  return ext;
}

/**
 * Extrai texto de um PDF localmente no navegador usando pdfjs-dist.
 * Nunca envia o PDF binário para a rede.
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  let arrayBuffer: ArrayBuffer | null = null;

  try {
    arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    const pdf = await loadingTask.promise;

    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Agrupa itens por coordenada Y para preservar colunas da mesma linha de extrato
      const lineMap = new Map<number, { x: number; str: string }[]>();

      for (const item of textContent.items as any[]) {
        if (!item || typeof item.str !== 'string') continue;
        const text = item.str.trim();
        if (!text) continue;

        const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        const x = Math.round(Number(transform[4]) || 0);
        // Arredonda Y em passos de 3px para alinhar pequenos desvios tipográficos na mesma linha
        const y = Math.round((Number(transform[5]) || 0) / 3) * 3;

        if (!lineMap.has(y)) {
          lineMap.set(y, []);
        }
        lineMap.get(y)!.push({ x, str: text });
      }

      // Ordena de cima para baixo (Y decrescente no sistema de coordenadas PDF)
      const sortedYs = Array.from(lineMap.keys()).sort((a, b) => b - a);
      const pageLines = sortedYs.map((y) => {
        const chunks = lineMap.get(y)!.sort((a, b) => a.x - b.x);
        return chunks.map((c) => c.str).join(' ');
      });

      if (pageLines.length > 0) {
        pageTexts.push(pageLines.join('\n'));
      }
    }

    await pdf.cleanup();
    await loadingTask.destroy();

    const fullText = pageTexts.join('\n').trim();
    // Verifica se o PDF possui texto selecionável real (não é apenas imagem escaneada)
    const alphanumericCount = (fullText.match(/[a-zA-Z0-9]/g) || []).length;
    const hasDigits = /\d/.test(fullText);

    if (alphanumericCount < 15 || !hasDigits) {
      throw new StatementImportError(
        'SCANNED_PDF',
        'Não foi possível detectar texto selecionável neste PDF (ele parece ser uma imagem escaneada). Por favor, envie o arquivo em formato CSV ou OFX, ou cole o texto das transações aqui no chat.'
      );
    }

    return fullText;
  } catch (err) {
    if (err instanceof StatementImportError) {
      throw err;
    }
    throw new StatementImportError(
      'READ_ERROR',
      'Não foi possível ler este arquivo PDF localmente. Tente exportar novamente em CSV, OFX ou colar o texto.'
    );
  } finally {
    // Libera referência ao buffer binário imediatamente
    arrayBuffer = null;
  }
}

import {
  sanitizeStatementText,
  looksLikeStatementText,
} from '../utils/statementSanitizer';

export { sanitizeStatementText, looksLikeStatementText };

/**
 * Lê um arquivo validado, extrai texto localmente (PDF ou texto) e devolve APENAS o texto sanitizado.
 * Não mantém arquivo nem texto bruto em nenhum armazenamento persistente.
 */
export async function prepareFileForStatementImport(
  file: File
): Promise<{ sanitizedText: string; fileName: string; ext: StatementFileExtension }> {
  const ext = validateStatementFile(file);
  let rawText: string | null = null;

  try {
    if (ext === '.pdf') {
      rawText = await extractTextFromPdf(file);
    } else {
      rawText = await file.text();
    }

    if (!rawText || !rawText.trim()) {
      throw new StatementImportError('EMPTY_CONTENT', 'Não foi possível extrair conteúdo válido do arquivo.');
    }

    const sanitizedText = sanitizeStatementText(rawText);
    if (!sanitizedText || sanitizedText.length < 5) {
      throw new StatementImportError(
        'EMPTY_CONTENT',
        'Após a remoção de dados pessoais, não restaram transações identificáveis no documento.'
      );
    }

    if (sanitizedText.length > MAX_TEXT_SIZE_BYTES) {
      return {
        sanitizedText: sanitizedText.slice(0, MAX_TEXT_SIZE_BYTES),
        fileName: file.name,
        ext,
      };
    }

    return {
      sanitizedText,
      fileName: file.name,
      ext,
    };
  } finally {
    // Descarta texto bruto da memória imediatamente
    rawText = null;
  }
}
