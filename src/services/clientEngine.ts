import { GoogleGenAI } from '@google/genai';
import {
  enrichJobInfo,
  extractSalary,
  formatSalaryValue,
  locationMatchesForJob,
} from '@shared/jobFilters';
import {
  adaptResumeLocally,
  analyzeResumeLocally,
  generateCoverLetterLocally,
  improveSectionLocally,
  parseResumeLocally,
  sanitizeAdaptedOutput,
  scoreJobMatch,
} from '@shared/localEngine';
import { sanitizeParsedContact } from '@shared/contactUtils';
import { normalizeExperiences } from '@shared/experienceUtils';
import {
  sanitizeAnalysisFeedback,
  sanitizeGeneratedText,
  sanitizeParsedAgainstSource,
} from '@shared/relevance';
import {
  buildInterviewGeminiPrompt,
  evaluateAnswerLocally,
  generateInterviewPrepLocal,
  sanitizeInterviewPrep,
  type InterviewFeedback,
  type InterviewJobInput,
  type InterviewPrep,
  type InterviewQuestion,
} from '@shared/interviewPrep';
import {
  AdaptedResumeResult,
  AiSettings,
  ContactInfo,
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  ExternalJob,
  GeminiModelId,
  ImproveSection,
  JobInput,
  JobSearchResponse,
  JobSource,
  JobSourceStatus,
  PortalQuickLink,
  ResumeAnalysis,
  ResumeContent,
} from '@shared/types';
import {
  GEMINI_GENERIC_MESSAGE,
  GEMINI_LOCAL_FALLBACK_NOTICE,
  GEMINI_QUOTA_MESSAGE,
  GeminiOverloadError,
  callWithGeminiResilience,
  describeGeminiError,
  isGeminiAuthError,
  isGeminiRetryableError,
  noticeForGeminiAttempt,
} from '@shared/geminiResilience';
import { lengthGuidance, type TextLength } from '@shared/textLength';
import { describeResumeFacts } from '@shared/resumeFacts';

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(?:p|div|li|h1|h2|h3|h4|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function stripMarkdownFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function normalizeWorkMode(raw?: string, hint?: string): ExternalJob['workMode'] {
  const combined = `${raw ?? ''} ${hint ?? ''}`.toLowerCase();
  if (/remote|remoto|home\s*office|teletrabalho/.test(combined)) return 'Remoto';
  if (/hybrid|h[íi]brido/.test(combined)) return 'Híbrido';
  if (/on[- ]?site|presencial/.test(combined)) return 'Presencial';
  return '';
}

async function callBrowserGeminiJsonOnce<T>({
  apiKey,
  model,
  systemInstruction,
  prompt,
  schema,
}: {
  apiKey: string;
  model: GeminiModelId;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}): Promise<T> {
  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model,
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });
  const text = interaction.output_text;
  if (!text) {
    throw new Error('A resposta da IA veio vazia.');
  }
  return JSON.parse(stripMarkdownFences(text)) as T;
}

/**
 * Chamada ao Gemini no navegador com resiliência: tenta de novo com
 * espera quando o Google devolve 503/429 e, se o modelo escolhido
 * continuar recusando, tenta o Flash-Lite antes de desistir.
 */
async function callBrowserGeminiJson<T>(args: {
  apiKey: string;
  model: GeminiModelId;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}): Promise<{
  value: T;
  modelUsed: GeminiModelId;
  fellBack: boolean;
  retries: number;
}> {
  return callWithGeminiResilience(
    (model) => callBrowserGeminiJsonOnce({ ...args, model }),
    { model: args.model },
  );
}

export async function clientTestGeminiKey(
  aiSettings: AiSettings,
): Promise<{ valid: boolean; model: string; keySource: 'personal' }> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    throw new Error('Informe uma chave da API do Gemini para testar.');
  }
  // O teste também tenta de novo (e troca de modelo) quando o Google
  // está sobrecarregado — um 503 no teste não significa chave inválida.
  // Chave recusada aqui é sempre a pessoal (o teste direto no navegador
  // só existe quando não há servidor — e sem servidor não há chave
  // automática): a mensagem diz isso, em português.
  let modelUsed: GeminiModelId;
  try {
    ({ modelUsed } = await callWithGeminiResilience(async (tryModel) => {
      const ai = new GoogleGenAI({ apiKey });
      const interaction = await ai.interactions.create({
        model: tryModel,
        input: 'Responda apenas com a palavra OK.',
        store: false,
        generation_config: { max_output_tokens: 512 },
      });
      if (!interaction.output_text && interaction.status !== 'completed') {
        throw new Error('Não foi possível confirmar resposta do modelo Gemini.');
      }
      return interaction;
    }, { model: aiSettings.model }));
  } catch (error) {
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    throw error;
  }
  return { valid: true, model: modelUsed, keySource: 'personal' };
}

