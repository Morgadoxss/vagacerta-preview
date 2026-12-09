import { GoogleGenAI } from '@google/genai';
import { sanitizeAdaptedContent, scoreJobMatch } from './localEngine.js';
import { sanitizeParsedContact } from '../shared/contactUtils.js';
import { normalizeExperiences } from '../shared/experienceUtils.js';
import { describeResumeFacts } from '../shared/resumeFacts.js';
import {
  AdaptedResumeResult,
  ContactInfo,
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  GeminiModelId,
  ImproveSection,
  JobInput,
  ResumeAnalysis,
  ResumeContent,
} from '../shared/types.js';
import {
  lengthGuidance,
  type TextLength,
} from '../shared/textLength.js';

const ALLOWED_MODELS = new Set<GeminiModelId>([
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
]);

export function resolveModel(requested?: string): GeminiModelId {
  if (requested && ALLOWED_MODELS.has(requested as GeminiModelId)) {
    return requested as GeminiModelId;
  }
  const envModel = process.env.GEMINI_MODEL;
  if (envModel && ALLOWED_MODELS.has(envModel as GeminiModelId)) {
    return envModel as GeminiModelId;
  }
  return 'gemini-4-hydrogen';
}

function stripMarkdownFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

async function callGeminiJson<T>({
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

export async function testGeminiKey(
  apiKey: string,
  model: GeminiModelId,
): Promise<{ valid: boolean; model: GeminiModelId }> {
  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model,
    input: 'Responda apenas com a palavra OK.',
    store: false,
    generation_config: {
      max_output_tokens: 512,
    },
  });

  if (!interaction.output_text && interaction.status !== 'completed') {
    throw new Error('Não foi possível confirmar resposta do modelo Gemini.');
  }
  return { valid: true, model };
}

export async function parseResumeWithGemini(
  apiKey: string,
  model: GeminiModelId,
  rawText: string,
): Promise<{
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'gemini';
  model: string;
}> {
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

  const parsed = await callGeminiJson<RawParsed>({
    apiKey,
    model,
    systemInstruction:
      'Você é um especialista em recrutamento e extração estruturada de currículos em português. REGRAS INVIOLÁVEIS: extraia APENAS fatos presentes no texto enviado. NUNCA invente, altere ou adivinhe nome, e-mail, telefone, endereço, idade/data de nascimento, escolaridade, empresas, cargos, datas ou habilidades. Se um campo não estiver no texto, deixe a string vazia (ou o array vazio) — nunca preencha com dado inventado. "Objetivo" é a seção de objetivo/vaga desejada do candidato: copie o texto declarado, sem reescrevê-lo para outra área. O nome (fullName) é o nome próprio no cabeçalho; nunca use rótulos como "Idade" ou "Perfil", nem dados pessoais (idade, estado civil, nacionalidade) como nome ou cargo. E-mail só existe com @ e domínio: um fragmento sem @ NÃO é e-mail e deve ficar vazio. Cada empresa é um item SEPARADO em experiences: se o texto traz "Empresa – Cargo" (com hífen ou travessão), isso é uma experiência nova, com seus próprios tópicos. NUNCA coloque o nome de uma empresa dentro dos bullets de outra experiência, nem junte duas empresas num item só.',
    prompt: `Organize o texto abaixo em JSON estruturado de currículo:\n\n${rawText.slice(0, 18000)}`,
    schema,
  });

  const now = Date.now();
  return {
    // E-mail sem @ é descartado aqui também (o modelo às vezes devolve
    // um fragmento de usuário como e-mail).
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
    engine: 'gemini',
    model,
  };
}

