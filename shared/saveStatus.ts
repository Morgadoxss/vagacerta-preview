/**
 * Status do salvamento automático do currículo.
 *
 * O salvamento local (navegador) é síncrono a cada edição; o salvamento
 * no servidor (conta logada) é debounced (~1,5 s). Estes helpers são
 * puros para poderem ser testados sem React.
 */

export type ServerSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface ServerSaveStatus {
  state: ServerSaveState;
  /** ISO da última gravação confirmada no servidor (null = nenhuma). */
  at: string | null;
}

export const IDLE_SERVER_SAVE: ServerSaveStatus = { state: 'idle', at: null };

/** "HH:MM" em pt-BR a partir de um ISO, ou null se inválido/ausente. */
export function formatSaveTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Texto do status de salvamento mostrado perto do editor.
 * - Logado + salvando: "Salvando…"
 * - Logado + salvo: "Salvo automaticamente às HH:MM"
 * - Logado + erro: aviso honesto de que o dado está seguro no navegador
 * - Sem login: "Salvo neste navegador às HH:MM" (o salvamento local é
 *   síncrono, então a hora é a da última edição).
 */
export function saveStatusText(
  loggedIn: boolean,
  serverSave: ServerSaveStatus,
  resumeUpdatedAt: string | undefined,
): string {
  if (loggedIn) {
    if (serverSave.state === 'saving') return 'Salvando…';
    if (serverSave.state === 'error') {
      return 'Não foi possível salvar no servidor — seus dados estão salvos neste navegador e serão enviados na próxima edição.';
    }
    const serverTime = formatSaveTime(serverSave.at);
    if (serverSave.state === 'saved' && serverTime) {
      return `Salvo automaticamente às ${serverTime}`;
    }
    const localTime = formatSaveTime(resumeUpdatedAt);
    return localTime
      ? `Salvo automaticamente às ${localTime}`
      : 'Salvo automaticamente';
  }
  const localTime = formatSaveTime(resumeUpdatedAt);
  return localTime
    ? `Salvo neste navegador às ${localTime}`
    : 'Salvo neste navegador';
}

/**
 * A análise ATS (nota, pontos fortes, sugestões) é um retrato do
 * currículo no momento em que foi calculada. Se o currículo foi
 * editado depois (updatedAt mudou desde a análise), ela está
 * desatualizada e vale recalcular. `analyzedAt` é null quando a
 * análise veio de uma sessão anterior e não dá para saber se está
 * atual — nesse caso não acusa desatualização sem prova.
 */
export function isAnalysisStale(
  resumeUpdatedAt: string | undefined,
  analyzedAt: string | null,
): boolean {
  if (!analyzedAt || !resumeUpdatedAt) return false;
  return resumeUpdatedAt !== analyzedAt;
}