export async function clientParseResume(
  rawText: string,
  aiSettings: AiSettings,
): Promise<{
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'gemini' | 'local';
  model?: string;
  notice?: string;
  personalKeyInvalid?: boolean;
}> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return parseResumeLocally(rawText);
  }

  const schema = {
    type: 'object',
    properties: {
      contact: {
        type: 'object',
        properties: {
          fullName: { type: 'string' },
          headline: { type: 'string' },
          email: { type: 'string' },
          phone: { type: 'string' },
          location: { type: 'string' },
          birthDate: { type: 'string' },
          linkedin: { type: 'string' },
          portfolio: { type: 'string' },
        },
        required: ['fullName', 'headline'],
      },
      content: {
        type: 'object',
        properties: {
          objective: { type: 'string' },
          summary: { type: 'string' },
          experiences: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                role: { type: 'string' },
                company: { type: 'string' },
                location: { type: 'string' },
                startDate: { type: 'string' },
                endDate: { type: 'string' },
                current: { type: 'boolean' },
                bullets: { type: 'array', items: { type: 'string' } },
              },
              required: ['role', 'company', 'bullets'],
            },
          },
          education: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                degree: { type: 'string' },
                institution: { type: 'string' },
                period: { type: 'string' },
                details: { type: 'string' },
              },
              required: ['degree', 'institution'],
            },
          },
          skills: { type: 'array', items: { type: 'string' } },
          languages: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                level: { type: 'string' },
              },
              required: ['name', 'level'],
            },
          },
          certifications: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                issuer: { type: 'string' },
                year: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['title'],
            },
          },
        },
        required: ['summary', 'experiences', 'education', 'skills'],
      },
    },
    required: ['contact', 'content'],
  };

  type RawParsed = {
    contact: Partial<ContactInfo>;
    content: {
      objective?: string;
      summary: string;
      experiences: Array<{
        role: string;
        company: string;
        location?: string;
        startDate?: string;
        endDate?: string;
        current?: boolean;
        bullets: string[];
      }>;
      education: Array<{
        degree: string;
        institution: string;
        period?: string;
        details?: string;
      }>;
      skills: string[];
      languages?: Array<{ name: string; level: string }>;
      certifications?: Array<{
        title: string;
        issuer?: string;
        year?: string;
        description?: string;
      }>;
    };
  };

  // Sobrecarga persistente do Google (503/429 após tentativas e troca
  // de modelo): completa no Modo Local e avisa — nunca falha de cara.
  let parsed: RawParsed;
  let modelUsed: GeminiModelId = aiSettings.model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callBrowserGeminiJson<RawParsed>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Você é um especialista em recrutamento e extração estruturada de currículos em português. REGRAS INVIOLÁVEIS: extraia APENAS fatos presentes no texto enviado. NUNCA invente, altere ou adivinhe nome, e-mail, telefone, endereço, idade/data de nascimento, escolaridade, empresas, cargos, datas ou habilidades. Se um campo não estiver no texto, deixe a string vazia (ou o array vazio) — nunca preencha com dado inventado. "Objetivo" é a seção de objetivo/vaga desejada do candidato: copie o texto declarado, sem reescrevê-lo para outra área. O nome (fullName) é o nome próprio no cabeçalho do currículo; nunca use rótulos como "Idade" ou "Perfil", nem dados pessoais (idade, estado civil, nacionalidade) como nome ou cargo. E-mail só existe com @ e domínio: um fragmento sem @ NÃO é e-mail e deve ficar vazio. Cada empresa é um item SEPARADO em experiences: se o texto traz "Empresa – Cargo" (com hífen ou travessão), isso é uma experiência nova, com seus próprios tópicos. NUNCA coloque o nome de uma empresa dentro dos bullets de outra experiência, nem junte duas empresas num item só. Cada bullet é uma frase completa: nunca comece um bullet com "e" minúsculo nem parta uma frase no " e " — uma tarefa com " e " no meio fica num bullet só. Localização da experiência ("location"): preencha SOMENTE se o texto declarar explicitamente a cidade daquela empresa/vaga. Uma linha com só a cidade logo após o cabeçalho da vaga NÃO é a localização da empresa — geralmente é a cidade do candidato. NUNCA copie a cidade ou o endereço do candidato para a localização de uma empresa. Se o texto não declarar a localização da vaga, deixe vazio. Data de nascimento ("birthDate", formato AAAA-MM-DD): preencha SOMENTE se o texto declarar explicitamente a data de nascimento do candidato (ex.: "Data de nascimento: 06/02/2006"). Nunca calcule a partir da idade nem invente. Se não houver, deixe vazio.',
      prompt: `Organize o texto abaixo em JSON estruturado de currículo:\n\n${rawText.slice(0, 18000)}`,
      schema,
    });
    parsed = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
    // Chave pessoal recusada no navegador direto (sem servidor por
    // perto): o erro cru em inglês vira a mensagem em português que
    // diz o que fazer — nunca trava com texto técnico.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    if (isGeminiRetryableError(error)) {
      const local = parseResumeLocally(rawText);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }

  const now = Date.now();
  const built = {
    contact: sanitizeParsedContact(parsed.contact),
    content: {
      objective: parsed.content.objective ?? '',
      summary: parsed.content.summary ?? '',
      // Verificação: nenhuma empresa pode voltar juntada com outra.
      experiences: normalizeExperiences(
        (parsed.content.experiences ?? []).map((e, i) => ({
          id: `exp-${now}-${i}`,
          role: e.role,
          company: e.company,
          location: e.location ?? '',
          startDate: e.startDate ?? '',
          endDate: e.endDate ?? (e.current ? 'Atual' : ''),
          current: Boolean(e.current),
          bullets: e.bullets ?? [],
        })),
      ),
      education: (parsed.content.education ?? []).map((edu, i) => ({
        id: `edu-${now}-${i}`,
        degree: edu.degree,
        institution: edu.institution,
        period: edu.period ?? '',
        details: edu.details ?? '',
      })),
      skills: parsed.content.skills ?? [],
      languages: (parsed.content.languages ?? []).map((l, i) => ({
        id: `lang-${now}-${i}`,
        name: l.name,
        level: l.level,
      })),
      certifications: (parsed.content.certifications ?? []).map((c, i) => ({
        id: `cert-${now}-${i}`,
        title: c.title,
        issuer: c.issuer ?? '',
        year: c.year ?? '',
        description: c.description ?? '',
      })),
      sectionOrder: [...DEFAULT_SECTION_ORDER],
    },
  };
  // Guarda de origem: tudo que o modelo devolveu precisa constar no
  // texto que o usuário enviou — habilidade, empresa, formação ou nome
  // inventado sai aqui, antes de virar dado do currículo.
  const cleaned = sanitizeParsedAgainstSource(built, rawText);
  return {
    ...cleaned,
    engine: 'gemini',
    model: modelUsed,
    notice: noticeForGeminiAttempt({ fellBack, retries }),
  };
}

