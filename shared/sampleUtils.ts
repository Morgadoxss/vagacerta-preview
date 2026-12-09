import type { ApplicationRecord, ResumeDocument } from './types';

/**
 * Identificação do currículo de demonstração ("Mariana Costa").
 *
 * O exemplo é uma persona fictícia usada só para testar o site. Ele NÃO é
 * dado de nenhum usuário e nunca pode aparecer como se fosse o currículo
 * da pessoa — nem na saudação, nem salvo no servidor como dado dela.
 *
 * A detecção usa a flag `isSample` quando presente, e o nome/e-mail do
 * exemplo como retaguarda para dados já salvos antes da flag existir.
 */
export const SAMPLE_RESUME_NAME = 'Currículo Base — Mariana Costa';
export const SAMPLE_RESUME_EMAIL = 'mariana.costa@exemplo.com.br';
export const SAMPLE_RESUME_DISPLAY_NAME = 'Mariana Costa';

export function isSampleResume(
  resume: ResumeDocument | null | undefined,
): boolean {
  if (!resume) return false;
  if (resume.isSample === true) return true;
  if (resume.name === SAMPLE_RESUME_NAME) return true;
  const email = resume.contact?.email?.trim().toLowerCase();
  if (email && email === SAMPLE_RESUME_EMAIL) return true;
  return false;
}

/** Candidaturas de demonstração carregadas junto com o perfil de exemplo. */
export function isSampleApplication(
  app: ApplicationRecord | null | undefined,
): boolean {
  if (!app) return false;
  return typeof app.id === 'string' && app.id.startsWith('app-sample-');
}

export function withoutSampleApplications(
  apps: ApplicationRecord[] | null | undefined,
): ApplicationRecord[] {
  return (apps ?? []).filter((a) => !isSampleApplication(a));
}
