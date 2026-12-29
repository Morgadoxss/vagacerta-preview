/**
 * Cópia adaptada de shared/types.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Tipos compartilhados do VagaCerta.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
export type TemplateId =
  | 'lateral'
  | 'executivo'
  | 'futurista'
  | 'timeline'
  | 'criativo'
  | 'suico'
  | 'editorial'
  | 'cards'
  | 'faixa'
  | 'industrial'
  | 'academico'
  | 'bicolor'
  | 'moderno'
  | 'classico'
  | 'compacto'
  | 'minimalista'
  | 'aprendiz'
  | 'ats'
  | 'vitrine'
  | 'trilha'
  | 'sereno'
  | 'painel'
  | 'essencial'
  | 'viva'
  | 'sobrio'
  | 'foco'
  | 'jornada'
  | 'cartao'
  | 'atspro'
  | 'protocolo'
  | 'respiro'
  | 'tradicional'
  | 'dupla'
  | 'onda'
  | 'inicio'
  | 'codigo'
  | 'cuidado'
  | 'meta'
  | 'portifolio'
  | 'conselho'
  | 'fluxo';

export type AccentPresetId =
  | 'azul'
  | 'marinho'
  | 'esmeralda'
  | 'roxo'
  | 'grafite'
  | 'borgonha'
  | 'terracota'
  | 'petroleo'
  | 'floresta'
  | 'rosa'
  | 'dourado'
  | 'turquesa'
  | 'carvao'
  | 'ceu'
  | 'berinjela'
  | 'oliva'
  | 'vermelho'
  | 'preta';

export type SectionKey =
  | 'objective'
  | 'summary'
  | 'experiences'
  | 'skills'
  | 'education'
  | 'languages'
  | 'certifications';

export type ApplicationStatus =
  | 'preparacao'
  | 'enviada'
  | 'em_analise'
  | 'entrevista'
  | 'oferta'
  | 'recusada';

/** Vaga salva (favorita) por um usuário. O snapshot da vaga fica guardado
 *  para a lista de salvas funcionar mesmo sem refazer a busca. */
export interface SavedJob {
  id: string;
  job: ExternalJob;
  savedAt: string;
}