export async function clientAnalyzeResume(
  content: ResumeContent,
  aiSettings: AiSettings,
): Promise<ResumeAnalysis> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return analyzeResumeLocally(content);
  }

  const schema = {
    type: 'object',
    properties: {
      overallScore: { type: 'integer' },
      subScores: {
        type: 'object',
        properties: {
          keywords: { type: 'integer' },
          structure: { type: 'integer' },
          clarity: { type: 'integer' },
        },
        required: ['keywords', 'structure', 'clarity'],
      },
      strengths: { type: 'array', items: { type: 'string' } },
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            section: {
              type: 'string',
              enum: [
                'summary',
                'experiences',
                'skills',
                'education',
                'languages',
                'certifications',
                'geral',
              ],
            },
            title: { type: 'string' },
            reason: { type: 'string' },
            actionText: { type: 'string' },
          },
          required: ['section', 'title', 'reason', 'actionText'],
        },
      },
      summaryFeedback: { type: 'string' },
    },
    required: [
      'overallScore',
      'subScores',
      'strengths',
      'suggestions',
      'summaryFeedback',
    ],
  };

  type RawAnalysis = Omit<
    ResumeAnalysis,
    'engine' | 'model' | 'analyzedAt' | 'suggestions'
  > & {
    suggestions: Array<{
      section: ResumeAnalysis['suggestions'][number]['section'];
      title: string;
      reason: string;
      actionText: string;
    }>;
  };

  let result: RawAnalysis;
  let modelUsed: GeminiModelId = aiSettings.model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callBrowserGeminiJson<RawAnalysis>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Você é um consultor sênior de carreira e especialista em sistemas ATS no Brasil. Avalie o currículo de forma honesta, construtiva e prática em português do Brasil. Baseie cada ponto forte e cada sugestão APENAS no conteúdo enviado: nunca afirme que o candidato tem ou não tem algo que não dá para verificar no currículo; em caso de dúvida, formule a sugestão como algo a conferir, sem afirmar. Escreva em português correto e natural, sem frases genéricas vazias e sem repetições.',
      prompt: `Analise o conteúdo de currículo abaixo (sem dados pessoais de contato) e devolva pontuação ATS, pontos fortes e sugestões acionáveis:\n\n${JSON.stringify(content)}`,
      schema,
    });
    result = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
    // Chave pessoal recusada no navegador direto (sem servidor por
    // perto): o erro cru em inglês vira a mensagem em português que
    // diz o que fazer — nunca trava com texto técnico.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    if (isGeminiRetryableError(error)) {
      const local = analyzeResumeLocally(content);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }

  // Guarda: pontos fortes com métrica ou empresa que não estão no
  // currículo saem; sugestões que dizem que falta algo que já está
  // no currículo (contradição) saem.
  const cleaned = sanitizeAnalysisFeedback(
    result.strengths ?? [],
    result.suggestions ?? [],
    content,
  );
  return {
    overallScore: Math.max(0, Math.min(100, result.overallScore)),
    subScores: {
      keywords: Math.max(0, Math.min(100, result.subScores.keywords)),
      structure: Math.max(0, Math.min(100, result.subScores.structure)),
      clarity: Math.max(0, Math.min(100, result.subScores.clarity)),
    },
    strengths: cleaned.strengths,
    suggestions: cleaned.suggestions.map((s, idx) => ({
      ...s,
      id: `sug-${Date.now()}-${idx}`,
    })),
    summaryFeedback: result.summaryFeedback,
    engine: 'gemini',
    model: modelUsed,
    analyzedAt: new Date().toISOString(),
    notice: noticeForGeminiAttempt({ fellBack, retries }),
  };
}

