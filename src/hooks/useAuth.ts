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

export type AuthStatus = 'checking' | 'logged-out' | 'local' | 'logged-in';

export interface AuthState {
  status: AuthStatus;
  user: AuthUserClient | null;
  token: string | null;
  backendAvailable: boolean;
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available = await probeAuthBackend();
      if (cancelled) return;
      setBackendAvailable(available);
      const stored = getStoredToken();
      if (!stored) {
        setStatus('logged-out');
        return;
      }
      try {
        const me = await authMe(stored);
        if (cancelled) return;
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
    signIn,
    enterLocalMode,
    signOut,
  };
}
