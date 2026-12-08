import type {
  AlertCheckResult,
  ExternalJob,
  JobAlert,
  SavedJob,
} from '@shared/types';
import { apiUrl } from './auth';

async function authedJson<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const res = await fetch(apiUrl(path), { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status}).`);
  }
  return data;
}

// ---- Vagas salvas ---------------------------------------------------------
export async function fetchSavedJobs(
  token: string,
): Promise<{ savedJobs: SavedJob[] }> {
  return authedJson('/api/user/saved-jobs', token);
}

export async function saveJobServer(
  token: string,
  job: ExternalJob,
): Promise<{ savedJob: SavedJob }> {
  return authedJson('/api/user/saved-jobs', token, {
    method: 'POST',
    body: JSON.stringify({ job }),
  });
}

export async function removeSavedJobServer(
  token: string,
  jobId: string,
): Promise<{ ok: boolean }> {
  return authedJson(`/api/user/saved-jobs/${encodeURIComponent(jobId)}`, token, {
    method: 'DELETE',
  });
}

// ---- Alertas --------------------------------------------------------------
export async function fetchAlerts(token: string): Promise<{ alerts: JobAlert[] }> {
  return authedJson('/api/user/alerts', token);
}

export async function createAlert(
  token: string,
  payload: { query: string; location: string; minSalary: number },
): Promise<{ alert: JobAlert }> {
  return authedJson('/api/user/alerts', token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAlert(
  token: string,
  id: string,
  payload: Partial<{ query: string; location: string; minSalary: number; active: boolean }>,
): Promise<{ alert: JobAlert }> {
  return authedJson(`/api/user/alerts/${encodeURIComponent(id)}`, token, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteAlert(
  token: string,
  id: string,
): Promise<{ ok: boolean }> {
  return authedJson(`/api/user/alerts/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });
}

export async function checkMyAlerts(token: string): Promise<AlertCheckResult> {
  return authedJson('/api/user/alerts/check', token, { method: 'POST' });
}

export async function checkAllAlertsAdmin(
  token: string,
): Promise<AlertCheckResult> {
  return authedJson('/api/admin/alerts/check', token, { method: 'POST' });
}

// ---- Login com Google -----------------------------------------------------
export async function fetchGoogleConfig(): Promise<{ configured: boolean }> {
  const res = await fetch(apiUrl('/api/auth/google/config'));
  const data = (await res.json().catch(() => ({}))) as { configured?: boolean };
  return { configured: Boolean(data.configured) };
}