export async function clientAdaptResume(
  content: ResumeContent,
  job: JobInput,
  aiSettings: AiSettings,
): Promise<Omit<AdaptedResumeResult, 'id' | 'createdAt'>> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return adaptResumeLocally(content, job);
  }

  const schema = {
    type: 'object',
    properties: {
      beforeScore: { type: 'integer' },
      afterScore: { type: 'integer' },
      subScores: {
        type: 'object',
        properties: {
          keywords: { type: 'integer' },
          structure: { type: 'integer' },
          clarity: { type: 'integer' },
        },
        required: ['keywords', 'structure', 'clarity'],
      },
      matchedKeywords: { type: 'array', items: { type: 'string' } },
      missingKeywords: { type: 'array', items: { type: 'string' } },
      changesSummary: { type: 'array', items: { type: 'string' } },
      interviewTips: { type: 'array', items: { type: 'string' } },
      tailoredSummary: { type: 'string' },
      tailoredSkills: { type: 'array', items: { type: 'string' } },
      tailoredExperiences: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            role: { type: 'string' },
            company: { type: 'string' },
            location: { type: 'string' },
            startDate: { type: 'string' },
            endDate: { type: 'string' },
            current: { type: 'boolean' },
            bullets: { type: 'array', items: { type: 'string' } },
          },
          required: ['id', 'role', 'company', 'bullets'],
        },
      },
    },
    required: [
      'beforeScore',
      'afterScore',
      'subScores',
      'matchedKeywords',
      'missingKeywords',
      'changesSummary',
      'interviewTips',
      'tailoredSummary',
      'tailoredSkills',
      'tailoredExperiences',
    ],
  };

  type RawAdapted = {
    beforeScore: number;
    afterScore: number;
    subScores: { keywords: number; structure: number; clarity: number };
    matchedKeywords: string[];
    missingKeywords: string[];
    changesSummary: string[];
    interviewTips: string[];
    tailoredSummary: string;
    tailoredSkills: string[];
    tailoredExperiences: ResumeContent['experiences'];
  };

  let result: RawAdapted;
  let modelUsed: GeminiModelId = aiSettings.model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callBrowserGeminiJson<RawAdapted>({
      apiKey,
      model: aiSettings.model,
      systemInstruction: `Você é um estrategista de carreira e otimizador de currículos para sistemas ATS.
REGRAS INVIOLÁVEIS:
1. NUNCA invente, altere ou adivinhe nome, e-mail, telefone, endereço, idade, empregos, empresas, cargos, diplomas, certificações, datas, números ou tecnologias que o candidato não tenha no currículo original. Se faltar dado para uma seção, deixe-a vazia — nunca crie uma persona (nunca transforme o candidato num estudante de 15 anos em busca do primeiro emprego, nunca mude o sobrenome dele).
2. Mantenha o objetivo declarado do candidato EXATAMENTE como está — adaptar para outra vaga não muda o que ele quer. Mantenha os mesmos IDs e empresas/cargos/datas das experiências originais, apenas reordenando e reescrevendo o resumo e os bullets para destacar o que é mais relevante para a vaga no idioma solicitado (${job.language}) e no tom (${job.tone}). Cada empresa continua sendo um item SEPARADO em tailoredExperiences, com seus próprios bullets — nunca junte duas empresas num item só nem coloque o nome de uma empresa dentro dos bullets de outra.
3. Coloque em matchedKeywords os termos da vaga que já existem no currículo e em missingKeywords os requisitos da vaga que o candidato ainda não demonstrou (sem adicioná-los falsamente ao currículo). Em tailoredSkills, use SOMENTE habilidades que já existem no currículo original, apenas reordenadas.
4. Escreva changesSummary e interviewTips sempre em português do Brasil.
5. Coerência com a vaga e com o candidato: no resumo e nos bullets, só destaque requisitos da vaga que o candidato já demonstrou no currículo — nunca apresente um requisito da vaga como se fosse experiência dele, nunca suba o nível dele (não chame um aprendiz/estagiário de especialista nem afirme liderança que ele não tem) e nunca traga fatos de outra área sem relação com a vaga. Se o candidato não cobre um requisito, deixe em missingKeywords e não no texto.
6. Qualidade do texto: português correto e natural, fraseado profissional, coerente do começo ao fim, sem repetição e sem frase genérica vazia. Cada bullet é uma frase completa: nunca comece um bullet com 'e' minúsculo nem parta uma frase no ' e '.`,
    prompt: `VAGA ALVO:
Cargo: ${job.title}
Empresa: ${job.company}
Modalidade: ${job.workMode || 'Não informada'}
Idioma: ${job.language}
Tom: ${job.tone}
Descrição da vaga:
${job.description.trim() ? job.description.slice(0, 12000) : `(Não informada — adapte com base nas boas práticas e requisitos típicos para o cargo "${job.title}".)`}

CURRÍCULO BASE (sem dados pessoais):
${JSON.stringify(content)}`,
    schema,
  });
    result = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
    // Chave pessoal recusada no navegador direto (sem servidor por
    // perto): o erro cru em inglês vira a mensagem em português que
    // diz o que fazer — nunca trava com texto técnico.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    if (isGeminiRetryableError(error)) {
      const local = adaptResumeLocally(content, job);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }

  // "Antes" unificado com o card da vaga: mesmo cálculo (scoreJobMatch)
  // usado na busca, para o número ser igual nos dois lugares.
  const beforeScore = scoreJobMatch(
    `${job.title}\n${job.description}`,
    content,
  ).matchScore;
  const afterScore = Math.max(beforeScore, Math.min(100, result.afterScore));

  // Defesa em profundidade contra invenção do modelo (ver
  // sanitizeAdaptedOutput): cargos/empresas/datas do original; resumo e
  // bullets sem fato de outra área, empresa inventada ou métrica
  // inventada; matchedKeywords só com termos que existem no currículo.
  const cleaned = sanitizeAdaptedOutput(content, result, job);
  return {
    job,
    tailoredContent: cleaned.tailoredContent,
    beforeScore,
    afterScore,
    subScores: result.subScores,
    matchedKeywords: cleaned.matchedKeywords,
    missingKeywords: result.missingKeywords,
    changesSummary: cleaned.changesSummary,
    interviewTips: cleaned.interviewTips,
    engine: 'gemini',
    model: modelUsed,
    notice: noticeForGeminiAttempt({ fellBack, retries }),
  };
}

export async function clientImproveSection(
  section: ImproveSection,
  text: string,
  instruction: string,
  aiSettings: AiSettings,
  length?: TextLength,
  content?: ResumeContent,
): Promise<{
  improvedText: string;
  notes: string;
  engine: 'gemini' | 'local';
  model?: string;
  notice?: string;
  personalKeyInvalid?: boolean;
}> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return improveSectionLocally(section, text, instruction, length, content);
  }
  const schema = {
    type: 'object',
    properties: {
      improvedText: { type: 'string' },
      notes: { type: 'string' },
    },
    required: ['improvedText', 'notes'],
  };
  const sectionLabel =
    section === 'objective'
      ? 'Objetivo / Vaga desejada'
      : section === 'summary'
        ? 'Resumo profissional'
        : 'Tópicos de experiência';
  const objectiveRule =
    section === 'objective'
      ? ' Preserve exatamente a área, o cargo e o nível declarados; melhore só a clareza. Nunca troque a vaga desejada. Se precisar crescer o texto para o tamanho pedido, use SÓ os fatos do contexto abaixo que forem diretamente relacionados ao objetivo declarado (mesma área e mesmo nível, e que apoiem o que ele quer): ignore fatos de outras áreas sem relação e qualquer fato que sugira um nível acima do declarado. Se nenhum fato for coerente, devolva o texto no tamanho possível e avise na nota — nunca complete com dados sem relação.'
      : '';
  const noAddRule =
    section !== 'objective'
      ? ' Reescreva APENAS o texto original, com mais clareza e fluidez — não acrescente nenhuma informação nova (sem empresas, cargos, habilidades ou formação que não estejam no texto original). Se o texto for curto para o tamanho pedido, devolva-o no tamanho possível e avise na nota — nunca complete com outros dados.'
      : '';
  const sizeRule = length ? ` ${lengthGuidance(length)}` : '';
  // Contexto do currículo: só o objetivo recebe fatos (para a expansão
  // com relevância). Resumo e tópicos nem devem crescer.
  const facts = content && section === 'objective' ? describeResumeFacts(content) : '';
  const contextRule = facts
    ? `\nContexto do currículo (fatos reais — use APENAS os fatos diretamente relacionados ao objetivo declarado; ignore os demais. Se não houver fato coerente, devolva no tamanho possível e diga isso na nota):\n${facts}`
    : '';
  let res: { improvedText: string; notes: string };
  let modelUsed: GeminiModelId = aiSettings.model;
  let fellBack = false;
  let retries = 0;
  try {
    const call = await callBrowserGeminiJson<{
      improvedText: string;
      notes: string;
    }>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Você aprimora textos de currículo em português com verbos de ação, clareza e foco em resultados, sem inventar fatos. Escreva em português correto e natural, com fraseado profissional e coerente do começo ao fim, sem repetição e sem frase genérica vazia.',
      prompt: `Seção: ${sectionLabel}\nInstrução: ${instruction}${objectiveRule}${noAddRule}${sizeRule}${contextRule}\nTexto:\n${text}`,
      schema,
    });
    res = call.value;
    modelUsed = call.modelUsed;
    fellBack = call.fellBack;
    retries = call.retries;
  } catch (error) {
    // Chave pessoal recusada no navegador direto (sem servidor por
    // perto): o erro cru em inglês vira a mensagem em português que
    // diz o que fazer — nunca trava com texto técnico.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    if (isGeminiRetryableError(error)) {
      const local = improveSectionLocally(section, text, instruction, length, content);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }
  // Guarda determinística: o modelo pode desobedecer o prompt — frases
  // com fatos sem relação com o objetivo, empresa inventada ou métrica
  // inventada saem aqui. Sem nada válido, cai para o gerador local
  // (que só reescreve o que já estava escrito).
  const goalText =
    section === 'objective' ? text : content?.objective?.trim() || text;
  const guarded = sanitizeGeneratedText({
    original: text,
    generated: res.improvedText,
    goalText,
    content,
  });
  if (!guarded.text.trim()) {
    const local = improveSectionLocally(section, text, instruction, length, content);
    return { ...local, engine: 'gemini', model: modelUsed };
  }
  const removedNote =
    guarded.removed > 0
      ? section === 'objective'
        ? ' A IA tentou acrescentar informações sem relação com o seu objetivo — elas foram removidas.'
        : ' A IA tentou acrescentar informações que não estavam no seu texto — elas foram removidas.'
      : '';
  return {
    improvedText: guarded.text,
    notes: `${res.notes}${removedNote}`,
    engine: 'gemini',
    model: modelUsed,
    notice: noticeForGeminiAttempt({ fellBack, retries }),
  };
}

