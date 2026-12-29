/**
 * Cópia adaptada de shared/experienceUtils.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Normalização das experiências (cada empresa separada).
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
import type { ExperienceItem, ResumeContent } from './types.ts';

/**
 * Separação de experiências por empresa — o importador e o adaptador
 * às vezes guardam TODAS as empresas dentro de um único item (ex.: o
 * cargo "B4B Imports – Assistente de Operações e dados" com os tópicos
 * da Sniper e da Nadir dentro, e os cabeçalhos "Sniper Segurança e
 * Serviços – Assistente Técnico" e "Nadir – Assistente Administrativo"
 * como tópicos comuns). Os renderizadores imprimem cada item como um
 * bloco, então a junção aparecia na prévia e no PDF.
 *
 * Causa raiz: o detector de cabeçalho do parser só reconhecia o
 * separador " - " (hífen) — e não " – " (travessão/en dash), " — ",
 * "·" ou "|" — e ignorava linhas que começavam com marcador de tópico.
 * A correção aqui é em duas camadas: detectar o cabeçalho de empresa
 * em qualquer um desses formatos (parse) e, como rede de segurança,
 * repartir de volta qualquer tópico que seja um cabeçalho de empresa
 * (normalização usada em importação, adaptação e exibição).
 */

export function normalizeExpText(value: string | undefined): string {
  return (value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Palavras que abrem um cargo ("Assistente administrativo", "Analista de RH"). */
export const ROLE_START_WORDS = new Set([
  'assistente', 'analista', 'auxiliar', 'tecnico', 'gerente',
  'coordenador', 'coordenadora', 'desenvolvedor', 'desenvolvedora',
  'engenheiro', 'engenheira', 'supervisor', 'supervisora', 'vendedor',
  'vendedora', 'atendente', 'operador', 'operadora', 'estagiario',
  'estagiaria', 'estagio', 'professor', 'professora', 'enfermeiro', 'enfermeira',
  'contador', 'contadora', 'advogado', 'advogada', 'administrador',
  'administradora', 'consultor', 'consultora', 'diretor', 'diretora',
  'lider', 'arquiteto', 'arquiteta', 'recepcionista', 'motorista',
  'cozinheiro', 'cozinheira', 'eletricista', 'mecanico', 'programador',
  'programadora', 'designer', 'jornalista', 'medico', 'psicologo',
  'fiscal', 'almoxarife', 'estoquista', 'caixa', 'balconista', 'zelador',
  'porteiro', 'seguranca', 'vigilante', 'inspetor', 'auditor',
  'secretario', 'secretaria', 'chefe', 'encarregado', 'mestre',
  'tecnologo',
]);

/**
 * "Empresa - Cargo" ou "Cargo - Empresa": devolve o cargo quando dá para
 * identificar qual lado é o cargo. Sem cargo identificável, devolve a linha.
 */
export function extractRoleFromHeaderLine(line: string): string {
  const segments = line
    .split(/\s*[|·]\s*|\s+[-–—]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return line;
  const firstWord = (s: string) =>
    normalizeExpText(s.split(/\s+/)[0] ?? '');
  if (ROLE_START_WORDS.has(firstWord(segments[1]))) return segments[1];
  if (ROLE_START_WORDS.has(firstWord(segments[0]))) return segments[0];
  return line;
}

/** Tira o marcador de tópico do início da linha ("● ", "- ", "* "…). */
export function stripBulletMarker(line: string): string {
  return line.replace(/^[•●\-*▪◦]\s*/, '').trim();
}

const HEADER_SEPARATOR = /\s*[|·]\s*|\s+[-–—]\s+/;

const HEADER_CONNECTORS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'para', 'com',
]);

/**
 * Nome de empresa tem as palavras de conteúdo com inicial maiúscula
 * ("Sniper Segurança e Serviços", "B4B Imports") — um tópico comum
 * como "Suporte técnico - atendimento ao cliente" falha aqui porque
 * "técnico"/"cliente" começam com minúscula.
 */
function companyNameIsTitleCase(company: string): boolean {
  const words = company.split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  return words.every((w) => {
    const norm = normalizeExpText(w);
    if (HEADER_CONNECTORS.has(norm)) return true;
    const first = w.charAt(0);
    return first === first.toUpperCase() && first !== first.toLowerCase();
  });
}

/**
 * "Sniper Segurança e Serviços – Assistente Técnico" → { company:
 * "Sniper Segurança e Serviços", role: "Assistente Técnico" }.
 * Também aceita "Cargo – Empresa" (devolve o cargo de qualquer lado).
 * Devolve null quando a linha não é um cabeçalho de empresa: longa
 * demais, frase corrida (termina com ponto, tem vírgulas demais),
 * nenhum dos lados começa com palavra de cargo, ou o lado da empresa
 * não tem cara de nome de empresa (palavras em minúscula).
 */
export function parseCompanyHeaderLine(
  line: string,
): { company: string; role: string } | null {
  const clean = stripBulletMarker(line).replace(/[.:;]\s*$/, '').trim();
  if (!clean || clean.length > 110) return null;
  if (/[.!?]\s*$/.test(line.trim())) return null;
  const segments = clean
    .split(HEADER_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return null;
  const [first, second] = segments;
  if (!first || !second) return null;
  // Cabeçalho tem no máximo ~10 palavras e nenhum lado muito longo.
  if (clean.split(/\s+/).length > 10) return null;
  if (first.length > 60 || second.length > 60) return null;
  // Frase corrida tem vírgula no meio do segmento — cabeçalho não.
  if (/,/.test(first) || /,/.test(second)) return null;
  const firstWord = (s: string) =>
    normalizeExpText(s.split(/\s+/)[0] ?? '');
  if (ROLE_START_WORDS.has(firstWord(second))) {
    return companyNameIsTitleCase(first)
      ? { company: first, role: second }
      : null;
  }
  if (ROLE_START_WORDS.has(firstWord(first))) {
    return companyNameIsTitleCase(second)
      ? { company: second, role: first }
      : null;
  }
  return null;
}

export function isCompanyHeaderLine(line: string): boolean {
  return parseCompanyHeaderLine(line) !== null;
}

function headerKey(company: string, role: string): string {
  return `${normalizeExpText(company)}|${normalizeExpText(role)}`;
}

/**
 * Reparte itens cujos tópicos escondem outras empresas: um tópico que é
 * um cabeçalho "Empresa – Cargo" abre um item novo, e os tópicos
 * seguintes pertencem a ele até o próximo cabeçalho. Também conserta o
 * caso em que o próprio campo role guarda o cabeçalho inteiro ("B4B
 * Imports – Assistente de Operações e dados" com company vazia).
 * Não inventa nada: datas e local ficam só no primeiro item; os itens
 * repartidos nascem sem data/local (nunca adivinhados).
 */
export function splitMergedExperiences(
  experiences: ExperienceItem[],
): ExperienceItem[] {
  const out: ExperienceItem[] = [];
  for (const exp of experiences) {
    let company = (exp.company || '').trim();
    let role = (exp.role || '').trim();
    if (!company && role) {
      const header = parseCompanyHeaderLine(role);
      if (header) {
        company = header.company;
        role = header.role;
      }
    }
    const base: ExperienceItem = { ...exp, company, role, bullets: [] };
    let current: ExperienceItem = base;
    let splitCount = 0;
    let hasContent = Boolean(company || role);
    const pushCurrent = () => {
      if (hasContent || current.bullets.length > 0) {
        out.push(current);
      }
    };
    for (const rawBullet of exp.bullets ?? []) {
      const bullet = (rawBullet || '').trim();
      if (!bullet) continue;
      const header = parseCompanyHeaderLine(bullet);
      if (header) {
        pushCurrent();
        splitCount += 1;
        current = {
          id: `${exp.id}-split-${splitCount}`,
          role: header.role,
          company: header.company,
          location: '',
          startDate: '',
          endDate: '',
          current: false,
          bullets: [],
        };
        hasContent = true;
        continue;
      }
      current.bullets.push(bullet);
      hasContent = hasContent || bullet.length > 0;
    }
    pushCurrent();
  }
  return out;
}

/**
 * Chave de ordenação cronológica: "MM/AAAA" ou "AAAA" viram mês absoluto;
 * sem data válida vai para o fim (Number.NEGATIVE_INFINITY).
 */
function startDateSortKey(value: string | undefined): number {
  const v = (value || '').trim();
  const monthYear = v.match(/^(\d{2})\/(\d{4})$/);
  if (monthYear) return Number(monthYear[2]) * 12 + Number(monthYear[1]);
  const yearOnly = v.match(/^(\d{4})$/);
  if (yearOnly) return Number(yearOnly[1]) * 12;
  return Number.NEGATIVE_INFINITY;
}

/**
 * Tópico que é uma lista de tarefas separadas por vírgula ("A, B, C, D"):
 * 3+ partes, cada uma com até 9 palavras e 60 caracteres, sem ". " interno
 * (só o ponto final) — vira tópicos separados. Frases corridas com vírgulas
 * ("Organização de documentos, armazenando adequadamente arquivos...")
 * não passam (partes longas demais) e ficam intactas.
 */
function splitTaskListBullet(bullet: string): string[] {
  const parts = bullet
    .split(/,\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) return [bullet];
  const cleaned = parts.map((p) => p.replace(/\.$/, '').trim());
  const ok = cleaned.every((p) => {
    if (!p) return false;
    if (p.includes('.')) return false;
    if (p.length > 60) return false;
    if (p.split(/\s+/).length > 9) return false;
    return true;
  });
  return ok ? cleaned : [bullet];
}

/**
 * Chave de comparação de tópicos: normalizada e com o 's' final removido
 * de palavras com mais de 3 letras — "Atendimentos a chamados" e
 * "Atendimento a chamados" contam como um só tópico.
 */
function bulletDedupeKey(bullet: string): string {
  return normalizeExpText(bullet)
    .split(/\s+/)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');
}

/**
 * Conectivos/preposições minúsculas no início de um tópico denunciam
 * fragmento da frase anterior, não um tópico próprio: a IA às vezes
 * parte a frase no " e " ao resumir ("verificação de faturas e notas
 * fiscais" + "e conferência documental de cargas" era UMA frase), e
 * o separador de listas por vírgula também pode deixar um "e ..."
 * solto ("Atendimento, caixa, e limpeza" → "e limpeza"). Só vale
 * com inicial minúscula: um tópico legítimo começa com maiúscula
 * ("Como líder...", "E-commerce" não casa com o "e " exigido aqui).
 */
const FRAGMENT_START =
  /^(e|ou|mas|nem|com|para|de|em|por|através de|através|a|o|os|as|um|uma|que|se|como)\s+/;

function capitalizeFirst(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/**
 * Junta tópicos-fragmento ao tópico anterior, com espaço e sem o
 * ponto final do anterior ("verificação de faturas e notas fiscais"
 * + "e conferência documental de cargas" vira "Verificação de
 * faturas e notas fiscais e conferência documental de cargas").
 * Não toca em tópicos que começam com palavra de conteúdo, mesmo
 * em minúscula ("verificação..." sozinho continua sendo um tópico
 * próprio) — só o conectivo inicial denuncia o fragmento.
 */
function mergeBulletFragments(parts: string[]): string[] {
  const out: string[] = [];
  for (const part of parts) {
    if (
      out.length > 0 &&
      /^[a-zà-ú]/.test(part) &&
      FRAGMENT_START.test(part)
    ) {
      const prev = out[out.length - 1].replace(/[.;\s]+$/, '');
      out[out.length - 1] = capitalizeFirst(`${prev} ${part.trim()}`);
      continue;
    }
    out.push(part);
  }
  return out;
}

/** Divide tópicos-lista e elimina tópicos duplicados dentro da experiência. */
export function normalizeBullets(bullets: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  // Primeiro divide as listas por vírgula; depois junta os fragmentos
  // que a divisão (ou a IA) deixou soltos — a ordem importa: um
  // "e ..." só aparece depois de partir a lista.
  const parts: string[] = [];
  for (const raw of bullets ?? []) {
    const bullet = (raw || '').trim();
    if (!bullet) continue;
    parts.push(...splitTaskListBullet(bullet));
  }
  for (const part of mergeBulletFragments(parts)) {
    const key = bulletDedupeKey(part);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out;
}

/**
 * Normalização completa: reparte empresas juntadas, descarta itens
 * vazios e itens duplicados (mesma empresa + cargo), divide tópicos que
 * são listas de tarefas, elimina tópicos duplicados e ordena em ordem
 * cronológica reversa por data de início. Usada na importação, na
 * adaptação e na exibição — os dados guardados não são tocados aqui,
 * só a lista devolvida.
 */
export function normalizeExperiences(
  experiences: ExperienceItem[],
): ExperienceItem[] {
  const split = splitMergedExperiences(experiences ?? []);
  const withBullets = split.map((exp) => ({
    ...exp,
    bullets: normalizeBullets(exp.bullets),
  }));
  // Localização é manual: uma entrada sem nenhuma data não tem como ter
  // a localização rastreada a um bloco declarado — a localização nela só
  // pode ter vindo de preenchimento automático (IA/importação) e não é
  // exibida como fato. É o caso da B4B Imports do Guilherme (sem datas,
  // mostrando "Suzano" sendo que a empresa não é de Suzano). Entradas
  // com data mantêm a localização guardada, e uma localização digitada
  // pelo usuário no editor (locationManual) nunca é escondida aqui.
  const withLocation = withBullets.map((exp) => {
    const hasDates = Boolean(
      (exp.startDate || '').trim() || (exp.endDate || '').trim(),
    );
    if (!hasDates && !exp.locationManual && (exp.location || '').trim()) {
      return { ...exp, location: '' };
    }
    return exp;
  });
  // Ordem cronológica reversa por data de início; sem data válida vai
  // para o fim mantendo a ordem relativa (sort estável).
  withLocation.sort(
    (a, b) => startDateSortKey(b.startDate) - startDateSortKey(a.startDate),
  );
  const seen = new Set<string>();
  const out: ExperienceItem[] = [];
  for (const exp of withLocation) {
    const hasData = Boolean(
      (exp.company || '').trim() ||
        (exp.role || '').trim() ||
        (exp.bullets ?? []).some((b) => (b || '').trim()),
    );
    if (!hasData) continue;
    const key = headerKey(exp.company, exp.role);
    if (key !== '|' && seen.has(key)) continue;
    seen.add(key);
    out.push(exp);
  }
  return out;
}

export interface ExperienceSplitReport {
  /** A lista ficou correta (nenhum tópico-cabeçalho restante)? */
  ok: boolean;
  entriesBefore: number;
  entriesAfter: number;
  /** Quantos tópicos-cabeçalho foram encontrados e repartidos. */
  mergedBulletsFixed: number;
  /** Empresas distintas identificadas (na ordem em que aparecem). */
  companies: string[];
  /** Problemas restantes (ex.: item sem empresa nem cargo). */
  issues: string[];
}

/** Passo de verificação: conta tópicos-cabeçalho e empresas distintas. */
export function verifyExperienceSplit(
  experiences: ExperienceItem[],
): ExperienceSplitReport {
  let mergedBulletsFound = 0;
  const companies: string[] = [];
  const issues: string[] = [];
  for (const exp of experiences ?? []) {
    if ((exp.company || '').trim()) {
      const name = exp.company.trim();
      if (!companies.includes(name)) companies.push(name);
    }
    for (const bullet of exp.bullets ?? []) {
      if (parseCompanyHeaderLine(bullet)) mergedBulletsFound += 1;
    }
    if (!(exp.company || '').trim() && !(exp.role || '').trim()) {
      issues.push('Experiência sem empresa e sem cargo.');
    }
  }
  return {
    ok: mergedBulletsFound === 0,
    entriesBefore: experiences?.length ?? 0,
    entriesAfter: experiences?.length ?? 0,
    mergedBulletsFixed: mergedBulletsFound,
    companies,
    issues,
  };
}

/**
 * Análise em várias passadas (identificar → repartir → verificar), usada
 * pela importação e pela adaptação. Não inventa empresas: só separa o
 * que os dados já contêm.
 */
export function analyzeResumeCompanies(content: ResumeContent): {
  experiences: ExperienceItem[];
  report: ExperienceSplitReport;
} {
  const before = verifyExperienceSplit(content.experiences ?? []);
  const split = normalizeExperiences(content.experiences ?? []);
  const after = verifyExperienceSplit(split);
  const issues = [...after.issues];
  if (before.mergedBulletsFixed > 0) {
    issues.unshift(
      `${before.mergedBulletsFixed} empresa(s) estava(m) juntada(s) dentro de outra experiência e foi(foram) separada(s).`,
    );
  }
  return {
    experiences: split,
    report: {
      ok: after.ok && issues.length === 0,
      entriesBefore: before.entriesBefore,
      entriesAfter: split.length,
      mergedBulletsFixed: before.mergedBulletsFixed,
      companies: after.companies,
      issues,
    },
  };
}
