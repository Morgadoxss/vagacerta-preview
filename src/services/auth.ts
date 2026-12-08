/**
 * Cliente de autenticação do VagaCerta.
 *
 * API_BASE_URL (variável de build VITE_API_BASE_URL): endereço do servidor
 * com /api. Vazio = mesmo endereço do site (vale para `npm run dev` com
 * proxy e para o servidor servindo o build). No GitHub Pages estático não
 * há servidor — o probe abaixo detecta isso e a tela de login avisa.
 */
export const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
).replace(/\/$/, '');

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
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status}).`);
  }
  return data;
}

async function getJson<T>(path: string, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(apiUrl(path), { headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status}).`);
  }
  return data;
}

/** true se o servidor de autenticação responde (qualquer status HTTP). */
export async function probeAuthBackend(): Promise<boolean> {
  try {
    await fetch(apiUrl('/api/auth/me'), {
      signal: AbortSignal.timeout(2500),
    });
    return true;
  } catch {
    return false;
  }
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
): Promise<{ step: string; email: string; message: string }> {
  return postJson('/api/auth/login', { email, password });
}

export async function authVerifyCode(
  email: string,
  code: string,
): Promise<{ token: string; user: AuthUserClient }> {
  return postJson('/api/auth/verify-code', { email, code });
}

export async function authResendCode(email: string): Promise<{ message: string }> {
  return postJson('/api/auth/resend-code', { email });
}

export async function authForgotPassword(
  email: string,
): Promise<{ message: string }> {
  return postJson('/api/auth/forgot-password', { email });
}

export async function authResetPassword(
  email: string,
  code: string,
  password: string,
): Promise<{ message: string }> {
  return postJson('/api/auth/reset-password', { email, code, password });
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
  const res = await fetch(apiUrl('/api/user/data'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & {
    ok: boolean;
    updatedAt: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Erro ao salvar dados (${res.status}).`);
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