export async function clientGenerateLetter(
  content: ResumeContent,
  job: Pick<JobInput, 'title' | 'company' | 'description' | 'language'>,
  tone: CoverLetter['tone'],
  aiSettings: AiSettings,
): Promise<Omit<CoverLetter, 'id' | 'createdAt'>> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return generateCoverLetterLocally(content, job, tone);
  }
  const schema = {
    type: 'object',
    properties: {
      subject: { type: 'string' },
      body: { type: 'string' },
    },
    required: ['subject', 'body'],
  };
  let res: { subject: string; body: string };
  let modelUsed: GeminiModelId = aiSettings.model;
  let fellBack = false;
  let retries = 0;
  try {
    const call = await callBrowserGeminiJson<{ subject: string; body: string }>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Escreva uma carta de apresentação autêntica e concisa (3 a 4 parágrafos) conectando experiências reais do candidato à vaga. REGRAS INVIOLÁVEIS: use SÓ as experiências, habilidades e formação do currículo enviado e os dados da vaga (cargo e empresa). Nunca invente empresas, cargos, habilidades, números ou resultados. Cada frase sobre o candidato precisa ter base no currículo. Nunca suba o nível dele (não chame um aprendiz/estagiário de especialista nem afirme liderança que ele não tem). Escreva em português correto e natural, com fraseado profissional e coerente, sem repetições e sem frases genéricas vazias. Assine com "[Seu Nome]".',
      prompt: `Idioma: ${job.language}. Tom: ${tone}. Cargo: ${job.title}. Empresa: ${job.company}.\nVaga: ${job.description.slice(0, 6000)}\nExperiências/Habilidades: ${JSON.stringify({ summary: content.summary, experiences: content.experiences.slice(0, 3), skills: content.skills.slice(0, 12) })}`,
      schema,
    });
    res = call.value;
    modelUsed = call.modelUsed;
    fellBack = call.fellBack;
    retries = call.retries;
  } catch (error) {
    // Chave pessoal recusada no navegador direto (sem servidor por
    // perto): o erro cru em inglês vira a mensagem em português que
    // diz o que fazer — nunca trava com texto técnico.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    if (isGeminiRetryableError(error)) {
      const local = generateCoverLetterLocally(content, job, tone);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }
  // Guarda: frases com fatos sem relação com a vaga, empresa inventada
  // ou métrica inventada saem. Sem corpo válido, cai para a carta
  // local (que só usa fatos reais do currículo).
  const guarded = sanitizeGeneratedText({
    original: `${content.summary} ${content.objective} ${job.description}`.trim(),
    generated: res.body,
    goalText: job.title,
    content,
    allowedPhrases: [job.title, job.company],
  });
  if (!guarded.text.trim()) {
    const local = generateCoverLetterLocally(content, job, tone);
    return { ...local, engine: 'gemini', model: modelUsed };
  }
  return {
    jobTitle: job.title,
    company: job.company,
    tone,
    subject: res.subject,
    body: guarded.text,
    engine: 'gemini',
    model: modelUsed,
    notice: noticeForGeminiAttempt({ fellBack, retries }),
  };
}

// ---------------------------------------------------------------------------
// Treino para entrevista (Gemini no navegador quando há chave; senão o
// gerador local — que já monta perguntas ancoradas na vaga e no currículo).
// ---------------------------------------------------------------------------