/** Alerta de vaga nova por e-mail, com critérios definidos pelo usuário. */
export interface JobAlert {
  id: string;
  query: string;
  location: string;
  /** Salário mínimo em reais (0 = sem filtro de salário). */
  minSalary: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertCheckResult {
  checked: number;
  sent: number;
  matches: number;
  message: string;
}

export type AiEngine = 'gemini' | 'local';

export type GeminiModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-4-carbon'
  | 'gemini-3.5-flash-lite';

/** Tipo de deficiência escolhido pela própria pessoa (opção PCD). */
export type DisabilityTypeId =
  | 'fisica'
  | 'visual'
  | 'auditiva'
  | 'intelectual'
  | 'psicossocial'
  | 'multipla'
  | 'reabilitado-inss'
  | 'outra';

export interface ContactInfo {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  /**
   * Data de nascimento em ISO (AAAA-MM-DD). Opcional; nunca
   * inventada — só existe quando o candidato digitou no editor ou
   * o texto importado declarou a data explicitamente. A idade é
   * calculada a partir dela na hora de exibir.
   */
  birthDate?: string;
  /**
   * Pessoa com deficiência (PCD). Opcional e só a própria pessoa
   * marca no editor manual — importação e IA nunca preenchem nem
   * inferem. Ao marcar, aparecem as opções do tipo de deficiência
   * (disabilityType; "outra" usa o texto livre disabilityOther).
   * Desmarcar limpa tipo e texto. Ver shared/pcdUtils.
   */
  isPcd?: boolean;
  disabilityType?: DisabilityTypeId | '';
  disabilityOther?: string;
  linkedin: string;
  portfolio: string;
}

export interface ExperienceItem {
  id: string;
  role: string;
  company: string;
  location: string;
  /**
   * Verdadeiro quando a localização foi digitada pelo usuário no editor
   * manual. Localização é manual: importação, adaptação e LinkedIn nunca
   * preenchem esse campo sozinhos. A normalização nunca esconde uma
   * localização marcada como manual (ver normalizeExperiences).
   */
  locationManual?: boolean;
  startDate: string;
  endDate: string;
  current: boolean;
  bullets: string[];
}

export interface EducationItem {
  id: string;
  degree: string;
  institution: string;
  period: string;
  details?: string;
}

export interface LanguageItem {
  id: string;
  name: string;
  level: string;
}

export interface ProjectOrCertItem {
  id: string;
  title: string;
  issuer: string;
  year: string;
  description: string;
}

import type { TextLength } from './textLength.ts';
import type { TextFormat } from './textFormat.ts';

/** Seção de texto que a IA pode melhorar (resumo, objetivo ou tópicos). */
export type ImproveSection = 'objective' | 'summary' | 'bullets';

export interface ResumeContent {
  /** Objetivo / vaga desejada, com as palavras do próprio candidato.
   *  Nunca inventado pela IA: vazio quando o currículo não declara um. */
  objective: string;
  summary: string;
  experiences: ExperienceItem[];
  education: EducationItem[];
  skills: string[];
  languages: LanguageItem[];
  certifications: ProjectOrCertItem[];
  sectionOrder: SectionKey[];
  includeExperiences?: boolean;
  /** Tamanho preferido (curto/médio/longo) dos textos melhorados pela
   *  IA em cada campo do editor manual. Ausente = médio. */
  textLengths?: {
    objective?: TextLength;
    summary?: TextLength;
    bullets?: TextLength;
  };
  /** Formato de apresentação (texto corrido / em tópicos) de cada
   * campo, valendo na prévia e no PDF. Ausente = padrão do campo. */
  textFormats?: {
    objective?: TextFormat;
    summary?: TextFormat;
    experiences?: TextFormat;
    education?: TextFormat;
    skills?: TextFormat;
  };
}

export interface ResumeDocument {
  id: string;
  name: string;
  updatedAt: string;
  /** Currículo de demonstração — nunca é dado do usuário. */
  isSample?: boolean;
  contact: ContactInfo;
  content: ResumeContent;
  template: TemplateId;
  accent: AccentPresetId;
}

export interface SubScores {
  keywords: number;
  structure: number;
  clarity: number;
}

export interface AnalysisSuggestion {
  id: string;
  section: SectionKey | 'geral';
  title: string;
  reason: string;
  actionText: string;
}

export interface ResumeAnalysis {
  overallScore: number;
  subScores: SubScores;
  strengths: string[];
  suggestions: AnalysisSuggestion[];
  summaryFeedback: string;
  engine: AiEngine;
  model?: string;
  analyzedAt: string;
  /** Aviso honesto quando a IA só concluiu após tentativas ou no modo local. */
  notice?: string;
  /** true quando a chave pessoal do usuário foi recusada e outra chave (ou o modo local) assumiu. */
  personalKeyInvalid?: boolean;
}

export interface JobInput {
  title: string;
  company: string;
  location: string;
  workMode: 'Remoto' | 'Híbrido' | 'Presencial' | '';
  url?: string;
  description: string;
  language: 'pt-BR' | 'en' | 'es';
  tone: 'equilibrado' | 'executivo' | 'tecnico' | 'criativo';
}

export interface AdaptedResumeResult {
  id: string;
  createdAt: string;
  job: JobInput;
  tailoredHeadline?: string;
  tailoredContent: ResumeContent;
  template?: TemplateId;
  accent?: AccentPresetId;
  beforeScore: number;
  afterScore: number;
  subScores: SubScores;
  matchedKeywords: string[];
  missingKeywords: string[];
  changesSummary: string[];
  interviewTips: string[];
  engine: AiEngine;
  model?: string;
  /** Aviso honesto quando a IA só concluiu após tentativas ou no modo local. */
  notice?: string;
  /** true quando a chave pessoal do usuário foi recusada e outra chave (ou o modo local) assumiu. */
  personalKeyInvalid?: boolean;
}

export interface CoverLetter {
  id: string;
  createdAt: string;
  adaptedId?: string;
  jobTitle: string;
  company: string;
  tone: 'profissional' | 'caloroso' | 'direto';
  subject: string;
  body: string;
  engine: AiEngine;
  model?: string;
  /** Aviso honesto quando a IA só concluiu após tentativas ou no modo local. */
  notice?: string;
  /** true quando a chave pessoal do usuário foi recusada e outra chave (ou o modo local) assumiu. */
  personalKeyInvalid?: boolean;
}

export interface ApplicationRecord {
  id: string;
  company: string;
  role: string;
  location: string;
  workMode: 'Remoto' | 'Híbrido' | 'Presencial' | '';
  url: string;
  status: ApplicationStatus;
  matchScore: number;
  sentDate: string;
  followUpDate: string;
  notes: string;
  adaptedResumeId?: string;
  coverLetterId?: string;
  updatedAt: string;
}

export interface AiSettings {
  apiKey: string;
  model: GeminiModelId;
}

export type JobSource =
  | 'gupy'
  | 'linkedin'
  | 'remotar'
  | 'remotive'
  | 'indeed'
  | 'ciee'
  | 'infojobs'
  | 'catho'
  | 'vagascom'
  | 'empregoscom'
  | 'web';

export interface ExternalJob {
  id: string;
  source: JobSource;
  sourceLabel: string;
  title: string;
  company: string;
  location: string;
  workMode: 'Remoto' | 'Híbrido' | 'Presencial' | '';
  url: string;
  publishedAt?: string;
  description: string;
  hasFullDescription: boolean;
  matchScore: number;
  matchedKeywords: string[];
  externalId?: string;
  /** Salário informado pela fonte (ex.: "R$ 2.000" ou "R$ 2.000 – R$ 3.000"). Só existe quando há valor numérico. */
  salary?: string;
  /** Verdadeiro quando a vaga é voltada a PCD (inferido do título/descrição). */
  isPcd?: boolean;
  /** Tipo de contrato inferido do título/descrição, quando informado. */
  contractType?: 'Estágio' | 'Jovem Aprendiz' | 'CLT' | '';
  /** Turno inferido do título/descrição, quando informado. */
  shift?: 'Diurno' | 'Matutino' | 'Vespertino' | 'Noturno' | '';
  /** Distância aproximada (km) da vaga até a cidade de referência, calculada no cliente. */
  distanceKm?: number;
}

export interface JobSourceStatus {
  source: JobSource;
  label: string;
  count: number;
  status: 'ok' | 'requires_gemini' | 'error';
  note?: string;
}

export interface PortalQuickLink {
  source: JobSource;
  label: string;
  url: string;
  note: string;
}

export interface JobSearchResponse {
  query: string;
  location: string;
  jobs: ExternalJob[];
  sources: JobSourceStatus[];
  portalLinks: PortalQuickLink[];
  searchedAt: string;
  /** Vagas descartadas por recência: data conhecida e mais de 3 meses. */
  discardedOld?: number;
}

export const DEFAULT_SECTION_ORDER: SectionKey[] = [
  'objective',
  'summary',
  'experiences',
  'skills',
  'education',
  'languages',
  'certifications',
];

export const SECTION_LABELS: Record<SectionKey, string> = {
  objective: 'Objetivo',
  summary: 'Resumo profissional',
  experiences: 'Experiência profissional',
  skills: 'Habilidades e ferramentas',
  education: 'Formação acadêmica',
  languages: 'Idiomas',
  certifications: 'Projetos e certificações',
};
