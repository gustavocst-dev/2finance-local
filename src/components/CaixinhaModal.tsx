import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, PiggyBank } from 'lucide-react';
import { Caixinha, VisibilityType } from '../types/finance';
import { CurrencyInput } from './CurrencyInput';
import { useAuth } from '../context/AuthContext';

interface CaixinhaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: any, id?: string) => Promise<void>;
  editingCaixinha: Caixinha | null;
}

export const CaixinhaModal: React.FC<CaixinhaModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingCaixinha,
}) => {
  const { space, viewMode } = useAuth();
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('Nubank Caixinhas');
  const [currentBalanceCents, setCurrentBalanceCents] = useState(0);
  const [targetAmountCents, setTargetAmountCents] = useState<number | undefined>(undefined);
  const [cdiPercentage, setCdiPercentage] = useState(100);
  const [visibility, setVisibility] = useState<VisibilityType>(viewMode === 'shared' ? 'shared' : 'personal');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (editingCaixinha) {
      setName(editingCaixinha.name);
      setInstitution(editingCaixinha.institution);
      setCurrentBalanceCents(editingCaixinha.currentBalanceCents);
      setTargetAmountCents(editingCaixinha.targetAmountCents);
      setCdiPercentage(editingCaixinha.cdiPercentage);
      setVisibility(editingCaixinha.visibility);
      setNotes(editingCaixinha.notes || '');
    } else {
      setName('');
      setInstitution('Nubank Caixinhas');
      setCurrentBalanceCents(0);
      setTargetAmountCents(undefined);
      setCdiPercentage(100);
      setVisibility(viewMode === 'shared' ? 'shared' : 'personal');
      setNotes('');
    }
  }, [editingCaixinha, isOpen, viewMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    await onSave(
      {
        name: name.trim(),
        institution: institution.trim() || 'Banco',
        currentBalanceCents,
        targetAmountCents: targetAmountCents && targetAmountCents > 0 ? targetAmountCents : undefined,
        yieldRule: 'cdi',
        cdiPercentage: Number(cdiPercentage) || 100,
        visibility,
        notes: notes.trim() || undefined,
      },
      editingCaixinha?.id
    );

    onClose();
  };

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
        <div className="motion-panel bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <PiggyBank className="w-5 h-5 text-emerald-400" />
              <span>{editingCaixinha ? 'Editar Caixinha' : 'Nova Caixinha / Reserva'}</span>
            </h2>
            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-medium text-slate-300">Nome do Objetivo:</label>
              <input
                type="text"
                required
                placeholder="Ex: Reserva de Emergência, Viagem Casal, IPVA..."
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-medium text-slate-300">Instituição Financeira:</label>
                <input
                  type="text"
                  placeholder="Ex: Nubank, Inter, PicPay..."
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-slate-300">Percentual do CDI:</label>
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5">
                  <input
                    type="number"
                    min="50"
                    max="200"
                    value={cdiPercentage}
                    onChange={(e) => setCdiPercentage(parseInt(e.target.value) || 100)}
                    className="w-full bg-transparent text-xs font-mono font-bold text-cyan-400 focus:outline-none"
                  />
                  <span className="text-slate-500">% CDI</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-medium text-slate-300">Saldo Atual (R$):</label>
                <CurrencyInput
                  valueCents={currentBalanceCents}
                  onChangeCents={setCurrentBalanceCents}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-slate-300">Meta Desejada (opcional):</label>
                <CurrencyInput
                  valueCents={targetAmountCents || 0}
                  onChangeCents={(c) => setTargetAmountCents(c > 0 ? c : undefined)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            {space?.status === 'active' && (
              <div className="space-y-1.5">
                <label className="font-medium text-slate-300">Visibilidade:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibility('personal')}
                    className={`py-1.5 rounded-lg border text-center font-medium transition-colors ${
                      visibility === 'personal'
                        ? 'bg-emerald-600/30 border-emerald-500 text-emerald-300'
                        : 'border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Pessoal
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('shared')}
                    className={`py-1.5 rounded-lg border text-center font-medium transition-colors ${
                      visibility === 'shared'
                        ? 'bg-cyan-600/30 border-cyan-500 text-cyan-300 font-bold'
                        : 'border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Nosso Espaço (Casal)
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="font-medium text-slate-300">Regras e Observações (opcional):</label>
              <input
                type="text"
                placeholder="Ex: Liquidez diária, resgate imediato..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl"
              >
                {editingCaixinha ? 'Salvar Caixinha' : 'Criar Caixinha'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </OverlayMotion>
  );
};