export async function clientGenerateInterviewPrep(
  job: InterviewJobInput,
  content: ResumeContent,
  aiSettings: AiSettings,
): Promise<InterviewPrep> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return generateInterviewPrepLocal(job, content);
  }
  const schema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            category: { type: 'string' },
            question: { type: 'string' },
            hint: { type: 'string' },
          },
          required: ['category', 'question', 'hint'],
        },
      },
      tips: { type: 'array', items: { type: 'string' } },
      candidateQuestions: { type: 'array', items: { type: 'string' } },
    },
    required: ['questions', 'tips', 'candidateQuestions'],
  };
  try {
    const { value: res } = await callBrowserGeminiJson<{
      questions: unknown;
      tips: unknown;
      candidateQuestions: unknown;
    }>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Você prepara candidatos para entrevistas em português. Use SÓ os fatos da vaga e do currículo fornecidos — nunca invente dados sobre a empresa nem experiências do candidato.',
      prompt: buildInterviewGeminiPrompt(job, content),
      schema,
    });
    return sanitizeInterviewPrep(res, job, content);
  } catch {
    // Gemini falhou ou devolveu algo inválido: o treino local garante
    // que o usuário nunca fica sem treino.
    return generateInterviewPrepLocal(job, content);
  }
}

export async function clientEvaluateInterviewAnswer(
  question: InterviewQuestion,
  answer: string,
  job: InterviewJobInput,
  aiSettings: AiSettings,
): Promise<InterviewFeedback & { engine: 'local' | 'gemini' }> {
  const apiKey = aiSettings.apiKey.trim();
  if (!apiKey) {
    return { ...evaluateAnswerLocally(question, answer, job), engine: 'local' };
  }
  const schema = {
    type: 'object',
    properties: {
      score: { type: 'number' },
      strengths: { type: 'array', items: { type: 'string' } },
      improvements: { type: 'array', items: { type: 'string' } },
      modelOutline: { type: 'string' },
    },
    required: ['score', 'strengths', 'improvements', 'modelOutline'],
  };
  try {
    const { value: res } = await callBrowserGeminiJson<{
      score: number;
      strengths: string[];
      improvements: string[];
      modelOutline: string;
    }>({
      apiKey,
      model: aiSettings.model,
      systemInstruction:
        'Você avalia respostas de treino de entrevista em português: seja direto e útil. Nota de 0 a 100. Nunca invente fatos sobre o candidato; avalie só a resposta dada.',
      prompt: `Pergunta da entrevista: ${question.question}\nDica dada ao candidato: ${question.hint}\nVaga: ${job.title} — ${job.company}\nResposta do candidato:\n${answer.slice(0, 3000)}`,
      schema,
    });
    const score = Math.max(
      0,
      Math.min(100, Math.round(Number(res.score) || 0)),
    );
    return {
      score,
      strengths: (res.strengths ?? []).filter(Boolean).slice(0, 3),
      improvements: (res.improvements ?? []).filter(Boolean).slice(0, 3),
      modelOutline: String(res.modelOutline ?? '').trim(),
      engine: 'gemini',
    };
  } catch {
    return { ...evaluateAnswerLocally(question, answer, job), engine: 'local' };
  }
}

async function fetchRemotarBrowser(query: string): Promise<ExternalJob[]> {
  const res = await fetch(
    `https://api.remotar.com.br/jobs?search=${encodeURIComponent(query)}&limit=8`,
    { signal: AbortSignal.timeout(7000) },
  );
  if (!res.ok) throw new Error(`Remotar HTTP ${res.status}`);
  type RemotarItem = {
    id: number | string;
    title?: string;
    subtitle?: string;
    description?: string;
    companyDisplayName?: string | null;
    company?: { name?: string | null } | null;
    city?: string | null;
    state?: string | null;
    salary?: string | number | null;
    externalLink?: string | null;
    createdAt?: string | null;
  };
  const json = (await res.json()) as { data?: RemotarItem[] };
  return (json.data ?? []).slice(0, 8).map((item) => {
    const cleanDesc = stripHtmlToText(
      [item.subtitle, item.description].filter(Boolean).join('\n\n'),
    );
    return {
      id: `remotar-${item.id}`,
      source: 'remotar',
      sourceLabel: 'Remotar',
      title: item.title || 'Vaga Remota',
      company:
        item.companyDisplayName || item.company?.name || 'Empresa no Remotar',
      location:
        [item.city, item.state].filter(Boolean).join(', ') || 'Remoto · Brasil',
      workMode: 'Remoto',
      url: item.externalLink || `https://remotar.com.br/job/${item.id}`,
      publishedAt: item.createdAt?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      ...enrichJobInfo(
        item.title || 'Vaga Remota',
        cleanDesc,
        formatSalaryValue(item.salary),
      ),
    };
  });
}

async function fetchGitHubJobsBrowser(query: string): Promise<ExternalJob[]> {
  const q = `${query} repo:frontendbr/vagas repo:backend-br/vagas repo:react-brasil/vagas repo:uxbrasil/vagas state:open`;
  const res = await fetch(
    `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&sort=created&order=desc&per_page=8`,
    { signal: AbortSignal.timeout(7000) },
  );
  if (!res.ok) throw new Error(`GitHub Vagas HTTP ${res.status}`);
  type GhIssue = {
    id: number;
    title: string;
    body?: string | null;
    html_url: string;
    repository_url: string;
    created_at?: string;
  };
  const json = (await res.json()) as { items?: GhIssue[] };
  return (json.items ?? []).map((issue) => {
    const repoSlug = issue.repository_url.split('/').slice(-2).join('/');
    const body = stripHtmlToText(issue.body ?? '').slice(0, 3000);
    const locMatch = issue.title.match(/\[([^\]]+)\]/);
    const companyMatch = issue.title.match(/@\s*([^\s|\-–\]]+)/);
    return {
      id: `gh-${issue.id}`,
      source: 'web',
      sourceLabel: 'GitHub Vagas BR',
      title: issue.title,
      company: companyMatch?.[1] || repoSlug,
      location: locMatch?.[1] || 'Brasil',
      workMode: normalizeWorkMode('', `${issue.title} ${body}`),
      url: issue.html_url,
      publishedAt: issue.created_at?.slice(0, 10),
      description: body || issue.title,
      hasFullDescription: body.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      ...enrichJobInfo(issue.title, body),
    };
  });
}

