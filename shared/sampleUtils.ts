import type { ApplicationRecord, ResumeDocument } from './types';

/**
 * Identificação do currículo de demonstração (genérico, sem nome de
 * pessoa — o exemplo usa "Seu nome").
 *
 * O exemplo é um modelo fictício usado só para testar o site. Ele NÃO é
 * dado de nenhum usuário e nunca pode aparecer como se fosse o currículo
 * da pessoa — nem na saudação, nem salvo no servidor como dado dela.
 *
 * A detecção usa a flag `isSample` quando presente, e o nome/e-mail do
 * exemplo como retaguarda para dados já salvos antes da flag existir.
 * Também reconhece o exemplo LEGADO (abaixo): até 2026-12-10 o exemplo
 * tinha a identidade "Mariana Costa Ribeiro", e contas que carregaram o
 * exemplo antes dessa data ainda têm o dado antigo guardado. O exemplo
 * legado é tratado como exemplo em todo lugar e neutralizado na carga —
 * nunca como se fosse o currículo da pessoa.
 *
 * Os identificadores do exemplo legado existem SÓ para detecção e
 * migração: eles nunca são exibidos em nenhuma tela.
 */
export const SAMPLE_RESUME_NAME = 'Currículo de exemplo';
export const SAMPLE_RESUME_EMAIL = 'seu.email@exemplo.com.br';
export const SAMPLE_RESUME_FULL_NAME = 'Seu nome';
export const SAMPLE_RESUME_PHONE = '(11) 90000-0000';
export const SAMPLE_RESUME_LINKEDIN = 'linkedin.com/in/seu-perfil';
export const SAMPLE_RESUME_PORTFOLIO = 'github.com/seu-usuario';

/** Identidade do exemplo antigo (até 2026-12-10) — só para detecção. */
export const LEGACY_SAMPLE_RESUME_NAME = 'Currículo Base — Mariana Costa';
export const LEGACY_SAMPLE_RESUME_EMAIL = 'mariana.costa@exemplo.com.br';
export const LEGACY_SAMPLE_FULL_NAME = 'Mariana Costa Ribeiro';
export const LEGACY_SAMPLE_LINKEDIN = 'linkedin.com/in/mariana-costa-dev';
export const LEGACY_SAMPLE_PORTFOLIO = 'github.com/marianacosta';

export function isSampleResume(
  resume: ResumeDocument | null | undefined,
): boolean {
  if (!resume) return false;
  if (resume.isSample === true) return true;
  if (isLegacySampleResume(resume)) return true;
  if (resume.name === SAMPLE_RESUME_NAME) return true;
  const email = resume.contact?.email?.trim().toLowerCase();
  if (email && email === SAMPLE_RESUME_EMAIL) return true;
  return false;
}

/**
 * O currículo guardado é o exemplo LEGADO (identidade antiga)?
 *
 * Só vale quando os dados batem com o exemplo conhecido: o `name` do
 * documento do exemplo antigo, o e-mail do exemplo antigo, ou o nome
 * completo + LinkedIn do exemplo antigo juntos. Um usuário real chamado
 * Mariana, com e-mail e dados próprios, NÃO bate aqui — o nome
 * sozinho nunca é suficiente.
 */
export function isLegacySampleResume(
  resume: ResumeDocument | null | undefined,
): boolean {
  if (!resume) return false;
  if (resume.name === LEGACY_SAMPLE_RESUME_NAME) return true;
  const email = resume.contact?.email?.trim().toLowerCase();
  if (email && email === LEGACY_SAMPLE_RESUME_EMAIL) return true;
  const fullName = resume.contact?.fullName?.trim();
  const linkedin = resume.contact?.linkedin?.trim().toLowerCase();
  if (
    fullName === LEGACY_SAMPLE_FULL_NAME &&
    linkedin === LEGACY_SAMPLE_LINKEDIN
  ) {
    return true;
  }
  return false;
}

/**
 * Neutraliza a identidade do exemplo legado na carga: vira o exemplo
 * genérico atual ("Seu nome", e-mail genérico), sem apagar o resto do
 * conteúdo de demonstração (experiências, habilidades, formação) e sem
 * mudar o modelo nem a paleta escolhidos. O resultado continua marcado
 * como exemplo (`isSample: true`).
 */
export function migrateLegacySampleResume(
  resume: ResumeDocument,
): ResumeDocument {
  return {
    ...resume,
    name: SAMPLE_RESUME_NAME,
    isSample: true,
    updatedAt: new Date().toISOString(),
    contact: {
      ...resume.contact,
      fullName: SAMPLE_RESUME_FULL_NAME,
      email: SAMPLE_RESUME_EMAIL,
      phone: SAMPLE_RESUME_PHONE,
      linkedin: SAMPLE_RESUME_LINKEDIN,
      portfolio: SAMPLE_RESUME_PORTFOLIO,
    },
  };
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
