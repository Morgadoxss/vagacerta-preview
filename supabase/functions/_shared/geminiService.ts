/**
 * Operações de IA do VagaCerta nas Edge Functions.
 *
 * Mesmos prompts, schemas e guardas de qualidade do servidor antigo
 * (server/geminiService.ts): a IA nunca inventa dados, identifica cada
 * empresa separadamente e o contato sai rotulado — as regras estão nos
 * prompts e nas sanitizações abaixo, não enfraquecer. A única troca é
 * o transporte: fetch direto na REST do Gemini (geminiRest.ts) em vez
 * do SDK, que é pensado para Node/navegador.
 */
import { createGeminiInteraction } from './geminiRest.ts';
import { envValue } from './env.ts';
import {
  adaptResumeLocally,
  analyzeResumeLocally,
  generateCoverLetterLocally,
  improveSectionLocally,
  parseResumeLocally,
  sanitizeAdaptedOutput,
  scoreJobMatch,
} from './localEngine.ts';
import { sanitizeParsedContact } from './contactUtils.ts';
import { normalizeExperiences } from './experienceUtils.ts';
import {
  sanitizeAnalysisFeedback,
  sanitizeGeneratedText,
  sanitizeParsedAgainstSource,
} from './relevance.ts';
import { describeResumeFacts } from './resumeFacts.ts';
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
} from './types.ts';
import {
  GEMINI_LOCAL_FALLBACK_NOTICE,
  callWithGeminiResilience,
  isGeminiRetryableError,
  noticeForGeminiAttempt,
} from './geminiResilience.ts';
import {
  lengthGuidance,
  type TextLength,
} from './textLength.ts';

const ALLOWED_MODELS = new Set<GeminiModelId>([
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
]);

