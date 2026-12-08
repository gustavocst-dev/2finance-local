import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  HeartHandshake,
  Copy,
  Check,
  UserPlus,
  Unlink,
  Shield,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface CoupleSpaceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CoupleSpaceModal: React.FC<CoupleSpaceModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { space, createSpace, regenerateInvite, joinSpace, unlinkSpace } = useAuth();
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isInviteExpired =
    !space?.inviteExpiresAt ||
    Number.isNaN(Date.parse(space.inviteExpiresAt)) ||
    Date.parse(space.inviteExpiresAt) <= Date.now();

  const handleCreateSpace = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      await createSpace('Nosso Espaço');
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao criar espaço.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegenerateInvite = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      await regenerateInvite();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao gerar novo convite.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoinSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;

    setIsLoading(true);
    setErrorMsg('');
    try {
      await joinSpace(inviteCodeInput.trim());
      setInviteCodeInput('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Código de convite inválido ou expirado.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleUnlink = async () => {
    if (
      window.confirm(
        'Tem certeza que deseja encerrar o vínculo com o casal? Seus registros e caixinhas individuais continuam preservados intactos em sua conta.'
      )
    ) {
      setIsLoading(true);
      await unlinkSpace();
      setIsLoading(false);
      onClose();
    }
  };

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
        <div className="motion-panel bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                <HeartHandshake className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Espaço do Casal</h2>
                <p className="text-[11px] text-slate-400">Finanças compartilhadas com privacidade</p>
              </div>
            </div>

            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Informação sobre Privacidade */}
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 text-xs text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 text-slate-200 font-semibold">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              <span>Privacidade por Padrão:</span>
            </div>
            <p className="leading-relaxed">
              Vincular seu parceiro(a) <strong>não libera acesso</strong> a todas as suas finanças. Cada pessoa só vê aquilo que você escolher marcar como "Nosso Espaço".
            </p>
          </div>

          {/* Estado 1: Espaço Ativo Vinculado com Sucesso */}
          {space && space.status === 'active' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 text-xs space-y-2">
                <div className="flex items-center gap-2 text-emerald-300 font-bold">
                  <Check className="w-4 h-4" />
                  <span>Espaço Vinculado com Sucesso!</span>
                </div>
                <p className="text-slate-300">
                  Você e <strong>{space.partnerName || 'seu(sua) parceiro(a)'}</strong> estão conectados.
                  Agora vocês podem alternar entre a visão <strong>"Meu Espaço"</strong> e <strong>"Nosso Espaço"</strong> no topo da tela.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500">Deseja desfazer a conexão?</span>
                <button
                  onClick={handleUnlink}
                  disabled={isLoading}
                  className="px-3.5 py-1.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Encerrar Vínculo</span>
                </button>
              </div>
            </div>
          ) : space && space.status === 'pending' ? (
            /* Estado 2: Espaço Criado aguardando o parceiro aceitar */
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-300">
                    Envie este código para o seu parceiro(a):
                  </label>
                  {space.inviteExpiresAt && !isInviteExpired ? (
                    <span className="text-[11px] text-slate-400">
                      Válido até {new Date(space.inviteExpiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                  ) : (
                    <span className="text-[11px] text-amber-400 font-semibold">
                      Convite expirado
                    </span>
                  )}
                </div>

                {space.inviteCode && !isInviteExpired ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 font-mono text-xs font-bold text-cyan-400 text-center tracking-wider break-all select-all">
                      {space.inviteCode}
                    </div>
                    <button
                      onClick={() => handleCopyCode(space.inviteCode || '')}
                      className="shrink-0 px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 flex items-center justify-between gap-3">
                    <span>Este convite expirou. Gere um novo código válido por 24 horas.</span>
                    <button
                      onClick={handleRegenerateInvite}
                      disabled={isLoading}
                      className="shrink-0 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Gerar novo código</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-400">
                    Seu parceiro(a) deve fazer login no 2Finance e colar este código (uso único, expira em 24h).
                  </p>
                  {space.inviteCode && !isInviteExpired && (
                    <button
                      type="button"
                      onClick={handleRegenerateInvite}
                      disabled={isLoading}
                      className="shrink-0 text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Renovar</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Estado 3: Não possui espaço criado nem vinculado */
            <div className="space-y-5">
              {/* Opção A: Criar Espaço */}
              <div className="p-4 bg-slate-950/60 rounded-2xl border border-slate-800 space-y-3">
                <h3 className="font-bold text-white text-xs uppercase tracking-wider">
                  1. Criar e Convidar seu Amor
                </h3>
                <p className="text-xs text-slate-400">
                  Gere um código de convite para seu parceiro(a) entrar no mesmo espaço compartilhado.
                </p>
                <button
                  onClick={handleCreateSpace}
                  disabled={isLoading}
                  className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl text-xs transition-colors"
                >
                  Gerar Código de Convite
                </button>
              </div>

              {/* Opção B: Inserir Código de Convite */}
              <div className="p-4 bg-slate-950/60 rounded-2xl border border-slate-800 space-y-3">
                <h3 className="font-bold text-white text-xs uppercase tracking-wider">
                  2. Já recebeu um código?
                </h3>
                <form onSubmit={handleJoinSpace} className="space-y-3">
                  <input
                    type="text"
                    placeholder="Cole o código de convite recebido"
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono font-bold text-white uppercase placeholder-slate-500 focus:outline-none focus:border-cyan-500 text-center tracking-wider"
                  />
                  <button
                    type="submit"
                    disabled={!inviteCodeInput.trim() || isLoading}
                    className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs transition-colors disabled:opacity-50"
                  >
                    Vincular ao Espaço do Parceiro(a)
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </OverlayMotion>
  );
};