export async function analyzeResumeWithGemini(
  apiKey: string,
  model: GeminiModelId,
  content: ResumeContent,
): Promise<ResumeAnalysis> {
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
              enum: ['summary', 'experiences', 'skills', 'education', 'languages', 'certifications', 'geral'],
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
    required: ['overallScore', 'subScores', 'strengths', 'suggestions', 'summaryFeedback'],
  };

  type RawAnalysis = Omit<ResumeAnalysis, 'engine' | 'model' | 'analyzedAt' | 'suggestions'> & {
    suggestions: Array<{
      section: ResumeAnalysis['suggestions'][number]['section'];
      title: string;
      reason: string;
      actionText: string;
    }>;
  };

  // Privacidade: envia somente content (sem dados de contato pessoais)
  const result = await callGeminiJson<RawAnalysis>({
    apiKey,
    model,
    systemInstruction:
      'Você é um consultor sênior de carreira e especialista em sistemas ATS (Applicant Tracking Systems) no Brasil. Avalie o currículo de forma honesta, construtiva e prática em português do Brasil. Atribua notas de 0 a 100.',
    prompt: `Analise o conteúdo de currículo abaixo (sem dados pessoais de contato) e devolva pontuação ATS, pontos fortes e sugestões acionáveis:\n\n${JSON.stringify(content)}`,
    schema,
  });

  return {
    overallScore: Math.max(0, Math.min(100, result.overallScore)),
    subScores: {
      keywords: Math.max(0, Math.min(100, result.subScores.keywords)),
      structure: Math.max(0, Math.min(100, result.subScores.structure)),
      clarity: Math.max(0, Math.min(100, result.subScores.clarity)),
    },
    strengths: result.strengths,
    suggestions: result.suggestions.map((s, idx) => ({
      ...s,
      id: `sug-${Date.now()}-${idx}`,
    })),
    summaryFeedback: result.summaryFeedback,
    engine: 'gemini',
    model,
    analyzedAt: new Date().toISOString(),
  };
}

export async function adaptResumeWithGemini(
  apiKey: string,
  model: GeminiModelId,
  content: ResumeContent,
  job: JobInput,
): Promise<Omit<AdaptedResumeResult, 'id' | 'createdAt'>> {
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

  const result = await callGeminiJson<RawAdapted>({
    apiKey,
    model,
    systemInstruction: `Você é um estrategista de carreira e otimizador de currículos para sistemas ATS.
REGRAS INVIOLÁVEIS:
1. NUNCA invente, altere ou adivinhe nome, e-mail, telefone, endereço, idade, empregos, empresas, cargos, diplomas, certificações, datas, números ou tecnologias que o candidato não tenha no currículo original. Se faltar dado para uma seção, deixe-a vazia — nunca crie uma persona (nunca transforme o candidato num estudante de 15 anos em busca do primeiro emprego, nunca mude o sobrenome dele).
2. Mantenha o objetivo declarado do candidato EXATAMENTE como está — adaptar para outra vaga não muda o que ele quer. Mantenha os mesmos IDs e empresas/cargos/datas das experiências originais, apenas reordenando e reescrevendo o resumo e os bullets para destacar o que é mais relevante para a vaga no idioma solicitado (${job.language}) e no tom (${job.tone}). Cada empresa continua sendo um item SEPARADO em tailoredExperiences, com seus próprios bullets — nunca junte duas empresas num item só nem coloque o nome de uma empresa dentro dos bullets de outra.
3. Coloque em matchedKeywords os termos da vaga que já existem no currículo e em missingKeywords os requisitos da vaga que o candidato ainda não demonstrou (sem adicioná-los falsamente ao currículo). Em tailoredSkills, use SOMENTE habilidades que já existem no currículo original, apenas reordenadas.
4. Escreva changesSummary e interviewTips sempre em português do Brasil.`,
    prompt: `VAGA ALVO:
Cargo: ${job.title}
Empresa: ${job.company}
Modalidade: ${job.workMode || 'Não informada'}
Idioma desejado do currículo: ${job.language}
Tom desejado: ${job.tone}
Descrição da vaga:
${job.description.trim() ? job.description.slice(0, 12000) : `(Não informada — adapte com base nas boas práticas e requisitos típicos para o cargo "${job.title}".)`}

CURRÍCULO BASE DO CANDIDATO (sem dados pessoais):
${JSON.stringify(content)}`,
    schema,
  });

  // "Antes" unificado com o card da vaga: mesmo cálculo (scoreJobMatch)
  // usado na busca, para o número ser igual nos dois lugares.
  const beforeScore = scoreJobMatch(
    `${job.title}\n${job.description}`,
    content,
  ).matchScore;
  const afterScore = Math.max(beforeScore, Math.min(100, result.afterScore));

  return {
    job,
    // Defesa em profundidade contra invenção do modelo (ver
    // sanitizeAdaptedContent): cargos/empresas/datas do original.
    tailoredContent: sanitizeAdaptedContent(content, result),
    beforeScore,
    afterScore,
    subScores: result.subScores,
    matchedKeywords: result.matchedKeywords,
    missingKeywords: result.missingKeywords,
    changesSummary: result.changesSummary,
    interviewTips: result.interviewTips,
    engine: 'gemini',
    model,
  };
}

