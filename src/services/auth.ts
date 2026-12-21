/**
 * Cliente de autenticação do VagaCerta.
 *
 * API_BASE_URL (variável de build VITE_API_BASE_URL): endereço do servidor
 * com /api. Vazio = mesmo endereço do site (vale para `npm run dev` com
 * proxy e para o servidor servindo o build). No GitHub Pages estático não
 * há servidor — o probe abaixo detecta isso e a tela de login avisa.
 */
export const API_BASE_URL = (
  ((import.meta as unknown as { env?: Record<string, string | undefined> })
    .env?.VITE_API_BASE_URL ?? '')
).replace(/\/$/, '');

/** Erro de API com código opcional (ex.: ACCOUNT_NOT_FOUND). */
export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/**
 * Tempo máximo de uma requisição de auth: 90s. A instância gratuita do
 * Render leva 50s ou mais para acordar do sono (cold start), então um
 * timeout de 30s estourava no login de quem acordava o servidor — e a
 * tela mostrava um erro em inglês ("Connection timeout"). Sem timeout
 * nenhum, um SMTP travado deixava a tela presa no "Enviando código..."
 * para sempre. 90s cobre o cold start sem deixar a tela presa.
 */
export const REQUEST_TIMEOUT_MS = 90_000;

/** Mensagem em pt-BR para qualquer erro de tempo esgotado. */
export const TIMEOUT_MESSAGE =
  'A conexão demorou demais. O servidor estava adormecido — tente novamente.';

/**
 * O usuário nunca deve ver um erro cru em inglês (ex.: "Connection
 * timeout"). Qualquer mensagem de erro que fale de timeout vira a
 * mensagem em pt-BR acima.
 */
export function translateErrorMessage(message: string): string {
  if (/timeout/i.test(message)) return TIMEOUT_MESSAGE;
  return message;
}

export async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    // AbortSignal.timeout lança TimeoutError no Node 24 e AbortError no
    // navegador — os dois significam "a requisição demorou demais".
    if (
      err instanceof Error &&
      (err.name === 'AbortError' ||
        err.name === 'TimeoutError' ||
        /timeout/i.test(err.message))
    ) {
      throw new ApiError(TIMEOUT_MESSAGE);
    }
    if (err instanceof Error && err.name === 'TypeError') {
      throw new ApiError(
        'Não foi possível falar com o servidor. Verifique a conexão e tente novamente.',
      );
    }
    throw err;
  }
}

export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export interface AuthUserClient {
  id: string;
  email: string;
  isAdmin: boolean;
}

const TOKEN_KEY = 'vagacerta-auth-token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignorar
  }
}

export function clearStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignorar
  }
}

async function postJson<T>(
  path: string,
  body: Record<string, unknown>,
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithTimeout(apiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;
  if (!res.ok) {
    throw new ApiError(
      translateErrorMessage(data.error || `Erro na requisição (${res.status}).`),
      data.code,
    );
  }
  return data;
}

async function getJson<T>(path: string, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithTimeout(apiUrl(path), { headers });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;
  if (!res.ok) {
    throw new ApiError(
      translateErrorMessage(data.error || `Erro na requisição (${res.status}).`),
      data.code,
    );
  }
  return data;
}

export type AuthMode = 'backend' | 'supabase';

/**
 * true quando rodando em host estático (ex.: GitHub Pages) sem URL de backend
 * explícita configurada via VITE_API_BASE_URL.
 */
export function isStaticHost(): boolean {
  if (API_BASE_URL) return false;
  if (typeof window === 'undefined') return false;
  return /\.github\.io$/i.test(window.location.hostname);
}

/** true se o servidor de autenticação responde em /api/health com { ok: true }. */
export async function probeAuthBackend(): Promise<boolean> {
  if (isStaticHost()) return false;
  try {
    const res = await fetch(apiUrl('/api/health'), {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

export type AuthProvider = 'supabase' | 'custom';

export interface AuthCodeStep {
  step: string;
  email: string;
  message: string;
  /** 'supabase' = código enviado/verificado pelo Supabase Auth; 'custom' = código do app. */
  authProvider?: AuthProvider;
  /** Validade do código em minutos: 60 no Supabase, 10 no código do app. */
  codeValidityMinutes?: number;
}

export async function authRegister(
  email: string,
  password: string,
): Promise<{ user: AuthUserClient; message: string }> {
  return postJson('/api/auth/register', { email, password });
}

export async function authLogin(
  email: string,
  password: string,
): Promise<AuthCodeStep> {
  return postJson('/api/auth/login', { email, password });
}

export async function authVerifyCode(
  email: string,
  code: string,
  supabaseToken?: string,
): Promise<{ token: string; user: AuthUserClient }> {
  return postJson('/api/auth/verify-code', {
    email,
    code,
    ...(supabaseToken ? { supabaseToken } : {}),
  });
}

export async function authResendCode(
  email: string,
): Promise<{ message: string; authProvider?: AuthProvider }> {
  return postJson('/api/auth/resend-code', { email });
}

export async function authForgotPassword(
  email: string,
): Promise<{
  message: string;
  authProvider?: AuthProvider;
  codeValidityMinutes?: number;
}> {
  return postJson('/api/auth/forgot-password', { email });
}

export async function authResetPassword(
  email: string,
  code: string,
  password: string,
  supabaseToken?: string,
): Promise<{ message: string }> {
  return postJson('/api/auth/reset-password', {
    email,
    code,
    password,
    ...(supabaseToken ? { supabaseToken } : {}),
  });
}

export async function authLogout(token: string): Promise<void> {
  try {
    await postJson('/api/auth/logout', {}, token);
  } catch {
    // logout local vale mesmo se o servidor não responder
  }
}

export async function authMe(
  token: string,
): Promise<{ user: AuthUserClient; emailConfigured: boolean }> {
  return getJson('/api/auth/me', token);
}

export interface ServerUserData {
  resume: Record<string, unknown>;
  adaptedResumes: unknown[];
  coverLetters: unknown[];
  applications: unknown[];
  updatedAt: string | null;
}

export async function fetchServerUserData(token: string): Promise<ServerUserData> {
  return getJson('/api/user/data', token);
}

export async function saveServerUserData(
  token: string,
  payload: {
    resume?: unknown;
    adaptedResumes?: unknown;
    coverLetters?: unknown;
    applications?: unknown;
  },
): Promise<{ ok: boolean; updatedAt: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const res = await fetchWithTimeout(apiUrl('/api/user/data'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & {
    ok: boolean;
    updatedAt: string;
  };
  if (!res.ok) {
    throw new ApiError(
      translateErrorMessage(data.error || `Erro ao salvar dados (${res.status}).`),
    );
  }
  return data;
}

export interface AdminUserRow {
  id: string;
  email: string;
  isAdmin: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  hasResume: boolean;
  adaptedCount: number;
  lettersCount: number;
  applicationsCount: number;
}

export async function fetchAdminUsers(
  token: string,
): Promise<{ users: AdminUserRow[] }> {
  return getJson('/api/admin/users', token);
}

export async function fetchAdminStats(token: string): Promise<{
  totalUsers: number;
  loginsLast7Days: number;
  usersWithData: number;
}> {
  return getJson('/api/admin/stats', token);
}