async function fetchRemotiveBrowser(query: string): Promise<ExternalJob[]> {
  const res = await fetch(
    `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=6`,
    { signal: AbortSignal.timeout(7000) },
  );
  if (!res.ok) throw new Error(`Remotive HTTP ${res.status}`);
  type RemotiveItem = {
    id: number | string;
    title?: string;
    company_name?: string;
    candidate_required_location?: string;
    url?: string;
    publication_date?: string;
    description?: string;
    salary_min?: number | null;
    salary_max?: number | null;
  };
  const json = (await res.json()) as { jobs?: RemotiveItem[] };
  return (json.jobs ?? []).slice(0, 6).map((item) => {
    const cleanDesc = stripHtmlToText(item.description ?? '');
    return {
      id: `remotive-${item.id}`,
      source: 'remotive',
      sourceLabel: 'Remotive',
      title: item.title || 'Remote Job',
      company: item.company_name || 'Empresa Internacional',
      location: item.candidate_required_location || 'Remote',
      workMode: 'Remoto',
      url: item.url || 'https://remotive.com',
      publishedAt: item.publication_date?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      ...enrichJobInfo(
        item.title || 'Remote Job',
        cleanDesc,
        item.salary_min
          ? item.salary_max && item.salary_max !== item.salary_min
            ? `US$ ${item.salary_min} – US$ ${item.salary_max}`
            : `US$ ${item.salary_min}`
          : undefined,
      ),
    };
  });
}

async function fetchJobicyBrowser(): Promise<ExternalJob[]> {
  const res = await fetch(
    'https://jobicy.com/api/v2/remote-jobs?count=6',
    { signal: AbortSignal.timeout(7000) },
  );
  if (!res.ok) throw new Error(`Jobicy HTTP ${res.status}`);
  type JobicyItem = {
    id: number | string;
    jobTitle?: string;
    companyName?: string;
    jobGeo?: string;
    jobSalary?: string | number | null;
    url?: string;
    pubDate?: string;
    jobDescription?: string;
  };
  const json = (await res.json()) as { jobs?: JobicyItem[] };
  return (json.jobs ?? []).slice(0, 6).map((item) => {
    const cleanDesc = stripHtmlToText(item.jobDescription ?? '');
    return {
      id: `jobicy-${item.id}`,
      source: 'web',
      sourceLabel: 'Jobicy',
      title: item.jobTitle || 'Remote Opportunity',
      company: item.companyName || 'Global Company',
      location: item.jobGeo || 'Remote',
      workMode: 'Remoto',
      url: item.url || 'https://jobicy.com',
      publishedAt: item.pubDate?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      ...enrichJobInfo(
        item.jobTitle || 'Remote Opportunity',
        cleanDesc,
        formatSalaryValue(item.jobSalary),
      ),
    };
  });
}

async function searchPortalsViaBrowserGemini(
  apiKey: string,
  model: GeminiModelId,
  query: string,
  location: string,
): Promise<ExternalJob[]> {
  const locText = location.trim() || 'Brasil';
  // Resiliência: tenta de novo com espera e troca para o Flash-Lite se o
  // modelo escolhido estiver sobrecarregado. Se falhar de vez, o erro
  // final é em português — a nota da fonte na tela nunca mostra o texto
  // cru em inglês do Google.
  let interaction;
  try {
    ({ value: interaction } = await callWithGeminiResilience(
      (tryModel) => {
        const ai = new GoogleGenAI({ apiKey });
        return ai.interactions.create({
          model: tryModel,
          store: false,
          tools: [{ type: 'google_search' }],
          system_instruction:
            'Você pesquisa vagas reais abertas no Brasil usando Google Search em Gupy, LinkedIn, Indeed Brasil e CIEE. Nunca invente URLs. Retorne somente um array JSON válido.',
          input: `Pesquise até 8 vagas reais abertas recentemente para "${query}" em "${locText}" nos portais Gupy, LinkedIn, Indeed Brasil (br.indeed.com) e CIEE.
Responda APENAS com JSON array neste formato:
[{"title":"...","company":"...","location":"...","portal":"gupy"|"linkedin"|"indeed"|"ciee","workMode":"Remoto"|"Híbrido"|"Presencial"|"","salary":"R$ 2.000 ou R$ 2.000 – R$ 3.000 quando a vaga informar o valor, ou vazio quando não informar","summary":"Resumo dos requisitos","url":"https://..."}]`,
        });
      },
      { model },
    ));
  } catch (error) {
    if (
      error instanceof GeminiOverloadError ||
      (error instanceof Error && error.message === GEMINI_QUOTA_MESSAGE)
    ) {
      throw error;
    }
    // Chave pessoal recusada na busca via navegador: a nota da fonte
    // mostra a mensagem em português com a ação certa, não a genérica.
    if (isGeminiAuthError(error)) {
      throw new Error(
        describeGeminiError(error, {
          keySource: 'personal',
          serverKeyAvailable: false,
        }).message,
      );
    }
    throw new Error(GEMINI_GENERIC_MESSAGE);
  }

  const raw = interaction.output_text ?? '';
  const arrMatch = stripMarkdownFences(raw).match(/\[[\s\S]*\]/);
  if (!arrMatch) return [];

  const parsed = JSON.parse(arrMatch[0]) as Array<{
    title?: string;
    company?: string;
    location?: string;
    portal?: JobSource;
    workMode?: string;
    salary?: string;
    summary?: string;
    url?: string;
  }>;

  const labelMap: Record<string, string> = {
    gupy: 'Gupy',
    linkedin: 'LinkedIn',
    indeed: 'Indeed',
    ciee: 'CIEE',
  };

  return parsed
    .filter((row) => row.title && row.url && /^https:\/\//i.test(row.url))
    .map((row, idx) => {
      const source: JobSource =
        row.portal && labelMap[row.portal] ? row.portal : 'web';
      return {
        id: `${source}-web-${Date.now()}-${idx}`,
        source,
        sourceLabel: labelMap[source] || 'Web',
        title: row.title!.trim(),
        company: row.company?.trim() || 'Empresa contratante',
        location: row.location?.trim() || locText,
        workMode: normalizeWorkMode(row.workMode, row.summary),
        url: row.url!.trim(),
        description: row.summary?.trim() || row.title!.trim(),
        hasFullDescription: false,
        matchScore: 0,
        matchedKeywords: [],
        ...enrichJobInfo(
          row.title!.trim(),
          row.summary ?? '',
          extractSalary(row.salary ?? '') || undefined,
        ),
      };
    });
}

function buildPortalLinks(query: string, location: string): PortalQuickLink[] {
  const q = query.trim();
  const loc = location.trim() || 'Brasil';
  return [
    {
      source: 'indeed',
      label: 'Indeed Brasil',
      url: `https://br.indeed.com/jobs?q=${encodeURIComponent(q)}&l=${encodeURIComponent(loc)}`,
      note: 'Abrir busca direta filtrada no Indeed',
    },
    {
      source: 'ciee',
      label: 'CIEE',
      url: 'https://portal.ciee.org.br/quero-uma-vaga/',
      note: 'Portal oficial de estágios e aprendiz CIEE',
    },
    {
      source: 'linkedin',
      label: 'LinkedIn',
      url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(q)}&location=${encodeURIComponent(loc)}`,
      note: 'Ver todas as vagas no LinkedIn',
    },
    {
      source: 'gupy',
      label: 'Gupy',
      url: `https://portal.gupy.io/job-search/term=${encodeURIComponent(q)}`,
      note: 'Ver todas as vagas na Gupy',
    },
  ];
}

