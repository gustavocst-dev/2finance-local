import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  RotateCcw,
  Edit2,
  CheckCircle,
  AlertTriangle,
  Loader2,
  PlusCircle,
  HelpCircle,
  Check,
  Paperclip,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Category, FinancialAccount, Transaction } from '../types/finance';
import { Logo } from './Logo';
import { formatCentsToBRL } from '../utils/currency';
import { formatDateToBR, formatMonthName } from '../utils/date';
import { StatementPreviewCard, StatementPreviewItem } from './StatementPreviewCard';
import {
  looksLikeStatementText,
  prepareFileForStatementImport,
  sanitizeStatementText,
  StatementImportError,
} from '../services/statementImportClient';

interface AssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentMonth: string;
  onTransactionCreated: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenManualTransaction?: (draft?: any) => void;
  accounts?: FinancialAccount[];
  categories?: Category[];
  existingTransactions?: Transaction[];
  initialImportMode?: boolean;
  onConsumeImportMode?: () => void;
  project?: { id: string; name: string };
}

interface MessageItem {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  createdTransaction?: any;
  preparedDraft?: any;
  statementItems?: StatementPreviewItem[];
  confirmedBatchSummary?: string;
  fileName?: string;
  isConfirmed?: boolean;
  isCancelled?: boolean;
  isUndone?: boolean;
  isCorrection?: boolean;
  status?: 'success' | 'clarification' | 'needs_confirmation' | 'error' | 'missing_key' | 'quota_exhausted' | 'rpm_limit' | 'daily_quota' | 'api_unavailable';
  preservedDraft?: any;
  requestId?: string;
}

/**
 * Renderizador de formatação limpa e segura (remove markdown confuso e estiliza títulos/valores)
 */
function renderSafeFormattedText(raw: string) {
  const lines = raw.split('\n');

  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;

        // Substitui **texto** por <strong>
        const parts = line.split(/(\*\*.*?\*\*)/g);
        return (
          <p key={idx} className="text-xs">
            {parts.map((part, pIdx) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong key={pIdx} className="font-bold text-app-text dark:text-white">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              return part;
            })}
          </p>
        );
      })}
    </div>
  );
}

function parseEvidentDataClient(rawText: string, currentMonth: string) {
  const clean = rawText.trim();
  const lower = clean.toLowerCase();

  const isIncome = /\b(recebi|receber|recebimento|entrou|caiu|salario|salário|rendimento|venda|ganhei|pix recebido|lucro)\b/i.test(lower);
  const type: 'income' | 'expense' = isIncome ? 'income' : 'expense';

  let amountCents: number | undefined;
  const matchBRL = lower.match(/r\$\s*(\d+(?:[.,]\d{1,2})?)/i);
  const matchWord = lower.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real|conto|pila|pratas)/i);
  const matchNumber = lower.match(/(?:^|\s)(\d+(?:[.,]\d{1,2})?)(?:\s|$)/);

  const matchedVal = matchBRL?.[1] || matchWord?.[1] || matchNumber?.[1];
  if (matchedVal) {
    const floatVal = parseFloat(matchedVal.replace(',', '.'));
    if (!isNaN(floatVal) && floatVal > 0) {
      amountCents = Math.round(floatVal * 100);
    }
  }

  // Data hoje no Brasil (America/Sao_Paulo)
  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  let dueDate = todayStr;
  if (lower.includes('ontem')) {
    const [y, m, d] = todayStr.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d - 1));
    dueDate = `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dateObj.getUTCDate()).padStart(2, '0')}`;
  } else if (lower.includes('amanha') || lower.includes('amanhã')) {
    const [y, m, d] = todayStr.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d + 1));
    dueDate = `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dateObj.getUTCDate()).padStart(2, '0')}`;
  }

  let description = isIncome ? 'Recebimento' : 'Despesa';
  let stripped = clean
    .replace(/r\$\s*\d+(?:[.,]\d{1,2})?/gi, '')
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:reais|real|conto|pila|pratas)?\b/gi, '')
    .replace(/\b(recebi|receber|paguei|pagar|gastei|gasto|comprei|compra|hoje|ontem|amanha|amanhã|no|na|de|do|da|com|em)\b/gi, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  if (stripped.length >= 2) {
    description = stripped.charAt(0).toUpperCase() + stripped.slice(1);
  }

  return {
    rawText: clean,
    amountCents,
    type,
    dueDate,
    description,
  };
}