export function resolveModel(requested?: string): GeminiModelId {
  if (requested && ALLOWED_MODELS.has(requested as GeminiModelId)) {
    return requested as GeminiModelId;
  }
  const envModel = envValue('GEMINI_MODEL');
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

async function callGeminiJsonOnce<T>({
  apiKey,
  model,
  systemInstruction,
  prompt,
  schema,
  timeoutMs,
}: {
  apiKey: string;
  model: GeminiModelId;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  timeoutMs: number;
}): Promise<T> {
  // Fetch direto na REST do Gemini (sem SDK): mesmo corpo que o SDK
  // mandava — prompts e schemas idênticos aos do servidor antigo.
  const interaction = await createGeminiInteraction({
    apiKey,
    model,
    systemInstruction,
    input: prompt,
    schema,
    timeoutMs,
  });
  const text = interaction.outputText;
  if (!text) {
    throw new Error('A resposta da IA veio vazia.');
  }
  return JSON.parse(stripMarkdownFences(text)) as T;
}

/**
 * Chamada ao Gemini com resiliência: tenta de novo com espera quando o
 * Google devolve 503/429 e, se o modelo escolhido continuar recusando,
 * tenta o Flash-Lite antes de desistir. Devolve também qual modelo
 * respondeu e se houve retentativa, para o aviso honesto ao usuário.
 *
 * Orçamento de tempo da Edge Function (150 s de parede no plano
 * gratuito): no máximo 2 tentativas por modelo, com teto total de
 * ~115 s — o restante é margem para responder. Esperar o Gemini é
 * rede, não consome o teto de CPU.
 */
const GEMINI_TOTAL_BUDGET_MS = 115_000;

async function callGeminiJson<T>(args: {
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
  const startedAt = Date.now();
  return callWithGeminiResilience(
    (model) => {
      const remaining = GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (remaining < 5_000) {
        throw new Error('503 Gemini sem tempo restante nesta chamada.');
      }
      return callGeminiJsonOnce({
        ...args,
        model,
        timeoutMs: Math.min(60_000, remaining),
      });
    },
    { model: args.model, attemptsPerModel: 2, backoffMs: [2000] },
  );
}

export async function testGeminiKey(
  apiKey: string,
  model: GeminiModelId,
): Promise<{ valid: boolean; model: GeminiModelId }> {
  // O teste também tenta de novo (e troca de modelo) quando o Google
  // está sobrecarregado — um 503 no teste não significa chave inválida.
  const { modelUsed } = await callWithGeminiResilience(
    async (tryModel) => {
      const interaction = await createGeminiInteraction({
        apiKey,
        model: tryModel,
        input: 'Responda apenas com a palavra OK.',
        maxOutputTokens: 512,
        timeoutMs: 20_000,
      });
      if (!interaction.outputText && interaction.status !== 'completed') {
        throw new Error('Não foi possível confirmar resposta do modelo Gemini.');
      }
      return interaction;
    },
    { model, attemptsPerModel: 2, backoffMs: [2000] },
  );
  return { valid: true, model: modelUsed };
}

export async function parseResumeWithGemini(
  apiKey: string,
  model: GeminiModelId,
  rawText: string,
): Promise<{
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'gemini' | 'local';
  model?: string;
  notice?: string;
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
  let modelUsed: GeminiModelId = model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callGeminiJson<RawParsed>({
      apiKey,
      model,
      systemInstruction:
        'Você é um especialista em recrutamento e extração estruturada de currículos em português. REGRAS INVIOLÁVEIS: extraia APENAS fatos presentes no texto enviado. NUNCA invente, altere ou adivinhe nome, e-mail, telefone, endereço, idade/data de nascimento, escolaridade, empresas, cargos, datas ou habilidades. Se um campo não estiver no texto, deixe a string vazia (ou o array vazio) — nunca preencha com dado inventado. "Objetivo" é a seção de objetivo/vaga desejada do candidato: copie o texto declarado, sem reescrevê-lo para outra área. O nome (fullName) é o nome próprio no cabeçalho; nunca use rótulos como "Idade" ou "Perfil", nem dados pessoais (idade, estado civil, nacionalidade) como nome ou cargo. E-mail só existe com @ e domínio: um fragmento sem @ NÃO é e-mail e deve ficar vazio. Cada empresa é um item SEPARADO em experiences: se o texto traz "Empresa – Cargo" (com hífen ou travessão), isso é uma experiência nova, com seus próprios tópicos. NUNCA coloque o nome de uma empresa dentro dos bullets de outra experiência, nem junte duas empresas num item só. Cada bullet é uma frase completa: nunca comece um bullet com "e" minúsculo nem parta uma frase no " e " — uma tarefa com " e " no meio fica num bullet só. Localização da experiência ("location"): preencha SOMENTE se o texto declarar explicitamente a cidade daquela empresa/vaga. Uma linha com só a cidade logo após o cabeçalho da vaga NÃO é a localização da empresa — geralmente é a cidade do candidato. NUNCA copie a cidade ou o endereço do candidato para a localização de uma empresa. Se o texto não declarar a localização da vaga, deixe vazio. Data de nascimento ("birthDate", formato AAAA-MM-DD): preencha SOMENTE se o texto declarar explicitamente a data de nascimento do candidato (ex.: "Data de nascimento: 06/02/2006"). Nunca calcule a partir da idade nem invente. Se não houver, deixe vazio.',
      prompt: `Organize o texto abaixo em JSON estruturado de currículo:\n\n${rawText.slice(0, 18000)}`,
      schema,
    });
    parsed = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
    if (isGeminiRetryableError(error)) {
      const local = parseResumeLocally(rawText);
      return { ...local, notice: GEMINI_LOCAL_FALLBACK_NOTICE };
    }
    throw error;
  }

  const now = Date.now();
  const built = {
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
  let result: RawAnalysis;
  let modelUsed: GeminiModelId = model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callGeminiJson<RawAnalysis>({
      apiKey,
      model,
      systemInstruction:
        'Você é um consultor sênior de carreira e especialista em sistemas ATS (Applicant Tracking Systems) no Brasil. Avalie o currículo de forma honesta, construtiva e prática em português do Brasil. Atribua notas de 0 a 100. Baseie cada ponto forte e cada sugestão APENAS no conteúdo enviado: nunca afirme que o candidato tem ou não tem algo que não dá para verificar no currículo; em caso de dúvida, formule a sugestão como algo a conferir, sem afirmar. Escreva em português correto e natural, sem frases genéricas vazias e sem repetições.',
      prompt: `Analise o conteúdo de currículo abaixo (sem dados pessoais de contato) e devolva pontuação ATS, pontos fortes e sugestões acionáveis:\n\n${JSON.stringify(content)}`,
      schema,
    });
    result = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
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

  let result: RawAdapted;
  let modelUsed: GeminiModelId = model;
  let fellBack = false;
  let retries = 0;
  try {
    const res = await callGeminiJson<RawAdapted>({
      apiKey,
      model,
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
Idioma desejado do currículo: ${job.language}
Tom desejado: ${job.tone}
Descrição da vaga:
${job.description.trim() ? job.description.slice(0, 12000) : `(Não informada — adapte com base nas boas práticas e requisitos típicos para o cargo "${job.title}".)`}

CURRÍCULO BASE DO CANDIDATO (sem dados pessoais):
${JSON.stringify(content)}`,
    schema,
  });
    result = res.value;
    modelUsed = res.modelUsed;
    fellBack = res.fellBack;
    retries = res.retries;
  } catch (error) {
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

export async function improveSectionWithGemini(
  apiKey: string,
  model: GeminiModelId,
  section: ImproveSection,
  text: string,
  instruction?: string,
  length?: TextLength,
  content?: ResumeContent,
): Promise<{ improvedText: string; notes: string; engine: 'gemini' | 'local'; model?: string; notice?: string }> {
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
  // a clareza, sem mudar a área, o cargo ou o nível desejado. Expandir
  // só vale com fatos DIRETAMENTE ligados ao objetivo declarado (mesma
  // área, mesmo nível) — fato de outra área sem relação não entra, e
  // afirmação de senioridade não entra para objetivo de entrada.
  const objectiveRule =
    section === 'objective'
      ? ' Regra do objetivo: preserve exatamente a área, o cargo e o nível que o candidato declarou (ex.: estágio, jovem aprendiz, CLT); melhore só a clareza e a redação. Nunca troque a vaga desejada. Se precisar crescer o texto para o tamanho pedido, use SÓ os fatos do contexto abaixo que forem diretamente relacionados ao objetivo declarado (mesma área e mesmo nível, e que apoiem o que ele quer): ignore fatos de outras áreas sem relação e qualquer fato que sugira um nível acima do declarado. Se nenhum fato for coerente, devolva o texto no tamanho possível e avise na nota — nunca complete com dados sem relação.'
      : '';
  // Resumo e tópicos: reescrever SÓ o que já está no texto, sem
  // acrescentar nada de fora. O resumo nunca cresce sozinho com fatos
  // do currículo (isso é uma opção explícita separada, com confirmação).
  const noAddRule =
    section !== 'objective'
      ? ' Regra de ouro: reescreva APENAS o texto original, com mais clareza e fluidez — não acrescente nenhuma informação nova (sem empresas, cargos, habilidades ou formação que não estejam no texto original). Se o texto for curto para o tamanho pedido, devolva-o no tamanho possível e avise na nota — nunca complete com outros dados.'
      : '';
  const sizeRule = length ? ` ${lengthGuidance(length)}` : '';
  // Contexto do currículo: só o objetivo recebe fatos (para a expansão
  // com relevância). Sem ele, o modelo não teria de onde crescer o
  // texto sem inventar — e resumo/tópicos nem devem crescer.
  const facts =
    content && section === 'objective' ? describeResumeFacts(content) : '';
  const contextRule = facts
    ? `\nContexto do currículo (fatos reais — use APENAS os fatos diretamente relacionados ao objetivo declarado; ignore os demais. Se não houver fato coerente, devolva no tamanho possível e diga isso na nota):\n${facts}`
    : '';

  let res: { improvedText: string; notes: string };
  let modelUsed: GeminiModelId = model;
  let fellBack = false;
  let retries = 0;
  try {
    const call = await callGeminiJson<{ improvedText: string; notes: string }>({
      apiKey,
      model,
      systemInstruction:
        'Você aprimora textos de currículo em português com verbos de ação, clareza e foco em resultados, sem inventar fatos ou métricas inexistentes. Para bullets, retorne um tópico por linha sem marcadores. Escreva em português correto e natural, com fraseado profissional e coerente do começo ao fim, sem repetição e sem frase genérica vazia.',
    prompt: `Seção: ${sectionLabel}
Instrução extra: ${instruction || 'Melhorar impacto, concisão e leitura por recrutadores/ATS'}${objectiveRule}${noAddRule}${sizeRule}${contextRule}
Texto original:
${text}`,
    schema,
  });
    res = call.value;
    modelUsed = call.modelUsed;
    fellBack = call.fellBack;
    retries = call.retries;
  } catch (error) {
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

  let res: { subject: string; body: string };
  let modelUsed: GeminiModelId = model;
  let fellBack = false;
  let retries = 0;
  try {
    const call = await callGeminiJson<{ subject: string; body: string }>({
      apiKey,
      model,
      systemInstruction:
        'Você escreve cartas de apresentação autênticas, humanas e concisas (3 a 4 parágrafos), conectando experiências reais do candidato à vaga sem clichês nem invenções. REGRAS INVIOLÁVEIS: use SÓ as experiências, habilidades e formação do currículo enviado e os dados da vaga (cargo e empresa). Nunca invente empresas, cargos, habilidades, números ou resultados. Cada frase sobre o candidato precisa ter base no currículo. Nunca suba o nível dele (não chame um aprendiz/estagiário de especialista nem afirme liderança que ele não tem). Escreva em português correto e natural, com fraseado profissional e coerente, sem repetições e sem frases genéricas vazias. Finalize com "[Seu Nome]" na assinatura.',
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
    res = call.value;
    modelUsed = call.modelUsed;
    fellBack = call.fellBack;
    retries = call.retries;
  } catch (error) {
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
