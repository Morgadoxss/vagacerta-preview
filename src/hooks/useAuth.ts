import { useCallback, useEffect, useState } from 'react';
import {
  authLogout,
  authMe,
  clearStoredToken,
  getStoredToken,
  probeAuthBackend,
  storeToken,
  type AuthUserClient,
} from '../services/auth';
import { supabaseSignOut } from '../services/supabase';

export type AuthStatus = 'checking' | 'logged-out' | 'local' | 'logged-in';

export interface AuthState {
  status: AuthStatus;
  user: AuthUserClient | null;
  token: string | null;
  backendAvailable: boolean;
  /** Erro do retorno do login com Google (quando o Google recusa/cancela). */
  googleError: string | null;
  /** Entra com conta (após o código correto). */
  signIn: (user: AuthUserClient, token: string) => void;
  /** Entra sem conta, só neste navegador (fallback explícito). */
  enterLocalMode: () => void;
  /** Sai da conta (ou do modo local) e volta para a tela de login. */
  signOut: () => void;
}

export function useAuth(): AuthState {
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [user, setUser] = useState<AuthUserClient | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [backendAvailable, setBackendAvailable] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available = await probeAuthBackend();
      if (cancelled) return;
      setBackendAvailable(available);
      // Retorno do login com Google: o servidor devolve o token só no
      // fragmento da URL (#google=...), que não vai ao servidor. Lê aqui,
      // valida e limpa a URL na hora.
      const hash = window.location.hash;
      const googleToken = hash.match(/#google=([^&]+)/)?.[1];
      const googleErr = hash.match(/#google_error=([^&]+)/)?.[1];
      if (googleErr) {
        setGoogleError(decodeURIComponent(googleErr));
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      const stored = googleToken ? decodeURIComponent(googleToken) : getStoredToken();
      if (googleToken) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      if (!stored) {
        setStatus('logged-out');
        return;
      }
      try {
        const me = await authMe(stored);
        if (cancelled) return;
        if (googleToken) storeToken(stored);
        setUser(me.user);
        setToken(stored);
        setStatus('logged-in');
      } catch {
        if (cancelled) return;
        clearStoredToken();
        setStatus('logged-out');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback((nextUser: AuthUserClient, nextToken: string) => {
    storeToken(nextToken);
    setUser(nextUser);
    setToken(nextToken);
    setStatus('logged-in');
  }, []);

  const enterLocalMode = useCallback(() => {
    clearStoredToken();
    setUser(null);
    setToken(null);
    setStatus('local');
  }, []);

  const signOut = useCallback(() => {
    if (token) {
      void authLogout(token);
    }
    // Descarta qualquer sessão local do Supabase Auth (o app usa a
    // própria sessão; a do Supabase só existe durante a verificação
    // do código e já é descartada lá, mas sair aqui garante).
    void supabaseSignOut();
    clearStoredToken();
    setUser(null);
    setToken(null);
    setStatus('logged-out');
  }, [token]);

  return {
    status,
    user,
    token,
    backendAvailable,
    googleError,
    signIn,
    enterLocalMode,
    signOut,
  };
}