export const AssistantDrawer: React.FC<AssistantDrawerProps> = ({
  isOpen,
  onClose,
  currentMonth,
  onTransactionCreated,
  onEditTransaction,
  onOpenManualTransaction,
  accounts = [],
  categories = [],
  existingTransactions = [],
  initialImportMode = false,
  onConsumeImportMode,
  project,
}) => {
  const { viewMode } = useAuth();
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeDraft, setActiveDraft] = useState<any>(null);

  // Abertura curta, sem listas de exemplos
  const [messages, setMessages] = useState<MessageItem[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: 'Olá! Como posso ajudar você a organizar suas finanças hoje?',
      status: 'success',
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  useEffect(() => {
    if (isOpen && initialImportMode) {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last?.id.startsWith('import_hint_')) return prev;
        return [
          ...prev,
          {
            id: `import_hint_${Date.now()}`,
            sender: 'assistant',
            text: 'Para importar seu extrato ou fatura, clique no ícone de **clipe** abaixo para anexar um arquivo **.pdf, .csv, .ofx ou .txt**, ou cole o texto das transações aqui no chat. Dados pessoais (CPF, agência, conta e chaves Pix) são removidos automaticamente no seu navegador antes da análise.',
            status: 'success',
          },
        ];
      });
      onConsumeImportMode?.();
    }
  }, [isOpen, initialImportMode, onConsumeImportMode]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input]);

  const parseStatementAndAppend = async (sanitizedText: string, fileName?: string) => {
    try {
      const res = await apiRequest<{
        success: boolean;
        status: MessageItem['status'];
        message: string;
        items: StatementPreviewItem[];
        fileName?: string;
      }>('/api/assistant/parse-statement', {
        method: 'POST',
        body: JSON.stringify({
          sanitizedText,
          fileName,
          selectedMonth: currentMonth,
          projectId: project?.id,
          viewMode,
        }),
      });

      const reconciledItems = (res.items || []).map((item) => {
        const clientDup = existingTransactions.some(
          (t) =>
            t.dueDate === item.date &&
            t.type === item.type &&
            Math.abs(t.amountCents - item.amountCents) < 5
        );
        const isDuplicate = item.isDuplicate || clientDup;
        return {
          ...item,
          isDuplicate,
          selected: isDuplicate ? false : item.selected,
        };
      });

      const assistantMsg: MessageItem = {
        id: `ast_stmt_${Date.now()}`,
        sender: 'assistant',
        text: res.message,
        statementItems: res.success && reconciledItems.length > 0 ? reconciledItems : undefined,
        fileName: res.fileName || fileName,
        status: res.status || (res.success ? 'success' : 'error'),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const isSessionError =
        errMsg.includes('401') ||
        errMsg.toLowerCase().includes('sessão') ||
        errMsg.toLowerCase().includes('token');

      setMessages((prev) => [
        ...prev,
        {
          id: `err_stmt_${Date.now()}`,
          sender: 'assistant',
          text: isSessionError
            ? 'Sua sessão expirou ou não foi reconhecida pelo servidor. Por favor, saia e entre novamente no aplicativo para continuar.'
            : errMsg || 'Não foi possível analisar o extrato enviado no momento.',
          status: 'error',
        },
      ]);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isLoading) return;

    const userMsg: MessageItem = {
      id: `usr_file_${Date.now()}`,
      sender: 'user',
      text: `Extrato anexado: ${file.name}`,
    };

    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);

    try {
      const prepared = await prepareFileForStatementImport(file);
      await parseStatementAndAppend(prepared.sanitizedText, prepared.fileName);
    } catch (err: any) {
      const msg =
        err instanceof StatementImportError
          ? err.message
          : 'Não foi possível ler este arquivo localmente. Tente outro formato (.pdf, .csv, .ofx ou .txt).';

      setMessages((prev) => [
        ...prev,
        {
          id: `err_file_${Date.now()}`,
          sender: 'assistant',
          text: msg,
          status: 'error',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmBatch = async (
    msgId: string,
    selectedItems: StatementPreviewItem[],
    accountId: string,
    defaultStatus: 'realized' | 'pending'
  ) => {
    if (selectedItems.length === 0 || isLoading) return;

    setIsLoading(true);
    const batchRequestId = `req_batch_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    try {
      const res = await apiRequest<{
        success: boolean;
        status: string;
        count: number;
        message: string;
      }>('/api/assistant/confirm-batch', {
        method: 'POST',
        body: JSON.stringify({
          items: selectedItems,
          accountId,
          defaultStatus,
          viewMode,
          requestId: batchRequestId,
        }),
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                isConfirmed: true,
                confirmedBatchSummary: `${res.count} transação(ões) importada(s) e registrada(s).`,
              }
            : m
        )
      );

      setMessages((prev) => [
        ...prev,
        {
          id: `ast_batch_ok_${Date.now()}`,
          sender: 'assistant',
          text: res.message,
          status: 'success',
          requestId: batchRequestId,
        },
      ]);

      onTransactionCreated();
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_batch_${Date.now()}`,
          sender: 'assistant',
          text:
            err?.message ||
            'Não foi possível salvar o lote de transações. Suas seleções na prévia foram mantidas.',
          status: 'error',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelBatch = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, isCancelled: true } : m))
    );
  };

  const handleSend = async (customText?: string, existingRequestId?: string, customDraft?: any) => {
    const text = (customText ?? input).trim();
    if (!text || isLoading) return;

    // Auto-detecção de extrato/fatura colado no chat: sanitiza 100% no navegador antes de enviar
    if (!customText && !customDraft && looksLikeStatementText(text)) {
      const sanitizedText = sanitizeStatementText(text);
      const lineCount = sanitizedText.split('\n').filter((l) => l.trim()).length;

      setInput('');
      setMessages((prev) => [
        ...prev,
        {
          id: `usr_paste_${Date.now()}`,
          sender: 'user',
          text: `Extrato colado para análise (${lineCount} linhas · dados pessoais protegidos localmente)`,
        },
      ]);

      if (!sanitizedText || sanitizedText.length < 5) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_paste_${Date.now()}`,
            sender: 'assistant',
            text: 'Após a proteção de dados pessoais, não restaram linhas de transação identificáveis no texto colado.',
            status: 'error',
          },
        ]);
        return;
      }

      setIsLoading(true);
      try {
        await parseStatementAndAppend(sanitizedText);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    const clientRequestId = existingRequestId || `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    const userMsg: MessageItem = {
      id: `usr_${Date.now()}`,
      sender: 'user',
      text,
      requestId: clientRequestId,
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');
    setIsLoading(true);

    // Constrói histórico recente relevante
    const recentHistory = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-4)
      .map((m) => ({
        sender: m.sender,
        text: m.text,
      }));

    try {
      const res = await apiRequest<{
        message: string;
        actionTaken?: 'registered_transaction' | 'corrected_transaction' | 'prepared_transaction' | 'none' | 'undone';
        createdTransaction?: any;
        preparedDraft?: any;
        status: 'success' | 'clarification' | 'needs_confirmation' | 'error' | 'missing_key' | 'quota_exhausted' | 'rpm_limit' | 'daily_quota' | 'api_unavailable';
        preservedDraft?: any;
      }>('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          selectedMonth: currentMonth,
          projectId: project?.id,
          viewMode,
          recentHistory,
          draftContext: customDraft ?? activeDraft,
          requestId: clientRequestId,
        }),
      });

      if (res.preparedDraft) {
        setActiveDraft(res.preparedDraft);
      } else if (res.preservedDraft) {
        setActiveDraft(res.preservedDraft);
      } else if (res.actionTaken === 'registered_transaction') {
        setActiveDraft(null);
      }

      const assistantMsg: MessageItem = {
        id: `ast_${Date.now()}`,
        sender: 'assistant',
        text: res.message,
        createdTransaction: res.createdTransaction,
        preparedDraft: res.preparedDraft,
        status: res.status,
        preservedDraft: res.preservedDraft,
        requestId: clientRequestId,
      };

      setMessages((prev) => [...prev, assistantMsg]);

      if (res.actionTaken === 'registered_transaction' || res.actionTaken === 'corrected_transaction') {
        onTransactionCreated();
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const isSessionError = errMsg.includes('401') || errMsg.toLowerCase().includes('sessão') || errMsg.toLowerCase().includes('token');

      let clientText = 'Ocorreu uma falha de conexão com o servidor. Seu texto foi preservado para envio posterior.';
      if (isSessionError) {
        clientText = 'Sua sessão expirou ou não foi reconhecida pelo servidor. Por favor, saia e entre novamente no aplicativo para continuar.';
      } else if (errMsg && !errMsg.includes('Erro na requisição (')) {
        clientText = errMsg;
      }

      // Extrai dados evidentes também no cliente para que o botão "Cadastrar Manualmente" funcione imediatamente
      const clientDraft = customDraft ?? parseEvidentDataClient(text, currentMonth);

      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          sender: 'assistant',
          text: clientText,
          status: 'error',
          preservedDraft: clientDraft,
          requestId: clientRequestId,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmDraft = async (msgId: string, draft: any) => {
    setIsLoading(true);
    const confirmRequestId = `req_confirm_${msgId}`;
    try {
      const res = await apiRequest<{
        message: string;
        actionTaken?: string;
        createdTransaction?: any;
        status: string;
      }>('/api/assistant/confirm-draft', {
        method: 'POST',
        body: JSON.stringify({
          draft,
          requestId: confirmRequestId,
        }),
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, isConfirmed: true } : m
        )
      );

      const successMsg: MessageItem = {
        id: `ast_succ_${Date.now()}`,
        sender: 'assistant',
        text: res.message,
        createdTransaction: res.createdTransaction,
        isCorrection: res.actionTaken === 'corrected_transaction',
        status: 'success',
        requestId: confirmRequestId,
      };

      setMessages((prev) => [...prev, successMsg]);
      setActiveDraft(null);
      onTransactionCreated();
    } catch (err) {
      setMessages(prev => [...prev, {
        id: `err_confirm_${Date.now()}`,
        sender: 'assistant',
        text: err instanceof Error ? err.message : 'Não foi possível confirmar a operação.',
        status: 'error',
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelDraft = async (msgId: string, correctionId?: string) => {
    try {
      await apiRequest('/api/assistant/cancel-draft', {
        method: 'POST',
        body: JSON.stringify({ viewMode, correctionId }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, isCancelled: true } : m
        )
      );
      setActiveDraft(null);
      return true;
    } catch (err: any) {
      console.error('Erro ao cancelar rascunho:', err);
      return false;
    }
  };

  const handleUndo = async (msgId: string, txId: string) => {
    try {
      await apiRequest(`/api/transactions/${txId}`, { method: 'DELETE' });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, isUndone: true } : m
        )
      );
      onTransactionCreated();
    } catch (e) {
      console.error('Erro ao desfazer lançamento:', e);
    }
  };

  const hasActiveStatementPreview = messages.some(
    (m) => m.statementItems && m.statementItems.length > 0 && !m.isConfirmed && !m.isCancelled
  );

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
        <div className="fixed inset-0" onClick={onClose} />

        <div
          className={`relative w-full ${
            hasActiveStatementPreview ? 'max-w-2xl' : 'max-w-md'
          } motion-drawer bg-app-surface h-full flex flex-col shadow-2xl z-10`}
        >
          {/* Cabeçalho */}
          <div className="p-4 border-b border-app-border flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Logo variant="symbol" />
              <div>
                <h2 className="font-extrabold text-sm text-app-text dark:text-white flex items-center gap-1.5">
                  <span>Assistente 2finance</span>
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-app-muted">
                  <span className="rounded-full bg-app-highlight px-2 py-0.5 font-bold text-app-accent">
                    Espaço ativo: {viewMode === 'shared' ? 'Nosso' : 'Meu'}
                  </span>
                  {project ? <span className="break-all">{project.name}</span> : formatMonthName(currentMonth)}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-app-muted hover:text-app-text hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Feed de conversa */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 1 && messages[0].id === 'welcome' && (
              <div className="flex flex-wrap gap-2">
                {(project ? ['Quanto falta pagar?', 'Quais parcelas vencem este mês?', 'Quanto precisamos guardar por mês?'] :
                  ['Gastei 45 no mercado hoje', 'Quanto gastei com alimentação?', 'Qual é meu saldo do mês?']).map(suggestion => (
                  <button key={suggestion} type="button" disabled={isLoading}
                    onClick={() => void handleSend(suggestion)}
                    className="rounded-xl border border-app-border bg-app-canvas px-3 py-2 text-left text-xs font-semibold text-app-accent hover:bg-app-highlight disabled:opacity-50">
                    {suggestion}
                  </button>
                ))}
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isLoading}
                  className="rounded-xl border border-app-border bg-app-canvas px-3 py-2 text-left text-xs font-semibold text-app-accent hover:bg-app-highlight disabled:opacity-50">
                  Importar extrato
                </button>
              </div>
            )}
            {messages.map((m) => {
              const isUser = m.sender === 'user';
              const tx = m.createdTransaction;
              const isError =
                m.status === 'quota_exhausted' ||
                m.status === 'rpm_limit' ||
                m.status === 'daily_quota' ||
                m.status === 'api_unavailable' ||
                m.status === 'missing_key' ||
                m.status === 'error';

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 shadow-sm ${
                      isUser
                        ? 'bg-brand-petrol text-white rounded-br-none'
                        : isError
                        ? 'bg-rose-50/80 dark:bg-rose-950/20 text-app-text dark:text-slate-100 rounded-bl-none border border-rose-200 dark:border-rose-900/40'
                        : 'bg-app-canvas dark:bg-[#1A2538] text-app-text dark:text-slate-100 rounded-bl-none border border-app-border'
                    }`}
                  >
                    {isUser ? (
                      <div className="text-xs font-medium">{m.text}</div>
                    ) : (
                      renderSafeFormattedText(m.text)
                    )}
                  </div>

                  {/* Card de Falha da API com Opção de Cadastro Manual e Recuperação */}
                  {isError && m.preservedDraft && (
                    <div className="motion-card mt-2.5 w-[88%] p-3 rounded-2xl bg-app-surface border border-app-border shadow-sm space-y-2">
                      <div className="flex items-center justify-between gap-2 border-b border-app-border pb-2">
                        <div className="text-[11px] font-bold text-app-text dark:text-white flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-amber-400" />
                          <span>Rascunho preservado</span>
                        </div>
                        {m.preservedDraft.amountCents ? (
                          <span className="text-[11px] font-bold num-tabular text-app-accent">
                            {formatCentsToBRL(m.preservedDraft.amountCents)} ({m.preservedDraft.type === 'income' ? 'Receita' : 'Despesa'})
                          </span>
                        ) : null}
                      </div>

                      {m.preservedDraft.rawText && (
                        <p className="text-[11px] text-app-muted italic line-clamp-2">
                          "{m.preservedDraft.rawText}"
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {onOpenManualTransaction && (
                          <button
                            onClick={() => {
                              onClose();
                              onOpenManualTransaction(m.preservedDraft);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-brand-petrol hover:bg-brand-petrol-hover text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>Cadastrar Manualmente</span>
                          </button>
                        )}

                        {m.preservedDraft.rawText && (
                          <button
                            onClick={() => setInput(m.preservedDraft.rawText)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-app-text dark:text-slate-200 text-[11px] font-bold transition-colors"
                            title="Colocar o texto original na barra de digitação"
                          >
                            Recuperar texto
                          </button>
                        )}

                        {(m.status === 'quota_exhausted' || m.status === 'rpm_limit' || m.status === 'daily_quota' || m.status === 'api_unavailable' || m.status === 'error') && m.preservedDraft.rawText && (
                          <button
                            onClick={() => handleSend(m.preservedDraft.rawText, m.requestId, m.preservedDraft)}
                            disabled={isLoading}
                            className="px-2.5 py-1.5 rounded-lg border border-app-accent/30 hover:bg-app-accent/10 text-app-accent text-[11px] font-bold transition-colors disabled:opacity-50"
                            title="Tentar enviar novamente com IA"
                          >
                            Tentar novamente
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Card Compacto de Confirmação Prévia antes de Gravar */}
                  {m.preparedDraft && (m.status === 'needs_confirmation' || m.preparedDraft.amountCents > 0) && !m.isConfirmed && !m.isCancelled && !tx && (
                    <div className="motion-card mt-2.5 w-[92%] bg-app-surface border-2 border-app-accent/40 rounded-2xl p-3.5 shadow-md space-y-2.5">
                      <div className="flex items-center justify-between border-b border-app-border pb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-brand-petrol animate-pulse" />
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-app-accent">
                            {m.preparedDraft.correctionId ? 'Confirmar Correção' : m.preparedDraft.type === 'income' ? 'Confirmar Receita' : 'Confirmar Despesa'} · {m.preparedDraft.status === 'pending' ? 'Pendente' : 'Realizado'}
                          </span>
                        </div>
                        <span className="text-xs font-extrabold num-tabular text-app-text dark:text-white">
                          {formatCentsToBRL(m.preparedDraft.amountCents)}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="font-bold text-app-text dark:text-white truncate">
                          {m.preparedDraft.description}
                        </div>
                        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-app-muted">
                          <div><span className="font-semibold text-app-text dark:text-slate-300">Categoria:</span> {m.preparedDraft.categoryName || 'Geral'}</div>
                          <div><span className="font-semibold text-app-text dark:text-slate-300">Data:</span> {formatDateToBR(m.preparedDraft.dueDate)}</div>
                          <div><span className="font-semibold text-app-text dark:text-slate-300">Conta:</span> {m.preparedDraft.accountName || 'Conta Corrente Principal'}</div>
                          <div><span className="font-semibold text-app-text dark:text-slate-300">Espaço:</span> {m.preparedDraft.visibility === 'shared' ? 'Nosso espaço' : 'Meu espaço'}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-app-border">
                        <button
                          onClick={() => handleConfirmDraft(m.id, m.preparedDraft)}
                          disabled={isLoading}
                          className="flex-1 h-8 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirmar</span>
                        </button>

                        {!m.preparedDraft.correctionId && <button
                          onClick={async () => {
                            if (!onOpenManualTransaction || isLoading) return;
                            setIsLoading(true);
                            try {
                              if (await handleCancelDraft(m.id)) {
                                onClose();
                                onOpenManualTransaction(m.preparedDraft);
                              } else {
                                setMessages(previous => [...previous, {
                                  id: `edit_error_${Date.now()}`, sender: 'assistant', status: 'error',
                                  text: 'Não consegui abrir a edição. Tente novamente.',
                                }]);
                              }
                            } finally {
                              setIsLoading(false);
                            }
                          }}
                          className="px-2.5 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-app-text dark:text-slate-200 text-[11px] font-bold hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1 transition-colors"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Editar</span>
                        </button>}

                        <button
                          onClick={() => handleCancelDraft(m.id, m.preparedDraft.correctionId)}
                          className="px-2.5 h-8 rounded-xl border border-rose-200 dark:border-rose-900/50 hover:bg-rose-50 dark:hover:bg-rose-950/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center gap-1 transition-colors"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancelar</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {m.isConfirmed && (
                    <div className="mt-1 text-[11px] text-app-positive dark:text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle className="w-3 h-3" />
                      <span>{m.preparedDraft?.correctionId ? 'Correção confirmada!' : 'Lançamento confirmado e registrado!'}</span>
                    </div>
                  )}

                  {m.isCancelled && (
                    <div className="mt-1 text-[11px] text-app-muted italic">
                      (Rascunho cancelado)
                    </div>
                  )}

                  {/* Card Compacto de Confirmação de Cadastro Real */}
                  {tx && !m.isUndone && (
                    <div className="motion-card mt-2.5 w-[90%] bg-app-surface border border-app-accent/30 rounded-2xl p-3.5 shadow-sm space-y-2.5">
                      <div className="flex items-center justify-between border-b border-app-border pb-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-app-accent">
                          {tx.type === 'income' ? 'Receita' : 'Despesa'} · {tx.status === 'paid' || tx.status === 'received' ? 'Realizado' : 'Pendente'}
                        </span>
                        <span className="text-xs font-extrabold num-tabular text-app-text dark:text-white">
                          {formatCentsToBRL(tx.amountCents)}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="font-bold text-app-text dark:text-white truncate">
                          {tx.description}
                        </div>
                        <div className="text-[11px] text-app-muted flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>Cat: {tx.categoryName || 'Geral'}</span>
                          <span>·</span>
                          <span>Data: {formatDateToBR(tx.dueDate)}</span>
                          <span>·</span>
                          <span>Conta: {tx.accountName || 'Conta Principal'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1 border-t border-app-border">
                        <button
                          onClick={() => onEditTransaction(tx)}
                          className="flex-1 h-8 flex items-center justify-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-app-text dark:text-slate-200 hover:bg-slate-200 transition-colors"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Editar</span>
                        </button>

                        {!m.isCorrection && <button
                          onClick={() => handleUndo(m.id, tx.id)}
                          className="flex-1 h-8 flex items-center justify-center gap-1.5 rounded-lg border border-[#EF4444]/30 hover:bg-[#EF4444]/10 text-[11px] font-bold text-app-negative transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Desfazer</span>
                        </button>}
                      </div>
                    </div>
                  )}

                  {tx && m.isUndone && (
                    <div className="mt-1 text-[11px] text-app-muted italic">
                      (Lançamento desfeito com sucesso)
                    </div>
                  )}

                  {/* Prévia Interativa de Extrato / Fatura */}
                  {m.statementItems && m.statementItems.length > 0 && (
                    <StatementPreviewCard
                      items={m.statementItems}
                      accounts={accounts}
                      categories={categories}
                      isConfirmed={m.isConfirmed}
                      isCancelled={m.isCancelled}
                      isLoading={isLoading}
                      confirmedSummary={m.confirmedBatchSummary}
                      onConfirmBatch={(selectedItems, accountId, defaultStatus) =>
                        handleConfirmBatch(m.id, selectedItems, accountId, defaultStatus)
                      }
                      onCancelBatch={() => handleCancelBatch(m.id)}
                    />
                  )}
                </div>
              );
            })}

            {isLoading && (
              <div className="flex items-center gap-2 text-xs text-app-muted p-2">
                <Loader2 className="w-4 h-4 animate-spin text-app-accent" />
                <span>Processando suas finanças...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <div className="p-3.5 border-t border-app-border bg-app-surface safe-bottom">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.csv,.ofx,.txt"
              onChange={handleFileChange}
              className="hidden"
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2"
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading}
                className="w-11 h-11 rounded-xl bg-app-canvas border border-app-border text-app-muted hover:text-app-accent hover:border-app-accent flex items-center justify-center disabled:opacity-50 transition-colors shrink-0"
                title="Anexar extrato ou fatura (.pdf, .csv, .ofx, .txt)"
                aria-label="Anexar extrato ou fatura"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Digite um gasto, dúvida ou cole seu extrato..."
                disabled={isLoading}
                className="flex-1 min-h-[44px] max-h-28 px-3.5 py-3 rounded-xl bg-app-canvas border border-app-border text-xs font-medium text-app-text dark:text-white placeholder:text-app-muted focus:outline-none focus:border-app-accent resize-none leading-relaxed"
              />

              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                className="w-11 h-11 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white flex items-center justify-center disabled:opacity-50 transition-all shrink-0"
                title="Enviar mensagem"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <p className="mt-2 text-[11px] text-app-muted">Para sua privacidade, evite enviar senhas ou dados bancários completos.</p>
          </div>
        </div>
      </div>
    </OverlayMotion>
  );
};