export async function clientSearchJobs(
  params: {
    query: string;
    location: string;
    workMode?: ExternalJob['workMode'];
    resumeContent?: ResumeContent;
  },
  aiSettings: AiSettings,
): Promise<JobSearchResponse> {
  const cleanQuery = params.query.trim();
  const cleanLocation = params.location.trim() || 'Brasil';
  const apiKey = aiSettings.apiKey.trim();
  const isBrowse = cleanQuery.length === 0;

  const [remotarRes, githubRes, remotiveRes, jobicyRes, geminiSearchRes] =
    await Promise.allSettled([
      fetchRemotarBrowser(cleanQuery),
      fetchGitHubJobsBrowser(cleanQuery),
      fetchRemotiveBrowser(cleanQuery),
      fetchJobicyBrowser(),
      apiKey && !isBrowse
        ? searchPortalsViaBrowserGemini(
            apiKey,
            aiSettings.model,
            cleanQuery,
            cleanLocation,
          )
        : Promise.resolve<ExternalJob[]>([]),
    ]);

  const sources: JobSourceStatus[] = [];
  const buckets: ExternalJob[][] = [];

  const collect = (
    source: JobSource,
    label: string,
    settled: PromiseSettledResult<ExternalJob[]>,
  ) => {
    if (settled.status === 'fulfilled') {
      buckets.push(settled.value);
      sources.push({
        source,
        label,
        count: settled.value.length,
        status: 'ok',
      });
    } else {
      sources.push({
        source,
        label,
        count: 0,
        status: 'error',
        note:
          settled.reason instanceof Error
            ? settled.reason.message
            : 'Indisponível no momento',
      });
    }
  };

  collect('remotar', 'Remotar', remotarRes);
  collect('web', 'GitHub Vagas BR', githubRes);
  collect('remotive', 'Remotive', remotiveRes);
  collect('web', 'Jobicy', jobicyRes);

  if (!apiKey) {
    sources.push({
      source: 'indeed',
      label: 'Gupy / LinkedIn / Indeed / CIEE',
      count: 0,
      status: 'requires_gemini',
      note: 'No GitHub Pages, conecte sua chave Gemini para buscar via Google Search ou use os atalhos diretos.',
    });
  } else {
    collect('indeed', 'Portais via Gemini Search', geminiSearchRes);
  }

  const interleaved: ExternalJob[] = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const bucket of buckets) {
      if (bucket[i]) interleaved.push(bucket[i]);
    }
  }

  const scored = interleaved
    // A localidade digitada filtra as fontes públicas: vagas presenciais/
    // híbridas de outra cidade/UF saem; vagas remotas valem para qualquer lugar.
    .filter(
      (job) =>
        !params.workMode ||
        job.workMode === params.workMode,
    )
    .filter((job) =>
      locationMatchesForJob(job.location, job.workMode, cleanLocation),
    )
    .map((job) => {
      const { matchScore, matchedKeywords } = scoreJobMatch(
        `${job.title}\n${job.description}`,
        params.resumeContent,
      );
      return { ...job, matchScore, matchedKeywords };
    });

  if (isBrowse) {
    // Feed vazio: mais recentes primeiro, de todas as áreas.
    const publishedMs = (job: ExternalJob) =>
      job.publishedAt ? Date.parse(job.publishedAt) || 0 : 0;
    scored.sort(
      (a, b) => publishedMs(b) - publishedMs(a) || b.matchScore - a.matchScore,
    );
  } else if (scored.some((j) => j.matchScore > 0)) {
    scored.sort((a, b) => b.matchScore - a.matchScore);
  }

  // Contadores por fonte refletem as vagas após o filtro de localidade —
  // antes, somavam os retornos brutos de cada fonte, e o total não batia
  // com as vagas exibidas.
  const displayedBySource = new Map<string, number>();
  for (const job of scored) {
    const key = `${job.source}|${job.sourceLabel}`;
    displayedBySource.set(key, (displayedBySource.get(key) ?? 0) + 1);
  }
  const finalSources: JobSourceStatus[] = sources.map((src) => {
    if (src.status === 'requires_gemini') return src;
    if (src.label.includes('Gemini Search')) {
      let total = 0;
      for (const [key, count] of displayedBySource) {
        if (
          key.startsWith('gupy|') ||
          key.startsWith('linkedin|') ||
          key.startsWith('indeed|') ||
          key.startsWith('ciee|')
        ) {
          total += count;
        }
      }
      return { ...src, count: total };
    }
    return {
      ...src,
      count: displayedBySource.get(`${src.source}|${src.label}`) ?? 0,
    };
  });

  return {
    query: cleanQuery,
    location: cleanLocation,
    jobs: scored,
    sources: finalSources,
    portalLinks: buildPortalLinks(cleanQuery, cleanLocation),
    searchedAt: new Date().toISOString(),
  };
}
