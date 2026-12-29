/**
 * Normalização do currículo/vaga vindos do cliente (mesma regra do
 * servidor antigo): o tipo exige todos os campos, mas um cliente pode
 * mandar só parte deles — sem isso, o motor local quebra com campo
 * undefined. Nada é inventado aqui: campo ausente vira vazio.
 */
import {
  DEFAULT_SECTION_ORDER,
  type JobInput,
  type ResumeContent,
  type SectionKey,
} from './types.ts';
import { isTextLength } from './textLength.ts';
import { isTextFormat } from './textFormat.ts';

export function normalizeResumeContent(raw: unknown): ResumeContent {
  const c = (raw ?? {}) as Partial<ResumeContent>;
  // Migração: currículos salvos antes do campo Objetivo ganham a seção
  // no topo da ordem, sem perder nenhuma outra seção.
  const storedOrder: SectionKey[] = Array.isArray(c.sectionOrder)
    ? [...(c.sectionOrder as SectionKey[])]
    : [];
  const sectionOrder: SectionKey[] =
    storedOrder.length > 0
      ? storedOrder.includes('objective')
        ? storedOrder
        : ['objective', ...storedOrder]
      : [...DEFAULT_SECTION_ORDER];
  // Preferência de tamanho por campo (curto/médio/longo): só valores
  // válidos passam; currículo antigo sem o campo continua funcionando.
  const rawLengths = (c as Partial<ResumeContent>).textLengths;
  const textLengths =
    rawLengths && typeof rawLengths === 'object'
      ? {
          ...(isTextLength(rawLengths.objective)
            ? { objective: rawLengths.objective }
            : {}),
          ...(isTextLength(rawLengths.summary)
            ? { summary: rawLengths.summary }
            : {}),
          ...(isTextLength(rawLengths.bullets)
            ? { bullets: rawLengths.bullets }
            : {}),
        }
      : undefined;
  // Formato por campo (texto corrido / em tópicos): mesmo tratamento.
  const rawFormats = (c as Partial<ResumeContent>).textFormats;
  const textFormats =
    rawFormats && typeof rawFormats === 'object'
      ? {
          ...(isTextFormat(rawFormats.objective)
            ? { objective: rawFormats.objective }
            : {}),
          ...(isTextFormat(rawFormats.summary)
            ? { summary: rawFormats.summary }
            : {}),
          ...(isTextFormat(rawFormats.experiences)
            ? { experiences: rawFormats.experiences }
            : {}),
          ...(isTextFormat(rawFormats.education)
            ? { education: rawFormats.education }
            : {}),
          ...(isTextFormat(rawFormats.skills)
            ? { skills: rawFormats.skills }
            : {}),
        }
      : undefined;
  return {
    objective: typeof c.objective === 'string' ? c.objective : '',
    summary: typeof c.summary === 'string' ? c.summary : '',
    experiences: Array.isArray(c.experiences) ? c.experiences : [],
    education: Array.isArray(c.education) ? c.education : [],
    skills: Array.isArray(c.skills) ? c.skills : [],
    languages: Array.isArray(c.languages) ? c.languages : [],
    certifications: Array.isArray(c.certifications) ? c.certifications : [],
    sectionOrder,
    ...(typeof c.includeExperiences === 'boolean'
      ? { includeExperiences: c.includeExperiences }
      : {}),
    ...(textLengths && Object.keys(textLengths).length > 0
      ? { textLengths }
      : {}),
    ...(textFormats && Object.keys(textFormats).length > 0
      ? { textFormats }
      : {}),
  };
}

/** Mesmo motivo: o motor local lê job.title/company/description sem ?. */
export function normalizeJobInput(raw: unknown): JobInput {
  const j = (raw ?? {}) as Partial<JobInput>;
  return {
    title: typeof j.title === 'string' ? j.title : '',
    company: typeof j.company === 'string' ? j.company : '',
    location: typeof j.location === 'string' ? j.location : '',
    workMode: j.workMode ?? '',
    url: typeof j.url === 'string' ? j.url : undefined,
    description: typeof j.description === 'string' ? j.description : '',
    language: j.language ?? 'pt-BR',
    tone: j.tone ?? 'equilibrado',
  };
}
