import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Upload,
  FileText,
  CheckSquare,
  Square,
  Sparkles,
  AlertCircle,
  Landmark,
  Shield,
  Info,
} from 'lucide-react';
import { Category, FinancialAccount, Transaction } from '../types/finance';
import { parseCsvContent, parseOfxContent } from '../services/ofxParser';
import { formatCentsToBRL, reaisToCents } from '../utils/currency';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  accounts: FinancialAccount[];
  existingTransactions: Transaction[];
  onBatchImport: (transactions: any[]) => Promise<void>;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  categories,
  accounts,
  existingTransactions,
  onBatchImport,
}) => {
  const [parsedList, setParsedList] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [fileName, setFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      processFile(text, file.name);
    };
    reader.readAsText(file);
  };

  const processFile = (text: string, fName: string) => {
    let items: any[] = [];
    if (fName.endsWith('.csv') || text.includes(',') || text.includes(';')) {
      items = parseCsvContent(text);
    }
    if (items.length === 0) {
      items = parseOfxContent(text);
    }

    // Identifica possíveis duplicidades comparando data e valor em centavos
    const mapped = items.map((item) => {
      const cents = reaisToCents(item.amount);
      const isDuplicate = existingTransactions.some(
        (t) =>
          t.dueDate === item.date &&
          Math.abs(t.amountCents - cents) < 5 &&
          t.type === item.type
      );

      // Acha categoria mais próxima
      const matchedCat =
        categories.find(
          (c) =>
            c.name.toLowerCase() === item.suggestedCategory.toLowerCase() &&
            c.type === item.type
        ) ||
        categories.find((c) => c.type === item.type) ||
        categories[0];

      return {
        ...item,
        amountCents: cents,
        categoryId: matchedCat?.id || '',
        isDuplicate,
        selected: !isDuplicate, // Desmarca automaticamente duplicidades por segurança
      };
    });

    setParsedList(mapped);
  };

  const toggleSelect = (id: string) => {
    setParsedList((prev) =>
      prev.map((i) => (i.id === id ? { ...i, selected: !i.selected } : i))
    );
  };

  const handleFinish = async () => {
    const selected = parsedList.filter((i) => i.selected);
    if (selected.length === 0 || !selectedAccountId) return;

    setIsImporting(true);
    const toImport = selected.map((item) => ({
      description: item.description,
      amountCents: item.amountCents,
      type: item.type,
      categoryId: item.categoryId,
      accountId: selectedAccountId,
      dueDate: item.date,
      paymentDate: item.date,
      status: item.type === 'income' ? 'received' : 'paid',
      visibility: 'personal',
      notes: `Importado de extrato (${fileName || 'arquivo'})`,
    }));

    await onBatchImport(toImport);
    setIsImporting(false);
    onClose();
  };

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
        <div className="motion-panel bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
          {/* Header */}
          <div className="p-5 border-b border-slate-800 flex items-center justify-between shrink-0">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Upload className="w-5 h-5 text-cyan-400" />
                <span>Importar Extrato Bancário (OFX / CSV)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Nubank, Itaú, Inter, Bradesco, Santander, C6 e Banco do Brasil
              </p>
            </div>
            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Conteúdo */}
          <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
            {parsedList.length === 0 ? (
              <div className="space-y-4">
                {/* Dropzone */}
                <div className="border-2 border-dashed border-slate-700 hover:border-cyan-500 rounded-2xl p-8 text-center bg-slate-950/40 relative">
                  <input
                    type="file"
                    accept=".ofx,.csv,.txt"
                    onChange={handleFileUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  <FileText className="w-10 h-10 text-cyan-400 mx-auto mb-3" />
                  <h3 className="text-sm font-semibold text-white">
                    Selecione seu arquivo OFX ou CSV
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Exporte o extrato no internet banking ou app do seu banco e solte aqui
                  </p>
                </div>

                {/* Informação sobre Open Finance */}
                <div className="p-4 bg-slate-950/60 rounded-2xl border border-slate-800 space-y-2">
                  <div className="flex items-center gap-2 text-cyan-400 font-semibold">
                    <Landmark className="w-4 h-4" />
                    <span>Sobre Conexão Automática via Open Finance:</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">
                    Para conexão bancária direta e automática no Brasil, a regulação do Banco Central exige credenciamento de instituição homologada e certificados ICP-Brasil corporativos. O <strong>2Finance</strong> já possui sua arquitetura preparada para habilitar provedores regulados (Pluggy, Belvo ou Open Finance direto). Por segurança e privacidade, <strong>nunca solicitamos suas senhas bancárias</strong>. A importação de OFX/CSV garante total independência e sigilo.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-300 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                  <span>
                    <strong>{parsedList.length}</strong> transações lidas em <strong>{fileName}</strong>
                  </span>

                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Conta Destino:</span>
                    <select
                      value={selectedAccountId}
                      onChange={(e) => setSelectedAccountId(e.target.value)}
                      className="bg-slate-800 text-white rounded-lg px-2 py-1 text-xs border border-slate-700"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Tabela de itens */}
                <div className="divide-y divide-slate-800 max-h-80 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950/40">
                  {parsedList.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3 flex items-center justify-between gap-3 text-xs transition-colors ${
                        item.selected ? 'bg-slate-900/60' : 'opacity-40'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.id)}
                          className="text-cyan-400 shrink-0"
                        >
                          {item.selected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                        </button>

                        <div>
                          <div className="font-semibold text-slate-200 flex items-center gap-2">
                            <span>{item.description}</span>
                            {item.isDuplicate && (
                              <span className="text-[10px] font-bold text-amber-400 bg-amber-950/50 px-1.5 py-0.2 rounded border border-amber-800/40">
                                Possível duplicidade
                              </span>
                            )}
                          </div>

                          <div className="text-slate-400 text-[11px] mt-0.5 flex items-center gap-2">
                            <span className="font-mono">{item.date}</span>
                            <span>·</span>
                            <select
                              value={item.categoryId}
                              onChange={(e) => {
                                const newCat = e.target.value;
                                setParsedList((prev) =>
                                  prev.map((p) => (p.id === item.id ? { ...p, categoryId: newCat } : p))
                                );
                              }}
                              className="bg-slate-800 text-slate-200 rounded px-1.5 py-0.5 border border-slate-700 text-[11px]"
                            >
                              {categories
                                .filter((c) => c.type === item.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            item.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {item.type === 'income' ? '+ ' : '- '}
                          {formatCentsToBRL(item.amountCents)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-slate-800 flex items-center justify-between shrink-0 bg-slate-900">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
            >
              Cancelar
            </button>

            {parsedList.length > 0 && (
              <button
                onClick={handleFinish}
                disabled={isImporting || parsedList.filter((i) => i.selected).length === 0}
                className="px-5 py-2.5 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-all disabled:opacity-50"
              >
                Importar {parsedList.filter((i) => i.selected).length} Lançamentos
              </button>
            )}
          </div>
        </div>
      </div>
    </OverlayMotion>
  );
};
