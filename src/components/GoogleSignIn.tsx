import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../services/api';

type Challenge = { enabled: false } | { enabled: true; clientId: string; nonce: string };
type CredentialHandler = (credential: string, password: string) => Promise<void>;
type GoogleId = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential?: string }) => void;
  }): void;
  renderButton(element: HTMLElement, options: {
    text: 'continue_with' | 'signin_with';
    theme: 'outline' | 'filled_black';
    logo_alignment: 'center';
    size: 'large';
    width: number;
    locale: 'pt-BR';
  }): void;
};

let scriptReady: Promise<GoogleId> | undefined;

function loadGoogleSignIn() {
  scriptReady ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.async = true;
    script.onload = () => {
      const id = (window as Window & { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error());
    };
    script.onerror = () => reject(new Error());
    document.head.append(script);
  }).catch(error => {
    scriptReady = undefined;
    throw error;
  });
  return scriptReady;
}

export function GoogleSignIn({ onCredential, link = false }: {
  onCredential: CredentialHandler;
  link?: boolean;
}) {
  const { theme } = useTheme();
  const target = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  const passwordRef = useRef('');
  const busy = useRef(false);
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<Challenge>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [working, setWorking] = useState(false);
  const canContinue = !link || password.length > 0;
  callback.current = onCredential;
  passwordRef.current = password;

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Challenge>('/api/auth/google/challenge', { signal: controller.signal })
      .then(setChallenge)
      .catch(() => {});
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    const host = target.current;
    if (!challenge?.enabled || !host || !canContinue) return;
    let mounted = true;
    let observer: ResizeObserver | undefined;
    loadGoogleSignIn().then(id => {
      if (!mounted) return;
      id.initialize({
        client_id: challenge.clientId,
        nonce: challenge.nonce,
        callback: async ({ credential }) => {
          if (!mounted || !credential || busy.current) return;
          busy.current = true;
          setWorking(true);
          setError('');
          try {
            await callback.current(credential, passwordRef.current);
            if (link) setPassword('');
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Não foi possível continuar com Google.');
            setAttempt(value => value + 1);
          } finally {
            busy.current = false;
            setWorking(false);
          }
        },
      });
      let renderedWidth = 0;
      const render = () => {
        const width = Math.min(400, Math.floor(host.clientWidth));
        if (!mounted || width === 0 || width === renderedWidth || busy.current) return;
        renderedWidth = width;
        host.replaceChildren();
        id.renderButton(host, {
          text: link ? 'continue_with' : 'signin_with',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          logo_alignment: 'center',
          size: 'large',
          width,
          locale: 'pt-BR',
        });
      };
      render();
      observer = new ResizeObserver(render);
      observer.observe(host);
    }).catch(() => {
      if (mounted) setError('Não foi possível carregar o botão do Google.');
    });
    return () => {
      mounted = false;
      observer?.disconnect();
      host.replaceChildren();
    };
  }, [challenge, canContinue, link, theme]);

  if (!challenge?.enabled) return null;
  return (
    <div className="space-y-3">
      {!link && (
        <div className="flex items-center gap-3 text-xs font-medium text-app-muted">
          <span className="h-px flex-1 bg-app-border" aria-hidden="true" />
          <span>ou</span>
          <span className="h-px flex-1 bg-app-border" aria-hidden="true" />
        </div>
      )}
      {link && (
        <label className="block space-y-1">
          <span className="block text-xs font-semibold text-app-text">Vincular conta Google</span>
          <span className="block text-xs text-app-muted">Confirme sua senha atual do 2finance.</span>
          <input
            className="w-full rounded-xl border border-app-border bg-app-surface p-2 text-app-text"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={event => setPassword(event.target.value)}
          />
        </label>
      )}
      {canContinue && <div ref={target} className="flex w-full justify-center" inert={working} />}
      {working && <p role="status" className="text-xs text-app-muted">Conectando ao Google…</p>}
      {error && <p role="alert" className="text-xs text-app-negative">{error}</p>}
    </div>
  );
}
