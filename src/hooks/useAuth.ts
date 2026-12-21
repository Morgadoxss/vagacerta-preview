import { useCallback, useEffect, useRef, useState } from 'react';
import {
  authLogout,
  authMe,
  clearStoredToken,
  getStoredToken,
  probeAuthBackend,
  storeToken,
  type AuthMode,
  type AuthUserClient,
} from '../services/auth';
import {
  cloudGetSession,
  cloudOnAuthStateChange,
  cloudSignOut,
  supabaseSignOut,
} from '../services/supabase';

export type AuthStatus = 'checking' | 'logged-out' | 'local' | 'logged-in';

export interface AuthState {
  status: AuthStatus;
  user: AuthUserClient | null;
  token: string | null;
  backendAvailable: boolean;
  /** 'backend' quando o Express local/servidor responde; 'supabase' no GitHub Pages estático. */
  authMode: AuthMode;
  /** true quando o usuário abriu um link de redefinição de senha do Supabase Auth. */
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  /** Erro do retorno do login com Google (quando o Google recusa/cancela). */
  googleError: string | null;
  /** Entra com conta (após código no Express ou senha no Supabase). */
  signIn: (user: AuthUserClient, token: string, mode?: AuthMode) => void;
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
  const [authMode, setAuthMode] = useState<AuthMode>('supabase');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const authModeRef = useRef<AuthMode>('supabase');

  useEffect(() => {
    authModeRef.current = authMode;
  }, [authMode]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribeSupabase: (() => void) | null = null;

    (async () => {
      const available = await probeAuthBackend();
      if (cancelled) return;
      setBackendAvailable(available);

      if (available) {
        setAuthMode('backend');
        authModeRef.current = 'backend';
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
        return;
      }

      // Modo estático / nuvem direta via Supabase Auth
      setAuthMode('supabase');
      authModeRef.current = 'supabase';

      unsubscribeSupabase = cloudOnAuthStateChange((event, session) => {
        if (cancelled) return;
        if (event === 'PASSWORD_RECOVERY' && session) {
          setPasswordRecovery(true);
          setUser(session.user);
          setToken(session.token);
          setStatus('logged-in');
          return;
        }
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
          setUser(session.user);
          setToken(session.token);
          setStatus('logged-in');
          return;
        }
        if (event === 'SIGNED_OUT') {
          setPasswordRecovery(false);
          setUser(null);
          setToken(null);
          setStatus((prev) => (prev === 'local' ? 'local' : 'logged-out'));
        }
      });

      try {
        const session = await cloudGetSession();
        if (cancelled) return;
        if (session) {
          setUser(session.user);
          setToken(session.token);
          setStatus('logged-in');
        } else {
          setStatus((prev) => (prev === 'checking' ? 'logged-out' : prev));
        }
      } catch {
        if (cancelled) return;
        setStatus((prev) => (prev === 'checking' ? 'logged-out' : prev));
      }
    })();

    return () => {
      cancelled = true;
      if (unsubscribeSupabase) unsubscribeSupabase();
    };
  }, []);

  const signIn = useCallback(
    (nextUser: AuthUserClient, nextToken: string, mode?: AuthMode) => {
      const effectiveMode = mode ?? authModeRef.current;
      setAuthMode(effectiveMode);
      authModeRef.current = effectiveMode;
      if (effectiveMode === 'backend') {
        storeToken(nextToken);
      }
      setUser(nextUser);
      setToken(nextToken);
      setStatus('logged-in');
    },
    [],
  );

  const enterLocalMode = useCallback(() => {
    clearStoredToken();
    setPasswordRecovery(false);
    setUser(null);
    setToken(null);
    setStatus('local');
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecovery(false);
  }, []);

  const signOut = useCallback(() => {
    if (authModeRef.current === 'backend') {
      if (token) {
        void authLogout(token);
      }
      // Descarta qualquer sessão local do Supabase OTP usada no login do Express.
      void supabaseSignOut();
      clearStoredToken();
    } else {
      void cloudSignOut();
    }
    setPasswordRecovery(false);
    setUser(null);
    setToken(null);
    setStatus('logged-out');
  }, [token]);

  return {
    status,
    user,
    token,
    backendAvailable,
    authMode,
    passwordRecovery,
    clearPasswordRecovery,
    googleError,
    signIn,
    enterLocalMode,
    signOut,
  };
}
