import { OverlayMotion } from './OverlayMotion';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Lock, Mail, User, Eye, EyeOff, ArrowRight, ShieldCheck, Check } from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { GoogleSignIn } from './GoogleSignIn';

interface AuthModalProps {
  isOpen: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen }) => {
  const { login, register, googleLogin } = useAuth();
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [isForgotMode, setIsForgotMode] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [emailOrUser, setEmailOrUser] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepConnected, setKeepConnected] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Auto-sugere @usuario ao digitar o nome no cadastro
  const handleNameChange = (val: string) => {
    setName(val);
    if (!username || username === name.toLowerCase().replace(/[^a-z0-9]/g, '')) {
      const suggested = val.toLowerCase().replace(/[^a-z0-9]/g, '');
      setUsername(suggested);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsLoading(true);

    try {
      if (isForgotMode) {
        throw new Error('A recuperação de senha ainda não está disponível neste aplicativo.');
      }

      if (isRegisterMode) {
        if (!name.trim()) throw new Error('Por favor, informe seu nome.');
        if (!email.trim() || !email.includes('@')) throw new Error('Informe um e-mail válido.');
        if (password.length < 6) {
          throw new Error('A senha deve ter pelo menos 6 caracteres (recomendado 15+ caracteres para maior segurança).');
        }
        if (password !== confirmPassword) {
          throw new Error('A confirmação de senha não confere.');
        }

        const cleanUsername = username.trim().replace(/^@/, '');
        await register(name.trim(), email.trim(), password, cleanUsername);
      } else {
        if (!emailOrUser.trim()) throw new Error('Informe seu e-mail ou @usuario.');
        if (!password) throw new Error('Informe sua senha.');

        await login(emailOrUser.trim(), password, keepConnected);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Credenciais inválidas. Verifique seus dados.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <OverlayMotion open={isOpen}>
      <div className="fixed inset-0 z-50 flex overflow-y-auto p-4 bg-brand-ink/80 backdrop-blur-md">
        <div className="motion-panel relative m-auto bg-app-surface border border-app-border rounded-3xl w-full max-w-md shadow-2xl p-6 sm:p-8 space-y-6 overflow-hidden">
          {/* Detalhe sutil inspirado na fita da marca no topo do card */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-brand-ink via-brand-petrol to-brand-lime" />

          <div className="flex justify-center pt-2">
            <Logo size="lg" />
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/20 text-app-negative text-xs font-semibold text-center">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/20 text-app-positive text-xs font-semibold text-center">
              {successMsg}
            </div>
          )}

          {/* ==================== MODO RECUPERAÇÃO ==================== */}
          {isForgotMode ? (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-app-text dark:text-slate-200">
                  Seu E-mail Cadastrado:
                </label>
                <input
                  type="email"
                  required
                  placeholder="seuemail@exemplo.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white font-bold text-xs rounded-xl shadow-md shadow-brand-petrol/25 transition-all"
              >
                {isLoading ? 'Enviando...' : 'Recuperar Senha'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsForgotMode(false);
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                className="w-full text-center text-xs font-semibold text-app-muted hover:text-app-text dark:hover:text-white"
              >
                Voltar ao login
              </button>
            </form>
          ) : (
            /* ==================== MODO LOGIN OU CADASTRO ==================== */
            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              {isRegisterMode ? (
                <>
                  {/* Nome */}
                  <div className="space-y-1">
                    <label className="font-bold text-app-text dark:text-slate-200">
                      Nome Completo:
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Seu nome"
                      value={name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                    />
                  </div>

                  {/* Nome de Usuário Único (@usuario) */}
                  <div className="space-y-1">
                    <label className="font-bold text-app-text dark:text-slate-200">
                      Nome de Usuário (@usuario):
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-app-accent">
                        @
                      </span>
                      <input
                        type="text"
                        required
                        placeholder="usuario"
                        value={username}
                        onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                        className="w-full h-11 pl-8 pr-3.5 rounded-xl bg-app-canvas border border-app-border text-xs font-bold text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                      />
                    </div>
                    <span className="text-[10px] text-app-muted">
                      Seu identificador único no 2finance (sem espaços ou acentos)
                    </span>
                  </div>

                  {/* E-mail */}
                  <div className="space-y-1">
                    <label className="font-bold text-app-text dark:text-slate-200">
                      E-mail Pessoal:
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="seuemail@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                    />
                  </div>
                </>
              ) : (
                /* Campo Login (E-mail ou @usuario) */
                <div className="space-y-1">
                  <label className="font-bold text-app-text dark:text-slate-200">
                    E-mail ou @usuario:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="seuemail@exemplo.com ou @usuario"
                    value={emailOrUser}
                    onChange={(e) => setEmailOrUser(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  />
                </div>
              )}

              {/* Senha */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-app-text dark:text-slate-200">Senha:</label>
                  {!isRegisterMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsForgotMode(true);
                        setErrorMsg('');
                      }}
                      className="text-[11px] font-semibold text-app-accent hover:underline"
                    >
                      Esqueceu?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="•••••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-app-muted hover:text-app-text p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {isRegisterMode && (
                  <span className="text-[10px] text-app-muted">
                    Recomendado 15+ caracteres para alta segurança (aceita espaços e gerenciadores)
                  </span>
                )}
              </div>

              {/* Confirmação de Senha no Cadastro */}
              {isRegisterMode && (
                <div className="space-y-1">
                  <label className="font-bold text-app-text dark:text-slate-200">
                    Confirme sua Senha:
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Repita a senha"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-app-canvas border border-app-border text-xs text-app-text dark:text-white focus:outline-none focus:border-app-accent"
                  />
                </div>
              )}

              {/* Opção Manter Conectado */}
              {!isRegisterMode && (
                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepConnected}
                    onChange={(e) => setKeepConnected(e.target.checked)}
                    className="rounded text-app-accent focus:ring-app-accent"
                  />
                  <span className="text-xs text-app-muted select-none">
                    Manter conectado neste dispositivo
                  </span>
                </label>
              )}

              {/* Botão de Envio */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 flex items-center justify-center gap-2 rounded-xl bg-brand-petrol hover:bg-brand-petrol-hover active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-brand-petrol/25 disabled:opacity-50"
                >
                  <span>{isLoading ? 'Processando...' : isRegisterMode ? 'Criar Minha Conta' : 'Entrar no 2finance'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <GoogleSignIn onCredential={credential => googleLogin(credential, keepConnected)} />

              {/* Alternador de Modo */}
              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(!isRegisterMode);
                    setErrorMsg('');
                    setSuccessMsg('');
                  }}
                  className="text-xs font-semibold text-app-muted hover:text-app-accent transition-colors"
                >
                  {isRegisterMode
                    ? 'Já possui uma conta? Entrar agora'
                    : 'Ainda não tem conta? Crie grátis'}
                </button>
              </div>
            </form>
          )}

        </div>
      </div>
    </OverlayMotion>
  );
};