export async function improveSectionWithGemini(
  apiKey: string,
  model: GeminiModelId,
  section: ImproveSection,
  text: string,
  instruction?: string,
  length?: TextLength,
  content?: ResumeContent,
): Promise<{ improvedText: string; notes: string; engine: 'gemini'; model: string }> {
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
  // O objetivo é o que o candidato declarou que quer: a IA só melhora
  // a clareza, sem mudar a área, o cargo ou o nível desejado e sem
  // inventar qualificações, empresas ou vagas.
  const objectiveRule =
    section === 'objective'
      ? ' Regra do objetivo: preserve exatamente a área, o cargo e o nível que o candidato declarou (ex.: estágio, jovem aprendiz, CLT); melhore só a clareza e a redação. Nunca troque a vaga desejada nem acrescente qualificações, empresas ou experiências.'
      : '';
  const sizeRule = length ? ` ${lengthGuidance(length)}` : '';
  // Contexto do currículo: o modelo só pode expandir com estes fatos
  // reais. Sem ele, não teria de onde crescer o texto sem inventar.
  const facts =
    content && section !== 'bullets' ? describeResumeFacts(content) : '';
  const contextRule = facts
    ? `\nContexto do currículo (fatos reais — use APENAS estes fatos se precisar expandir o texto para o tamanho pedido; não invente outros. Se não houver fatos suficientes, devolva no tamanho possível e diga isso na nota):\n${facts}`
    : '';

  const res = await callGeminiJson<{ improvedText: string; notes: string }>({
    apiKey,
    model,
    systemInstruction:
      'Você aprimora textos de currículo em português com verbos de ação, clareza e foco em resultados, sem inventar fatos ou métricas inexistentes. Para bullets, retorne um tópico por linha sem marcadores.',
    prompt: `Seção: ${sectionLabel}
Instrução extra: ${instruction || 'Melhorar impacto, concisão e leitura por recrutadores/ATS'}${objectiveRule}${sizeRule}${contextRule}
Texto original:
${text}`,
    schema,
  });

  return {
    ...res,
    engine: 'gemini',
    model,
  };
}

export async function generateLetterWithGemini(
  apiKey: string,
  model: GeminiModelId,
  content: ResumeContent,
  job: Pick<JobInput, 'title' | 'company' | 'description' | 'language'>,
  tone: CoverLetter['tone'],
): Promise<Omit<CoverLetter, 'id' | 'createdAt'>> {
  const schema = {
    type: 'object',
    properties: {
      subject: { type: 'string' },
      body: { type: 'string' },
    },
    required: ['subject', 'body'],
  };

  const res = await callGeminiJson<{ subject: string; body: string }>({
    apiKey,
    model,
    systemInstruction:
      'Você escreve cartas de apresentação autênticas, humanas e concisas (3 a 4 parágrafos), conectando experiências reais do candidato à vaga sem clichês nem invenções. Finalize com "[Seu Nome]" na assinatura.',
    prompt: `Escreva uma carta de apresentação no idioma ${job.language} com tom "${tone}".
Cargo: ${job.title}
Empresa: ${job.company}
Descrição da vaga: ${job.description.slice(0, 6000)}
Experiência e habilidades do candidato (sem dados pessoais): ${JSON.stringify({
      objective: content.objective,
      summary: content.summary,
      experiences: content.experiences.slice(0, 3),
      skills: content.skills.slice(0, 12),
    })}`,
    schema,
  });

  return {
    jobTitle: job.title,
    company: job.company,
    tone,
    subject: res.subject,
    body: res.body,
    engine: 'gemini',
    model,
  };
}
