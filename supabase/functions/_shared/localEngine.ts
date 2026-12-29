/**
 * Cópia adaptada de shared/localEngine.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Motor local (sem IA): parse, análise, adaptação e carta.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
import {
  AdaptedResumeResult,
  AnalysisSuggestion,
  ContactInfo,
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  EducationItem,
  ExperienceItem,
  ImproveSection,
  JobInput,
  LanguageItem,
  ProjectOrCertItem,
  ResumeAnalysis,
  ResumeContent,
} from './types.ts';
import { CITY_COORDS, STATE_UF } from './jobFilters.ts';
import { extractBirthDateFromText, sanitizeParsedContact } from './contactUtils.ts';
import { isPlaceholderEduText } from './educationUtils.ts';
import {
  countWords,
  getTextLengthMeta,
  trimTextToLength,
  type TextLength,
} from './textLength.ts';
import {
  flattenResumeForMatch,
  goalTextForContent,
  isBulletGrounded,
  isEntryLevelGoal,
  isFactRelevantToGoal,
  mentionsUnknownCompany,
  mentionsUnknownMetric,
  sanitizeGeneratedText,
  splitSentences,
} from './relevance.ts';
import {
  analyzeResumeCompanies,
  extractRoleFromHeaderLine,
  normalizeExperiences,
  parseCompanyHeaderLine,
  ROLE_START_WORDS,
  stripBulletMarker,
} from './experienceUtils.ts';

export { extractRoleFromHeaderLine };

const STOPWORDS = new Set([
  'para', 'como', 'mais', 'sobre', 'com', 'sem', 'pela', 'pelo', 'pelos', 'pelas',
  'entre', 'apos', 'após', 'ante', 'ate', 'até', 'desde', 'durante', 'mediante',
  'porque', 'quando', 'onde', 'qual', 'quais', 'quem', 'cujo', 'cuja', 'esse',
  'essa', 'isso', 'este', 'esta', 'isto', 'aquele', 'aquela', 'aquilo', 'muito',
  'muita', 'muitos', 'muitas', 'pouco', 'pouca', 'todo', 'toda', 'todos', 'todas',
  'outro', 'outra', 'outros', 'outras', 'mesmo', 'mesma', 'mesmos', 'mesmas',
  'tambem', 'também', 'ainda', 'apenas', 'sempre', 'nunca', 'tudo', 'nada',
  'cada', 'maior', 'menor', 'melhor', 'pior', 'novo', 'nova', 'novos', 'novas',
  'nosso', 'nossa', 'nossos', 'nossas', 'seu', 'sua', 'seus', 'suas', 'dele',
  'dela', 'deles', 'delas', 'voce', 'você', 'voces', 'vocês', 'eles', 'elas',
  'estamos', 'buscamos', 'procuramos', 'atuar', 'atuação', 'atuacao', 'fazer',
  'fara', 'fará', 'sera', 'será', 'sido', 'esta', 'está', 'estao', 'estão',
  'ter', 'tem', 'tendo', 'possuir', 'possui', 'conhecimento', 'conhecimentos',
  'experiencia', 'experiência', 'experiencias', 'experiências', 'requisitos',
  'responsabilidades', 'diferenciais', 'diferencial', 'atividades', 'beneficios',
  'benefícios', 'vaga', 'empresa', 'time', 'equipe', 'equipes', 'area', 'área',
  'areas', 'áreas', 'trabalho', 'trabalhar', 'dias', 'anos', 'ano', 'mes', 'mês',
  'meses', 'forma', 'partir', 'junto', 'perto', 'atraves', 'através', 'além',
  'alem', 'bom', 'boa', 'boas', 'bons', 'forte', 'alta', 'alto', 'solida',
  'sólida', 'pratica', 'prática', 'pratico', 'prático', 'previa', 'prévia',
  'capacidade', 'habilidade', 'habilidades', 'perfil', 'oportunidade', 'pessoa',
  'pessoas', 'profissional', 'profissionais', 'cliente', 'clientes', 'usuario',
  'usuário', 'usuarios', 'usuários', 'the', 'and', 'for', 'with', 'from', 'that',
  'this', 'will', 'your', 'you', 'are', 'our', 'have', 'has', 'about', 'work',
  'working', 'team', 'experience', 'skills', 'requirements', 'responsibilities',
  'role', 'plus', 'preferred', 'required', 'strong', 'good', 'great', 'into',
  'using', 'build', 'building', 'help', 'across', 'both', 'more', 'most',
]);

const KNOWN_MULTIWORD_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\btype\s?script\b/i, label: 'TypeScript' },
  { pattern: /\bjava\s?script\b/i, label: 'JavaScript' },
  { pattern: /\breact(?:\.js)?\b/i, label: 'React' },
  { pattern: /\bnext(?:\.js)?\b/i, label: 'Next.js' },
  { pattern: /\bnode(?:\.js)?\b/i, label: 'Node.js' },
  { pattern: /\btailwind(?:\s?css)?\b/i, label: 'Tailwind CSS' },
  { pattern: /\bhtml5?\b/i, label: 'HTML5' },
  { pattern: /\bcss3?\b/i, label: 'CSS3' },
  { pattern: /\bpostgres(?:ql)?\b/i, label: 'PostgreSQL' },
  { pattern: /\bmysql\b/i, label: 'MySQL' },
  { pattern: /\bmongo\s?db\b/i, label: 'MongoDB' },
  { pattern: /\bredis\b/i, label: 'Redis' },
  { pattern: /\bsql\b/i, label: 'SQL' },
  { pattern: /\bnosql\b/i, label: 'NoSQL' },
  { pattern: /\bgraphql\b/i, label: 'GraphQL' },
  { pattern: /\bapis?\s+rest\b|\brest(?:ful)?\b/i, label: 'APIs REST' },
  { pattern: /\bci\s*\/?\s*cd\b/i, label: 'CI/CD' },
  { pattern: /\bgit(?:hub)?\s+actions\b/i, label: 'GitHub Actions' },
  { pattern: /\bgit\b/i, label: 'Git' },
  { pattern: /\bdocker\b/i, label: 'Docker' },
  { pattern: /\bkubernetes\b/i, label: 'Kubernetes' },
  { pattern: /\baws\b/i, label: 'AWS' },
  { pattern: /\bgcp\b|\bgoogle\s+cloud\b/i, label: 'Google Cloud' },
  { pattern: /\bazure\b/i, label: 'Azure' },
  { pattern: /\bpython\b/i, label: 'Python' },
  { pattern: /\bjava\b/i, label: 'Java' },
  { pattern: /\bc#\b|\.net\b/i, label: 'C# / .NET' },
  { pattern: /\bvitest\b/i, label: 'Vitest' },
  { pattern: /\bjest\b/i, label: 'Jest' },
  { pattern: /\bplaywright\b/i, label: 'Playwright' },
  { pattern: /\bcypress\b/i, label: 'Cypress' },
  { pattern: /\btesting\s+library\b/i, label: 'Testing Library' },
  { pattern: /\btestes\s+automatizados\b|\bautomated\s+tests?\b/i, label: 'Testes Automatizados' },
  { pattern: /\bcore\s+web\s+vitals\b/i, label: 'Core Web Vitals' },
  { pattern: /\blcp\b/i, label: 'LCP / Performance Web' },
  { pattern: /\bdesign\s+systems?\b/i, label: 'Design System' },
  { pattern: /\bwcag\b|\bacessibilidade\b|\baccessibility\b/i, label: 'Acessibilidade (WCAG)' },
  { pattern: /\bmobile[- ]first\b|\bresponsividade\b/i, label: 'Responsividade Mobile-first' },
  { pattern: /\bux\b|\bui\s*\/?\s*ux\b|\buser\s+experience\b/i, label: 'UX / Experiência do Usuário' },
  { pattern: /\bfigma\b/i, label: 'Figma' },
  { pattern: /\bscrum\b|\bkanban\b|\bmetodologias?\s+[áa]geis\b|\bagile\b/i, label: 'Metodologias Ágeis (Scrum/Kanban)' },
  { pattern: /\btestes?\s+a\/b\b|\bexperimenta[çc][ãa]o\s+a\/b\b|\ba\/b\s+testing\b/i, label: 'Testes A/B' },
  { pattern: /\bbacklog\b/i, label: 'Gestão de Backlog' },
  { pattern: /\bfunil\b|\bconvers[ãa]o\b|\breten[çc][ãa]o\b|\bonboarding\b/i, label: 'Métricas de Funil e Conversão' },
  { pattern: /\bpower\s*bi\b/i, label: 'Power BI' },
  { pattern: /\blooker\b/i, label: 'Looker' },
  { pattern: /\btableau\b/i, label: 'Tableau' },
  { pattern: /\bexcel\b/i, label: 'Excel' },
  { pattern: /\bkpis?\b/i, label: 'KPIs e Métricas' },
  { pattern: /\bobservabilidade\b|\bobservability\b/i, label: 'Observabilidade' },
  { pattern: /\bcode\s+reviews?\b|\brevis[õo]es\s+de\s+c[óo]digo\b/i, label: 'Code Review' },
  { pattern: /\bproduct\s+managers?\b|\bgest[ãa]o\s+de\s+produtos?\b|\bproduto\b/i, label: 'Produto Digital' },
  { pattern: /\ban[áa]lise\s+de\s+dados\b|\bdata\s+analysis\b/i, label: 'Análise de Dados' },
  { pattern: /\brecrutamento\b|\brh\b|\brecursos\s+humanos\b|\btalent\s+acquisition\b/i, label: 'Recursos Humanos' },
  { pattern: /\bmarketing\s+digital\b|\bseo\b|\bcrm\b/i, label: 'Marketing / CRM' },
  { pattern: /\bvendas\b|\bcomercial\b|\bb2b\b|\bb2c\b/i, label: 'Comercial / Vendas' },
  { pattern: /\blinha\s+de\s+produ[çc][ãa]o\b|\bprodu[çc][ãa]o\s+industrial\b/i, label: 'Linha de Produção' },
  { pattern: /\bcontrole\s+de\s+qualidade\b|\binspe[çc][ãa]o\b/i, label: 'Controle de Qualidade' },
  { pattern: /\borganiza[çc][ãa]o\s+5s\b|\b5s\b/i, label: 'Organização 5S' },
  { pattern: /\bseguran[çc]a\s+do\s+trabalho\b|\bepi\b|\bepis\b/i, label: 'Segurança do Trabalho' },
  { pattern: /\bcontrole\s+de\s+estoque\b|\binvent[áa]rio\b|\bexpedi[çc][ãa]o\b|\balmoxarifado\b/i, label: 'Controle de Estoque e Expedição' },
  { pattern: /\bmanuten[çc][ãa]o\s+preventiva\b|\bopera[çc][ãa]o\s+de\s+m[áa]quinas\b/i, label: 'Operação e Manutenção' },
  { pattern: /\brotinas\s+administrativas\b|\bfaturamento\b|\bconcilia[çc][ãa]o\b/i, label: 'Rotinas Administrativas' },
  { pattern: /\bpacote\s+office\b/i, label: 'Pacote Office' },
  { pattern: /\berp\b|\bsap\b|\bbling\b|\btotvs\b/i, label: 'Sistemas ERP' },
  { pattern: /\btrabalho\s+em\s+equipe\b/i, label: 'Trabalho em Equipe' },
  { pattern: /\bcontrole\s+emocional\b|\bsob\s+press[ãa]o\b/i, label: 'Controle Emocional sob Pressão' },
  { pattern: /\bingl[êe]s\b|\benglish\b/i, label: 'Inglês' },
  { pattern: /\bcomunica[çc][ãa]o\b|\bcommunication\b/i, label: 'Comunicação Clara' },
];

const ACTION_VERBS = [
  'liderou', 'desenvolveu', 'implementou', 'projetou', 'criou', 'otimizou',
  'reduziu', 'aumentou', 'elevou', 'estruturou', 'integrou', 'automatizou',
  'coordenou', 'conduziu', 'analisou', 'gerenciou', 'entregou', 'mapeou',
  'reconstruiu', 'apoiou', 'participou', 'led', 'built', 'designed', 'improved',
  'reduced', 'increased', 'delivered', 'managed', 'launched',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function makeId(prefix: string, index: number): string {
  return `${prefix}-${Date.now()}-${index}`;
}

export function extractKeywords(text: string, limit = 24): string[] {
  const found: string[] = [];
  const seenNormalized = new Set<string>();
  const coveredSubtokens = new Set<string>();

  for (const term of KNOWN_MULTIWORD_TERMS) {
    if (term.pattern.test(text)) {
      const key = normalizeText(term.label);
      if (!seenNormalized.has(key)) {
        seenNormalized.add(key);
        found.push(term.label);
        for (const sub of key.split(/[^a-z0-9]+/)) {
          if (sub.length >= 3) coveredSubtokens.add(sub);
        }
      }
    }
  }

  const tokens = text
    .replace(/[()[\]{},.;:!?•·/|\\"]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !/^\d+$/.test(t));

  const counts = new Map<string, { raw: string; count: number }>();
  for (const token of tokens) {
    const norm = normalizeText(token);
    if (
      STOPWORDS.has(norm) ||
      seenNormalized.has(norm) ||
      coveredSubtokens.has(norm)
    ) {
      continue;
    }
    const prev = counts.get(norm);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(norm, { raw: token, count: 1 });
    }
  }

  const rankedTokens = Array.from(counts.entries())
    .filter(([, item]) => item.count >= 2 || /^[A-ZÁÉÍÓÚ][A-Za-zÀ-ÿ0-9+-]{2,}$/.test(item.raw))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, Math.max(0, limit - found.length));

  for (const [norm, item] of rankedTokens) {
    if (!seenNormalized.has(norm)) {
      seenNormalized.add(norm);
      const formatted =
        item.raw.charAt(0).toUpperCase() + item.raw.slice(1);
      found.push(formatted);
    }
  }

  return found.slice(0, limit);
}

function flattenResumeText(content: ResumeContent): string {
  const parts: string[] = [
    content.objective ?? '',
    content.summary ?? '',
    ...(content.skills ?? []),
    ...(content.experiences ?? []).flatMap((exp) => [
      exp.role,
      exp.company,
      exp.location,
      ...(exp.bullets ?? []),
    ]),
    ...(content.education ?? []).map((edu) => `${edu.degree} ${edu.institution} ${edu.details ?? ''}`),
    ...(content.languages ?? []).map((lang) => `${lang.name} ${lang.level}`),
    ...(content.certifications ?? []).map((cert) => `${cert.title} ${cert.issuer} ${cert.description}`),
  ];
  return parts.join('\n');
}

function termMatchesText(term: string, normalizedHaystack: string): boolean {
  const normTerm = normalizeText(term);
  // Termos curtos ("git", "sql") não podem casar por substring:
  // "digitalizando" contém "git" e não significa que o candidato
  // saiba Git. Exige palavra inteira para termos de até 3 letras.
  if (normTerm.length <= 3) {
    const escaped = normTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`).test(normalizedHaystack)) return true;
  } else if (normalizedHaystack.includes(normTerm)) {
    return true;
  }

  // Para sinônimos separados por "/", aceita qualquer ramo completo;
  // dentro de cada frase composta, exige todas as palavras-chave significativas
  const slashBranches = normTerm
    .split('/')
    .map((b) => b.trim())
    .filter(Boolean);

  const wordInText = (w: string): boolean => {
    // Palavras curtas exigem palavra inteira (mesmo motivo do "git"
    // em "digitalizando").
    if (w.length <= 3) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`).test(normalizedHaystack);
    }
    return normalizedHaystack.includes(w);
  };

  return slashBranches.some((branch) => {
    const cleanBranch = branch.replace(/[()]/g, ' ').trim();
    if (cleanBranch.length >= 2 && wordInText(cleanBranch)) return true;
    const words = cleanBranch
      .split(/[\s-]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && !STOPWORDS.has(p) && p !== 'sob');
    if (words.length === 0) return false;
    return words.every(wordInText);
  });
}

export function scoreJobMatch(
  jobText: string,
  content?: ResumeContent,
): { matchScore: number; matchedKeywords: string[] } {
  if (!content) {
    return { matchScore: 0, matchedKeywords: [] };
  }
  const hasAnyResumeData =
    Boolean(content.summary?.trim()) ||
    content.skills.length > 0 ||
    content.experiences.length > 0;
  if (!hasAnyResumeData) {
    return { matchScore: 0, matchedKeywords: [] };
  }

  const jobKeywords = extractKeywords(jobText, 16);
  const resumeText = normalizeText(flattenResumeText(content));
  if (jobKeywords.length === 0) {
    return { matchScore: 58, matchedKeywords: [] };
  }

  const matchedKeywords = jobKeywords.filter((kw) =>
    termMatchesText(kw, resumeText),
  );
  const ratio = matchedKeywords.length / jobKeywords.length;
  const matchScore = Math.max(
    32,
    Math.min(97, Math.round(36 + ratio * 61)),
  );

  return { matchScore, matchedKeywords };
}

function toTitleCasePt(value: string): string {
  const minor = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (idx > 0 && minor.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

const SAFE_SHORT_WORDS_BEFORE_ACCENT = new Set([
  'a', 'e', 'o', 'de', 'da', 'do', 'das', 'dos', 'na', 'no', 'nas', 'nos',
  'em', 'um', 'uma', 'se', 'os', 'as', 'ou', 'ja', 'so', 'la', 'eu', 'tu',
  'ele', 'ela', 'que', 'com', 'sem', 'por', 'nao', 'sim', 'mas', 'ate', 'para',
  'vai', 'tem', 'foi', 'ser', 'ter', 'sua', 'seu', 'meu', 'bom', 'boa',
]);

const KNOWN_ACCENTED_RIGHT_FRAGMENTS =
  /^(?:cnico|cnica|cnicos|cnicas|rcito|lio|lia|lios|lias|rio|ria|rios|rias|gico|gica|tico|tica|vel|veis|simo|sima|logo|loga|grafo|grafia|dico|dica|nimo|nima)\b/i;

/**
 * Repairs split accented glyphs, split URL hyphens, PDF page footers, and merged uppercase
 * section headings caused by HTML-to-PDF generators with fallback font kerning glitches.
 */
export function repairBrokenPdfText(rawText: string): string {
  let text = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ');

  // Remove rodapés de paginação ("Guilherme Broggio Sousa Page 1 of 1", "Página 1 de 2")
  text = text.replace(
    /(?:^|\n)[ \t]*(?:[^\n]{0,60}?[ \t]+)?(?:page|p[áa]gina)[ \t]+\d+[ \t]+(?:of|de)[ \t]+\d+[ \t]*(?=\n|$)/gi,
    '\n',
  );

  // Corrige URLs quebradas após hífen ("bold.pro/my/nome- sobrenome/157r")
  for (let i = 0; i < 2; i++) {
    text = text.replace(
      /((?:https?:\/\/|www\.|bold\.pro|linkedin\.com|github\.com|behance\.net|dribbble\.com|linktr\.ee)\S*?)-[ \t]+([A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+)/gi,
      '$1-$2',
    );
  }

  // URL quebrada na quebra de linha ("bold.pro/my/guilhermebroggi\no-desousa/157r"):
  // junta a continuação (que contém "-" ou "/" e letras) à linha da URL.
  // Nunca junta datas ("02/2025") nem linhas que não parecem continuação.
  text = text.replace(
    /((?:https?:\/\/|www\.|bold\.pro|linkedin\.com|github\.com|behance\.net|dribbble\.com|linktr\.ee)[^\s]*)\n([a-z0-9][^\s]{1,60})/gi,
    (full, url: string, cont: string) => {
      if (!/[-/]/.test(cont)) return full;
      if (!/[a-z]/i.test(cont)) return full;
      if (/^\d{1,2}\/\d{2,4}/.test(cont)) return full;
      if (/\s/.test(cont)) return full;
      return `${url}${cont}`;
    },
  );

  // Cedilha nunca inicia palavra em português -> cola espaços adjacentes a ç / çã / çõ
  text = text
    .replace(/([A-Za-zÀ-ÿçÇ])[ \t]+([çÇ](?:[ãõÃÕ])?)/g, '$1$2')
    .replace(/([çÇ][ãõÃÕ]?)[ \t]+(ões|õe|ão|oes|ao|[aoeiAOEI]|os|as|es|OS|AS|ES)\b/g, '$1$2');

  // Vogais nasais ã / õ isoladas entre partes da mesma palavra ("press ã o", "decis õ es")
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]+)[ \t]+([ãõÃÕ])[ \t]+(es|os|o|a|e|ES|OS|O|A|E)\b/g,
    (full, left: string, mid: string, right: string) => {
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(normalizeText(left))) return full;
      return `${left}${mid}${right}`;
    },
  );

  // Acentos que não existem como palavra isolada em português (á, â, ê, í, î, ô, ú e maiúsculas)
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]{1,})[ \t]+([áâêíîôúÁÂÊÍÎÔÚ])[ \t]*([A-Za-zÀ-ÿçÇ]+)/g,
    (_full, left: string, acc: string, right: string) => {
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(normalizeText(left))) {
        return `${left} ${acc}${right}`;
      }
      return `${left}${acc}${right}`;
    },
  );
  // Caso no início da linha/frase antes de fragmento ("á rea", "í ndice", "ú nico")
  text = text.replace(
    /(^|[\s(])([áâêíîôúÁÂÊÍÎÔÚ])[ \t]+([a-zà-ÿç]{2,})/gm,
    '$1$2$3',
  );

  // Casos específicos de é / ó quebrados dentro de palavra ("T é cnico", "Ex é rcito", "Portf ó lio")
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]+)[ \t]+([éóÉÓ])[ \t]+([A-Za-zÀ-ÿçÇ]{2,})/g,
    (full, left: string, mid: string, right: string) => {
      const leftNorm = normalizeText(left);
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(leftNorm)) return full;
      const endsWithHardConsonant = /[bcdfgjkpqtvwxBCDFGJKPQTVWX]$/.test(left);
      if (
        (left.length <= 2 && /^[A-Z]/.test(left)) ||
        KNOWN_ACCENTED_RIGHT_FRAGMENTS.test(right) ||
        (endsWithHardConsonant && !/^(?:react|javascript|typescript|git|sql|net)$/i.test(left))
      ) {
        return `${left}${mid}${right}`;
      }
      return full;
    },
  );

  // Insere quebra de linha antes de cabeçalhos em CAIXA ALTA que vieram colados na mesma linha
  // (inclui os cabeçalhos em inglês do PDF exportado pelo LinkedIn).
  text = text.replace(
    /(?<=[^\n])[ \t]+(?=(?:CONTATO|CONTATOS|DADOS\s+PESSOAIS|OBJETIVO(?:\s+PROFISSIONAL)?|RESUMO(?:\s+PROFISSIONAL)?|FORMA[ÇC][ÃA]O(?:\s+ACAD[ÊE]MICA)?|ESCOLARIDADE|EXPERI[ÊE]NCIA(?:\s+(?:PROFISSIONAL|DE\s+TRABALHO|ANTERIOR(?:ES)?))?|EXPERI[ÊE]NCIAS(?:\s+(?:PROFISSIONAIS|ANTERIORES))?|HIST[ÓO]RICO(?:\s+(?:PROFISSIONAL|DE\s+TRABALHO))?|ATUA[ÇC][ÃA]O\s+PROFISSIONAL|ATIVIDADES\s+PROFISSIONAIS|VIV[ÊE]NCIA\s+PROFISSIONAL|COMPET[ÊE]NCIAS|HABILIDADES|IDIOMAS|CERTIFICA[ÇC][ÕO]ES|CURSOS(?:\s+COMPLEMENTARES)?|CONTACT|OBJECTIVE|SUMMARY|ABOUT|WORK\s+EXPERIENCE|EXPERIENCE|EDUCATION|SKILLS|TECH\s+STACK|LANGUAGES|CERTIFICATIONS|PROJECTS|COURSES)\b)/g,
    '\n',
  );

  return text;
}

function splitTopLevelList(raw: string): string[] {
  const items: string[] = [];
  let buf = '';
  let depth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;

    if (depth === 0 && (ch === ',' || ch === '•' || ch === '·' || ch === '|' || ch === ';' || ch === '\n')) {
      if (buf.trim()) items.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) items.push(buf.trim());
  return items;
}

/**
 * Habilidades multi-palavras em pt-BR para reagrupar listas corridas
 * ("Excel Pacote Office Organização ..." → "Excel", "Pacote Office",
 * "Organização", ...). Comparação normalizada, sem acento.
 */
const MULTIWORD_SKILL_PHRASES: string[][] = [
  ['pacote', 'office'],
  ['power', 'bi'],
  ['microsoft', 'excel'],
  ['microsoft', 'word'],
  ['microsoft', 'powerpoint'],
  ['microsoft', 'teams'],
  ['trabalho', 'em', 'equipe'],
  ['atendimento', 'ao', 'cliente'],
  ['atendimento', 'a', 'clientes'],
  ['atendimento', 'ao', 'publico'],
  ['comunicacao', 'interpessoal'],
  ['resolucao', 'de', 'problemas'],
  ['gestao', 'de', 'tempo'],
  ['controle', 'de', 'estoque'],
  ['controle', 'de', 'qualidade'],
  ['excel', 'basico'],
  ['excel', 'intermediario'],
  ['excel', 'avancado'],
  ['ingles', 'basico'],
  ['ingles', 'intermediario'],
  ['ingles', 'avancado'],
  ['ingles', 'fluente'],
  ['espanhol', 'basico'],
  ['espanhol', 'intermediario'],
  ['espanhol', 'avancado'],
];

/** Conectivos minúsculos que denunciam frase legítima, não lista corrida. */
const RUN_ON_SKILL_CONNECTIVES = new Set([
  'de', 'em', 'para', 'com', 'e', 'na', 'no', 'nas', 'nos', 'do', 'da',
  'dos', 'das', 'a', 'o', 'as', 'os', 'por', 'ao', 'que', 'se',
]);

/**
 * Lista corrida de habilidades sem separadores ("Excel Pacote Office
 * Organização Pedidos Atendimento ..."): 3+ palavras, 80%+ começando
 * com maiúscula e sem conectivos minúsculos — frases legítimas como
 * "Rapidez e eficiência na tomada de decisões" têm conectivos ("e",
 * "na", "de") e ficam intactas. Divide em palavras e reagrupa com o
 * dicionário de habilidades multi-palavras. Devolve null quando não é
 * uma lista corrida. Também serve para não promover uma lista corrida
 * a headline: uma lista de habilidades não é um título.
 */
function splitRunOnSkillList(value: string): string[] | null {
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length < 3) return null;
  if (
    words.some(
      (w) =>
        w === w.toLowerCase() &&
        RUN_ON_SKILL_CONNECTIVES.has(normalizeText(w)),
    )
  ) {
    return null;
  }
  const capitalized = words.filter((w) => /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(w)).length;
  if (capitalized / words.length < 0.8) return null;
  const minor = new Set(['ao', 'a', 'em', 'de', 'do', 'da', 'dos', 'das']);
  const titleCasePhrase = (ws: string[]): string =>
    ws
      .map((w, idx) => {
        if (idx > 0 && minor.has(normalizeText(w))) return w.toLowerCase();
        return w.charAt(0).toUpperCase() + w.slice(1);
      })
      .join(' ');
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    let matched: string[] | null = null;
    for (const phrase of MULTIWORD_SKILL_PHRASES) {
      if (phrase.length > words.length - i) continue;
      const slice = words.slice(i, i + phrase.length);
      if (slice.every((w, idx) => normalizeText(w) === phrase[idx])) {
        if (!matched || phrase.length > matched.length) matched = slice;
      }
    }
    if (matched) {
      out.push(titleCasePhrase(matched));
      i += matched.length;
    } else {
      out.push(words[i]);
      i += 1;
    }
  }
  return out;
}

/** Palavras que nunca fazem parte de um nome próprio: rótulos e dados pessoais. */
const NAME_BLOCKLIST = new Set([
  'idade', 'perfil', 'brasileiro', 'brasileira', 'solteiro', 'solteira',
  'casado', 'casada', 'divorciado', 'divorciada', 'viuvo', 'viuva',
  'sexo', 'masculino', 'feminino', 'nacionalidade', 'nascimento',
  'anos', 'ano', 'cpf', 'rg', 'cnh', 'endereco', 'telefone', 'email',
  'curriculo', 'dados', 'pessoais', 'contato', 'resumo', 'objetivo',
  'sobre', 'experiencia', 'experiencias', 'formacao', 'habilidades',
  'competencias', 'idiomas', 'cursos', 'projetos', 'certificacoes',
  'escolaridade', 'educacao', 'estado', 'civil', 'profissional',
]);

const NAME_MINOR_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/** Linha de dados pessoais (idade, estado civil, nacionalidade...): nunca é nome nem cargo. */
export function isPersonalDataLine(line: string): boolean {
  const norm = normalizeText(line);
  if (/\b\d{1,3}\s*anos?\b/.test(norm)) return true;
  if (/\b(solteiro|solteira|casado|casada|divorciado|divorciada|viuvo|viuva|uniao estavel)\b/.test(norm)) return true;
  if (/\b(brasileiro|brasileira)\b/.test(norm)) return true;
  if (/^(idade|perfil|sexo|estado civil|nacionalidade|data de nascimento|nascimento|cpf|rg)\b/.test(norm)) return true;
  return false;
}

/** A linha parece um nome próprio (2 a 5 palavras capitalizadas, sem rótulos nem dígitos)? */
export function looksLikePersonName(line: string): boolean {
  const clean = line.replace(/[:\-–]+$/, '').trim();
  if (clean.length < 4 || clean.length > 60) return false;
  if (/\d/.test(clean)) return false;
  if (/[/•|;:]/.test(clean)) return false;
  const words = clean.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((w, idx) => {
    const norm = normalizeText(w);
    if (NAME_BLOCKLIST.has(norm)) return false;
    if (idx > 0 && NAME_MINOR_WORDS.has(norm)) return true;
    return /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+$/.test(w) || /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2,}$/.test(w);
  });
}

/**
 * Linha de escolaridade ("Ensino Médio", "Ensino Fundamental II",
 * "Curso de Robótica Concluído", "Bacharelado em ..."): identifica
 * formações que às vezes aparecem listadas sob "Projetos e
 * Certificações" no currículo de origem — elas pertencem à Formação
 * Acadêmica e nunca a projetos/certificações.
 */
export function looksLikeEducationLine(line: string): boolean {
  const norm = normalizeText(line);
  if (/\bensino\s+(medio|fundamental|superior)\b/.test(norm)) return true;
  if (/\b(bacharelado|licenciatura|tecnologo|tecnico em|ensino medio|ensino fundamental)\b/.test(norm)) return true;
  if (/\bcurso\s+de\s+[a-zà-ú]{3,}\b/.test(norm) && /\b(concluido|concluído|em andamento|cursando|formado)\b/.test(norm)) return true;
  if (/^(ensino|escolaridade|educacao|formacao)\b/.test(norm)) return true;
  return false;
}

/** Campo de formação: vazio quando não há dado confiável — nunca rótulo genérico nem 1 caractere. */
function cleanEduField(value: string | undefined): string {
  const v = (value || '').trim();
  if (v.length < 2) return '';
  if (/^(institui[cç][aã]o de ensino|forma[cç][aã]o(?:\s+acad[êe]mica)?|educa[cç][aã]o|escolaridade|curso|universidade|faculdade|escola)$/i.test(v)) return '';
  return v;
}

/** Linha que é só um período ("08/2022 - 07/2024", "08/2024 - em andamento", "Out/2025 - Jan/2026"). */
const DATE_RANGE_ONLY =
  /^\s*(?:\d{2}\/\d{4}|\d{4}|[A-Za-zÀ-ú]{3,9}[/\s]+\d{4})\s*[-–]\s*(?:\d{2}\/\d{4}|\d{4}|[A-Za-zÀ-ú]{3,9}[/\s]+\d{4}|atual|presente|em andamento|cursando)\s*$/i;

/** Extrai início/fim de um período ("08/2022 - 07/2024", "2022 - atual"). */
/** Mês por nome (inglês do PDF exportado pelo LinkedIn e português). */
const MONTH_NAME_TO_NUMBER: Record<string, string> = {
  jan: '01', january: '01', janeiro: '01',
  feb: '02', february: '02', fevereiro: '02', fev: '02',
  mar: '03', march: '03', marco: '03', março: '03',
  apr: '04', april: '04', abril: '04', abr: '04',
  may: '05', maio: '05', mai: '05',
  jun: '06', june: '06', junho: '06',
  jul: '07', july: '07', julho: '07',
  aug: '08', august: '08', agosto: '08', ago: '08',
  sep: '09', sept: '09', september: '09', setembro: '09', set: '09',
  oct: '10', october: '10', outubro: '10', out: '10',
  nov: '11', november: '11', novembro: '11',
  dec: '12', december: '12', dezembro: '12', dez: '12',
};

function monthNameToNumber(name: string): string | null {
  const norm = normalizeText(name).replace(/[^a-z]/g, '');
  return MONTH_NAME_TO_NUMBER[norm] ?? MONTH_NAME_TO_NUMBER[norm.slice(0, 3)] ?? null;
}

function parseDateRange(line: string): { start: string; end: string; raw: string } | null {
  const m = line.match(
    /(\d{2}\/\d{4}|\d{4})\s*[-–]\s*(\d{2}\/\d{4}|\d{4}|atual|presente|em andamento|cursando)/i,
  );
  if (m) return { start: m[1], end: m[2], raw: m[0] };
  // "Aug 2022 - Jul 2024" / "Jan 2025 - Present" (exportação do LinkedIn)
  // e "ago 2022 - jul 2024": mês por nome vira MM/AAAA. O mês por nome
  // também aceita barra entre mês e ano ("Out/2025 - Jan/2026",
  // "Mai/2026 - Out/2026", "Jul/2024 - Jan/2025").
  const mm = line.match(
    /([A-Za-zÀ-ú]{3,9})[/\s]+(\d{4})\s*[-–]\s*(?:([A-Za-zÀ-ú]{3,9})[/\s]+)?(\d{4}|present|atual|presente|em andamento|cursando)/i,
  );
  if (mm) {
    const startMonth = monthNameToNumber(mm[1]);
    const endMonth = mm[3] ? monthNameToNumber(mm[3]) : null;
    if (startMonth && (!mm[3] || endMonth)) {
      const isCurrentEnd =
        /present|atual|presente|em andamento|cursando/i.test(mm[4]);
      return {
        start: `${startMonth}/${mm[2]}`,
        end: isCurrentEnd ? mm[4] : `${endMonth}/${mm[4]}`,
        raw: mm[0],
      };
    }
  }
  return null;
}

/**
 * Formato do PDF exportado pelo LinkedIn: empresa e cargo em linhas
 * separadas, com o período na linha seguinte ("Nadir · Full-time" /
 * "Assistente Administrativo" / "Aug 2022 - Jul 2024 · 2 yrs"). Sem
 * juntar as três linhas, a empresa virava cargo, o cargo virava
 * tópico e a data virava uma experiência nova e quebrada. Esta passada
 * junta o trio num cabeçalho só ("Nadir - Assistente Administrativo
 * Aug 2022 - Jul 2024") antes do loop principal — nunca inventa nada,
 * só reordena o que já está no texto. Também vale para currículo em
 * português com empresa/cargo em linhas separadas.
 */
const LINKEDIN_EMPLOYMENT_SUFFIX =
  /\s*[·|]\s*(?:full-time|part-time|internship|contract|freelance|temporary|apprenticeship|self-employed|tempo integral|meio período|estágio)\s*$/i;

function isDateOnlyLine(line: string): boolean {
  const range = parseDateRange(line);
  if (!range) return false;
  const rest = line
    .replace(range.raw, '')
    .replace(/^[|·\-–\s]+/, '')
    .replace(/[|·\-–\s]+$/, '')
    .trim();
  if (!rest) return true;
  return /^\d+\s*(?:yrs?|mos?|years?|months?|anos?|meses?)(?:\s+\d+\s*(?:mos?|months?|meses?))?$/i.test(
    rest,
  );
}

export function collapseLinkedInJobHeaders(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (!isDateOnlyLine(line)) {
      out.push(line);
      continue;
    }
    const range = parseDateRange(line);
    // Linha do cargo: curta, sem ponto final, começando com palavra de cargo.
    const roleIdx = out.length - 1;
    const roleLine = roleIdx >= 0 ? out[roleIdx] : '';
    const roleWords = roleLine.trim().split(/\s+/);
    const roleOk =
      Boolean(roleLine) &&
      !/^[•●\-*▪◦]/.test(roleLine) &&
      roleLine.trim().length <= 70 &&
      roleWords.length <= 8 &&
      !/[.!?]\s*$/.test(roleLine.trim()) &&
      ROLE_START_WORDS.has(normalizeText(roleWords[0] ?? ''));
    if (!roleOk || !range) {
      out.push(line);
      continue;
    }
    // Linha da empresa (opcional): curta, sem ponto final, sem marcador.
    const companyIdx = roleIdx - 1;
    const companyLine = companyIdx >= 0 ? out[companyIdx] : '';
    const companyWords = companyLine.trim().split(/\s+/);
    const companyOk =
      Boolean(companyLine) &&
      !/^[•●\-*▪◦]/.test(companyLine) &&
      companyLine.trim().length <= 60 &&
      companyWords.length <= 6 &&
      !/[.!?]\s*$/.test(companyLine.trim()) &&
      /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9]/.test(companyLine.trim());
    const company = companyOk
      ? companyLine
          .trim()
          .replace(LINKEDIN_EMPLOYMENT_SUFFIX, '')
          .replace(/\s*[|·]\s*$/, '')
          .trim()
      : '';
    const role = roleLine.trim();
    const header = company
      ? `${company} - ${role} ${range.raw}`
      : `${role} ${range.raw}`;
    if (companyOk) out.splice(companyIdx, 2, header);
    else out.splice(roleIdx, 1, header);
  }
  return out;
}

/** Palavras genéricas de texto corrido: nunca são habilidade sozinhas. */
const GENERIC_SKILL_WORDS = new Set([
  'suzano', 'mogi', 'administrativo', 'documentos', 'suporte', 'tecnico',
  'realizando', 'sistemas', 'servico', 'servicos', 'empresa', 'trabalho',
  'equipe', 'eficiencia', 'decisoes', 'decisao', 'controle', 'pressao',
  'flexibilidade', 'mudancas', 'disponibilidade', 'escalas', 'rapidez',
  'atendimento', 'usuarios', 'clientes', 'instalacao', 'configuracao',
  'manutencao', 'software', 'hardware', 'equipamentos', 'testes',
  'diagnosticos', 'qualidade', 'duvidas', 'ajustes', 'funcionamento',
  'arquivos', 'relatorios', 'planilhas', 'setores', 'faturas', 'notas',
  'fiscais', 'lancamento', 'cargas', 'contagem', 'identificacao',
  'problemas', 'desempenho', 'programas', 'eletronicos', 'garantia',
  'solucoes', 'solucao', 'atividades', 'geracao', 'consulta', 'acesso',
  'facil', 'membros', 'precisao', 'informacoes', 'documentadas', 'numeros',
  'registrados', 'funcao', 'areas', 'ramos', 'oportunidades', 'recolocacao',
  'objetivo', 'rotinas', 'pratico', 'pratica', 'diario', 'diaria',
  'seguranca', 'produtividade', 'organizado', 'organizada', 'agil',
  'comprometido', 'resultados', 'entregas', 'projetos', 'geral', 'tempo',
  'forma', 'parte', 'meio', 'uso', 'dia', 'mes', 'ano', 'vez', 'vezes',
  'modo', 'caso', 'ponto', 'nivel', 'area', 'cliente', 'usuario',
]);

export function parseResumeLocally(rawText: string): {
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'local';
} {
  const repairedText = repairBrokenPdfText(rawText);
  const lines = repairedText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const emailMatch = repairedText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = repairedText.match(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?\d{4,5}[-\s]?\d{4}/);
  const linkedinMatch = repairedText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]+/i);
  // Data de nascimento: só vale quando o texto ROTULA a data como
  // nascimento ("Data de nascimento: 06/02/2006"). Uma data solta
  // nunca vira data de nascimento, e uma idade solta ("20 anos")
  // nunca vira data — ver extractBirthDateFromText.
  const birthDate = extractBirthDateFromText(repairedText);
  const portfolioMatch =
    repairedText.match(
      /(?:https?:\/\/)?(?:www\.)?(?:github\.com|behance\.net|dribbble\.com|bold\.pro|linktr\.ee)\/[A-Za-z0-9\-_./]+/i,
    ) ||
    repairedText.match(/portf[óo]lio\s*:\s*([^\s,;]+)/i);

  const cityUfStrict =
    /^([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+(?:[ \t]+(?:de|da|do|das|dos|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+)){0,3})$/;
  const ufSuffixPattern =
    /(.+?)[ \t]*[,/\-–][ \t]*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/;
  // Localização: procura até a linha 60 — em PDF de 2 colunas o
  // endereço vem depois do histórico (coluna da direita), não no topo.
  const headerSegments = lines
    .slice(0, 60)
    .flatMap((line) => line.split(/[|·•;]+|\s{2,}/))
    .map((segment) => segment.trim())
    .filter(Boolean);
  let detectedLocation = '';
  for (const segment of headerSegments) {
    const m = segment.match(ufSuffixPattern);
    if (m) {
      const lastCommaPart = m[1].split(',').pop()?.trim() ?? '';
      if (cityUfStrict.test(lastCommaPart)) {
        detectedLocation = `${lastCommaPart}, ${m[2]}`;
        break;
      }
    }
    // "Cidade, Nome do Estado" (ex.: "Suzano, São Paulo" ou
    // "Suzano, São Paulo, Brazil" — o país depois da vírgula é ignorado).
    const stateMatch = segment.match(/^(.+?),\s*(.+)$/);
    if (stateMatch) {
      const stateName = stateMatch[2].split(',')[0]?.trim() ?? '';
      const uf = STATE_UF[normalizeText(stateName)];
      const lastCommaPart = stateMatch[1].split(',').pop()?.trim() ?? '';
      if (uf && cityUfStrict.test(lastCommaPart)) {
        detectedLocation = `${lastCommaPart}, ${uf}`;
        break;
      }
    }
  }

  const isMetadataOrContactLine = (line: string): boolean => {
    if (line.includes('@')) return true;
    if (/https?:\/\/|linkedin\.com|github\.com|behance\.net|bold\.pro|linktr\.ee/i.test(line)) return true;
    if (/\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/.test(line)) return true;
    if (/\b(?:cep|endere[çc]o|telefone|e-mail|email|portf[óo]lio|nascimento)\b/i.test(line)) return true;
    if (ufSuffixPattern.test(line) && line.length <= 55) return true;
    return false;
  };

  const isGenericHeading = (line: string): boolean =>
    /^(?:curriculo|curr[íi]culo(?:\s+vitae)?|cv|dados\s+pessoais|contato|resumo|objetivo|perfil|sobre|experi[êe]ncias?|forma[çc][ãa]o|habilidades)$/i.test(
      line.replace(/[:\-–]+$/, '').trim(),
    );

  /**
   * Linha de objetivo no cabeçalho ("- Busco oportunidade como Jovem
   * Aprendiz/Estagiário"): é o objetivo declarado pelo candidato, nunca
   * headline. Sem ela, a linha virava o título do currículo e o objetivo
   * ficava vazio.
   */
  const OBJECTIVE_HEADER_LINE =
    /^(?:[-•●*]\s*)?(busco|em busca de|procuro|buscando|objetivo\s*:|quero (uma )?oportunidade|desejo atuar|disponível para|disponivel para)/i;

  /**
   * Extrai o objetivo de uma linha do cabeçalho: tira o marcador inicial
   * e descarta eventuais fragmentos de contato grudados na mesma linha
   * (segmentos com @, telefone ou cidade/UF, separados por "|").
   */
  const extractObjectiveFromHeaderLine = (line: string): string => {
    const stripped = stripBulletMarker(line);
    return stripped
      .split('|')
      .map((s) => s.trim())
      .filter(
        (seg) =>
          seg &&
          !seg.includes('@') &&
          !/\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/.test(seg) &&
          !ufSuffixPattern.test(seg),
      )
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  // Nome: só a primeira linha do cabeçalho que parece nome próprio.
  // Rótulos ("Idade", "Perfil") e dados pessoais ("15 anos · Brasileiro,
  // Solteiro") nunca são nome. Sem candidato confiável, fica vazio.
  const rawCandidateName =
    lines.slice(0, 15).find(
      (line) =>
        looksLikePersonName(line) &&
        !isMetadataOrContactLine(line) &&
        !isGenericHeading(line) &&
        !isPersonalDataLine(line),
    ) ?? '';

  const firstCandidateName =
    rawCandidateName && rawCandidateName === rawCandidateName.toUpperCase()
      ? toTitleCasePt(rawCandidateName)
      : rawCandidateName;

  const sectionHeaders = {
    contact: /^(?:contato|contatos|dados\s+pessoais|informa[çc][õo]es\s+de\s+contato|contact)\b/i,
    // "Objetivo" é seção própria: o texto declarado pelo candidato nunca
    // se mistura com o resumo e nunca é reescrito para outra área.
    objective: /^(?:objetivo(?:\s+profissional)?|objective)\b/i,
    summary: /^(?:resumo(?:\s+profissional)?|sobre(?:\s+mim)?|perfil(?:\s+profissional)?|summary|about)\b/i,
    experiences: /^(?:experi[êe]ncias?(?:\s+(?:profissiona(?:l|is)|de\s+trabalho|anteriores?))?|hist[óo]rico(?:\s+(?:profissional|de\s+trabalho))?|atua[çc][ãa]o\s+profissional|atividades\s+profissionais|viv[êe]ncia\s+profissional|work\s+experience|experience)\b/i,
    education: /^(?:forma[çc][ãa]o(?:\s+acad[êe]mica)?|educa[çc][ãa]o|escolaridade|education)\b/i,
    skills: /^(?:habilidades(?:\s+e\s+(?:compet[êe]ncias|ferramentas))?|compet[êe]ncias(?:\s+t[ée]cnicas)?|conhecimentos|tecnologias|ferramentas|skills|tech\s+stack)\b/i,
    languages: /^(?:idiomas|l[íi]nguas|languages)\b/i,
    certifications: /^(?:projetos\s+e\s+certifica[çc][õo]es|cursos\s+e\s+certifica[çc][õo]es|certifica[çc][õo]es|cursos(?:\s+complementares)?|projetos|certifications|projects)\b/i,
  };

  // Título/área: a primeira linha do cabeçalho que não é nome, contato,
  // cabeçalho de seção ("Histórico profissional") nem período. Em
  // "Empresa - Cargo", fica só o cargo. Linhas de objetivo ("Busco
  // oportunidade como...") nunca são headline — são o objetivo. Linhas
  // terminadas com ponto são frases (resumo/tópicos), não título, e
  // listas corridas de habilidades também não são título.
  // O título vive NO CABEÇALHO: só valem as linhas antes do primeiro
  // cabeçalho de seção. Sem título declarado no cabeçalho, não há
  // headline — nunca se promove pedaço de outra seção (tópico de
  // experiência, lista de habilidades) a título. E título começa com
  // maiúscula: fragmento começando em minúscula ("básica de
  // planilhas, ...") nunca é título.
  const firstSectionIdx = lines.findIndex((line) => {
    const clean = line.replace(/[:\-–]+$/, '').trim();
    return (
      isGenericHeading(line) ||
      Object.values(sectionHeaders).some((re) => re.test(clean))
    );
  });
  const headerLines =
    firstSectionIdx === -1 ? lines : lines.slice(0, firstSectionIdx);
  const rawSecondCandidateHeadline =
    headerLines.find(
      (line) =>
        line !== rawCandidateName &&
        line.length >= 5 &&
        line.length <= 80 &&
        /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(line) &&
        !isMetadataOrContactLine(line) &&
        !isGenericHeading(line) &&
        !isPersonalDataLine(line) &&
        !OBJECTIVE_HEADER_LINE.test(line) &&
        !/\.\s*$/.test(line) &&
        !splitRunOnSkillList(line) &&
        !DATE_RANGE_ONLY.test(line) &&
        !/^(?:hist[óo]rico|forma[çc][ãa]o|experi[êe]ncia|habilidades|compet[êe]ncias|resumo|objetivo|perfil|contato|idiomas|certifica[çc][õo]es|cursos|educa[çc][ãa]o)\b/i.test(
          line.replace(/[:\-–]+$/, '').trim(),
        ) &&
        !/\b(?:\d{4}|resumo|experi[êe]ncia|forma[çc][ãa]o|habilidades|compet[êe]ncias|idiomas)\b/i.test(
          line,
        ),
    ) ?? '';
  const secondCandidateHeadline = rawSecondCandidateHeadline
    ? extractRoleFromHeaderLine(stripBulletMarker(rawSecondCandidateHeadline))
    : '';

  type Bucket = keyof typeof sectionHeaders | 'header';
  const buckets: Record<Bucket, string[]> = {
    header: [],
    contact: [],
    objective: [],
    summary: [],
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
  };

  let current: Bucket = 'header';
  for (const line of lines) {
    // Iniciais do avatar ("GS") soltas no PDF: não são conteúdo de
    // nenhuma seção e não podem parar dentro do objetivo/resumo.
    if (/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{1,2}$/.test(line)) continue;
    const cleanHeader = line.replace(/[:\-–]+$/, '').trim();
    const matchedSection = (Object.keys(sectionHeaders) as Array<keyof typeof sectionHeaders>).find(
      (key) => {
        if (!sectionHeaders[key].test(cleanHeader)) return false;
        // Se for um cabeçalho de contato/seção em linha única ou com prefixo maiúsculo
        return cleanHeader.length <= 45 || /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ\s]+$/.test(cleanHeader.split(':')[0] ?? '');
      },
    );
    if (matchedSection) {
      current = matchedSection;
      const remainder = line
        .replace(sectionHeaders[matchedSection], '')
        .replace(/^[:\-–\s]+/, '')
        .trim();
      if (remainder) {
        buckets[current].push(remainder);
      }
      continue;
    }
    buckets[current].push(line);
  }

  // Objetivo e resumo são textos declarados pelo candidato: o objetivo
  // fica na sua própria seção e o resumo nunca recebe texto inventado.
  const cleanDeclaredText = (lines: string[]): string =>
    lines
      .filter((l) => !isMetadataOrContactLine(l))
      // CEP sozinho ("08615-070") e resto de URL quebrada ("o-desousa/157r")
      // não são frase de objetivo/resumo.
      .filter(
        (l) =>
          !/^\s*\d{5}[-\s]?\d{3}\s*$/.test(l) &&
          !(/^[\w.-]*\/[\w./-]+$/.test(l) && !/\s/.test(l)),
      )
      .map((l) => l.replace(/^[•●\-*▪◦]\s*/, '').trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s*[•●▪◦]\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const objectiveFromBucket = cleanDeclaredText(buckets.objective);
  // Sem seção de objetivo: uma linha de objetivo no cabeçalho ("- Busco
  // oportunidade como Jovem Aprendiz/Estagiário") É o objetivo — nunca
  // headline e nunca resumo.
  const headerObjectiveLine = objectiveFromBucket
    ? ''
    : (buckets.header.find((l) => OBJECTIVE_HEADER_LINE.test(l)) ?? '');
  const objective =
    objectiveFromBucket ||
    (headerObjectiveLine
      ? extractObjectiveFromHeaderLine(headerObjectiveLine)
      : '');

  let summary = cleanDeclaredText(buckets.summary);
  if (!summary && buckets.header.length > 2) {
    const narrativeLines = buckets.header
      .slice(2)
      .filter(
        (l) =>
          l.length > 35 &&
          !isMetadataOrContactLine(l) &&
          !OBJECTIVE_HEADER_LINE.test(l),
      );
    summary = narrativeLines.slice(0, 3).join(' ');
  }

  const experiences: ExperienceItem[] = [];
  let currentExp: ExperienceItem | null = null;
  const pushExp = () => {
    if (currentExp) {
      experiences.push(currentExp);
      currentExp = null;
    }
  };
  // Linha que é só uma cidade ("Suzano, São Paulo" ou "Suzano, Brasil").
  // No modelo de currículo em uso, essa linha é a cidade do CANDIDATO,
  // não a localização da empresa — e localização é manual (só o que o
  // usuário digita no editor). A linha é descartada: não vira
  // localização, não vira tópico e não vira experiência.
  const CITY_LINE =
    /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+(?:\s+(?:de|da|do|das|dos)\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+)?\s*,\s*(?:Brasil|Brazil|[A-Z]{2}|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+)*)(?:\s*,\s*(?:Brasil|Brazil))?\s*$/;
  // O marcador "●" às vezes vem numa linha sozinha (pdfjs): a próxima
  // linha é o início de um tópico novo, não continuação do anterior.
  let pendingBulletStart = false;
  // Formato do LinkedIn (empresa/cargo em linhas separadas + período
  // na linha seguinte) é juntado num cabeçalho só antes do loop.
  for (const line of collapseLinkedInJobHeaders(buckets.experiences)) {
    const isBullet = /^[•●\-*▪◦]/.test(line);
    // Linha que é só o marcador ("●" sozinho, comum no pdfjs): não vira
    // bullet vazio.
    if (/^[•●\-*▪◦]\s*$/.test(line)) {
      pendingBulletStart = true;
      continue;
    }
    const bulletStartFromMarker = pendingBulletStart;
    pendingBulletStart = false;
    // Linha que é só um período ("08/2022 - 07/2024"): é o período da
    // experiência atual, nunca uma experiência nova.
    if (DATE_RANGE_ONLY.test(line)) {
      const range = parseDateRange(line);
      if (currentExp && range) {
        const ongoing = /atual|presente|em andamento|cursando/i.test(range.end);
        currentExp.startDate = range.start;
        currentExp.endDate = ongoing ? 'Atual' : range.end;
        currentExp.current = ongoing;
      }
      continue;
    }
    // Linha que é só uma cidade: descarta (ver CITY_LINE acima) — sem
    // isso ela viraria tópico da experiência ou até uma experiência
    // nova com o nome da cidade no cargo.
    if (!isBullet && line.length <= 45 && CITY_LINE.test(line)) {
      continue;
    }
    const hasDateHint = /\b(?:19|20)\d{2}\b|\batual\b|\bpresent\b/i.test(line);

    // O período é retirado da linha ANTES de identificar o cabeçalho:
    // sem isso, "Assistente Administrativo Aug 2022" virava o cargo
    // (o mês/ano do período vazava para dentro do cargo).
    const range = parseDateRange(line);
    const lineWithoutDates = range
      ? line.replace(range.raw, ' ').replace(/[|·\-–\s]+$/, '').trim()
      : line;
    // Cabeçalho de empresa ("Empresa – Cargo" / "Empresa - Cargo"): o
    // separador pode ser hífen, travessão, "·" ou "|". Antes só o hífen
    // era reconhecido, então um cabeçalho com travessão ("Sniper
    // Segurança e Serviços – Assistente Técnico") caía como tópico
    // dentro da experiência anterior e as empresas se juntavam.
    const headerInfo = !isBullet
      ? parseCompanyHeaderLine(stripBulletMarker(lineWithoutDates))
      : null;
    if (
      (headerInfo ||
        (!isBullet &&
          (hasDateHint ||
            line.includes('·') ||
            line.includes('|') ||
            line.includes(' - ') ||
            line.includes(' – ') ||
            line.includes(' — ')))) &&
      line.length <= 120
    ) {
      pushExp();
      const segments = lineWithoutDates
        .split(/\s*[|·]\s*|\s+[-–]\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      // "Empresa - Cargo" ou "Cargo - Empresa": o cargo é o lado que
      // começa com palavra de cargo; empresa e cargo nunca trocam.
      let role = segments[0] ?? lineWithoutDates;
      // Sem empresa identificável, fica vazio — nunca inventar nome de empresa.
      let company = segments[1] || '';
      if (headerInfo) {
        role = headerInfo.role;
        company = headerInfo.company;
      } else if (segments.length >= 2) {
        const roleSegment = extractRoleFromHeaderLine(lineWithoutDates);
        if (roleSegment !== lineWithoutDates) {
          role = roleSegment;
          company = roleSegment === segments[0] ? segments[1] : segments[0];
        }
      }
      const isCurrent = range
        ? /atual|presente|em andamento|cursando/i.test(range.end)
        : /\batual\b|\bpresent/i.test(line);
      currentExp = {
        id: makeId('exp', experiences.length + 1),
        role,
        company,
        location: '',
        startDate: range ? range.start : '',
        endDate: isCurrent ? 'Atual' : range?.end || '',
        current: isCurrent,
        bullets: [],
      };
    } else if (currentExp) {
      const clean = line.replace(/^[•●\-*▪◦]\s*/, '').trim();
      // Quebra de linha no meio da frase ("...armazenando adequadamente"
      // + "arquivos importantes..."): a continuação começa em minúscula
      // e pertence ao tópico anterior, não vira um tópico novo. Sem
      // isso, cada linha do PDF virava um bullet fragmentado.
      const isContinuation =
        !isBullet &&
        !bulletStartFromMarker &&
        currentExp.bullets.length > 0 &&
        /^[a-zà-ú]/.test(clean);
      if (isContinuation) {
        const last = currentExp.bullets.length - 1;
        currentExp.bullets[last] = `${currentExp.bullets[last]} ${clean}`.trim();
      } else {
        currentExp.bullets.push(clean);
      }
    } else {
      currentExp = {
        id: makeId('exp', 1),
        role: line.replace(/^[•●\-*▪◦]\s*/, '').slice(0, 70),
        company: '',
        location: '',
        startDate: '',
        endDate: '',
        current: false,
        bullets: [],
      };
    }
  }
  pushExp();

  // Agrupa blocos de formação ("Instituição" + "Curso" + "Concluído / Em andamento")
  const education: EducationItem[] = [];
  if (buckets.education.length > 0) {
    const hasDateBlocks = buckets.education.some((l) => DATE_RANGE_ONLY.test(l));
    if (hasDateBlocks) {
      // Currículos de 2 colunas trazem cada formação como bloco que começa
      // pelo período: [período, instituição, cidade, curso, (status)].
      const blocks: { period: string; lines: string[] }[] = [];
      for (const line of buckets.education) {
        if (DATE_RANGE_ONLY.test(line)) {
          blocks.push({ period: line.trim(), lines: [] });
        } else if (blocks.length > 0) {
          blocks[blocks.length - 1].lines.push(line);
        } else {
          blocks.push({ period: '', lines: [line] });
        }
      }
      for (const block of blocks) {
        const institutionLine = block.lines.find((l) =>
          /universidade|faculdade|escola|instituto|centro\s+universit[aá]rio|senai|senac|guarda|exercito|ex[ée]rcito|col[ée]gio|fatec|etec|unip|unopar|est[áa]cio|anhanguera/i.test(
            l,
          ),
        );
        const cityLine = block.lines.find(
          (l) => l !== institutionLine && CITY_COORDS[normalizeText(l)] !== undefined,
        );
        const degreeLines = block.lines.filter(
          (l) =>
            l !== institutionLine &&
            l !== cityLine &&
            !/^status\s*[-–:]/i.test(l) &&
            !/^(?:formado|conclu[íi]do|em andamento|cursando)$/i.test(l),
        );
        const degree = cleanEduField(degreeLines.join(' ').trim());
        const institution = cleanEduField(institutionLine);
        if (!degree && !institution) continue;
        education.push({
          id: makeId('edu', education.length + 1),
          degree,
          institution,
          period: block.period,
        });
      }
    } else {
      const hasMultiLineGroups = buckets.education.some((l) =>
        /^(?:conclu[íi]d|em andamento|cursando|trancad)/i.test(l),
      );
      if (hasMultiLineGroups) {
        // Grupo sensível a marcadores e a campos: cada linha é classificada
        // em grau/instituição/período, e uma linha começando com "- " ou
        // "• " abre um item novo (descarrega o grupo pendente antes).
        // "Período: Manhã" / "Turno:" é turno de aula, não formação —
        // descartado. Uma linha terminando com ano contribui o ano como
        // período e o resto como grau ("Pacote Office 2025" → grau
        // "Pacote Office", período "2025").
        const SCHOOL_WORDS =
          /universidade|faculdade|escola|instituto|senai|senac|col[ée]gio|fatec|etec|centro\s+universit[áa]rio|unip|unopar|est[áa]cio|anhanguera|guarda|ex[ée]rcito/i;
        type EduField = 'degree' | 'institution' | 'period' | 'discard';
        const classifyEduLine = (
          rawLine: string,
        ): { field: EduField; value: string; extraPeriod?: string } => {
          const clean = stripBulletMarker(rawLine);
          if (/^(?:per[ií]odo|turno)\s*:/i.test(clean)) {
            return { field: 'discard', value: '' };
          }
          if (/^\d{4}$/.test(clean) || DATE_RANGE_ONLY.test(clean)) {
            return { field: 'period', value: clean };
          }
          if (
            /^(?:conclu[íi]d[oa]|em andamento|cursando|trancad[oa]|formad[oa])\b/i.test(
              clean,
            )
          ) {
            return { field: 'period', value: clean };
          }
          if (SCHOOL_WORDS.test(clean) || isPlaceholderEduText(clean)) {
            return { field: 'institution', value: clean };
          }
          const yearEnd = clean.match(/^(.*?)[\s,]+(\d{4})\.?$/);
          if (yearEnd && yearEnd[1].trim().length >= 2) {
            const rest = yearEnd[1].trim();
            if (SCHOOL_WORDS.test(rest)) {
              return {
                field: 'institution',
                value: rest,
                extraPeriod: yearEnd[2],
              };
            }
            if (
              /^(?:conclu[íi]d[oa]|em andamento|cursando|trancad[oa]|formad[oa])\b/i.test(
                rest,
              )
            ) {
              return { field: 'period', value: clean };
            }
            return {
              field: 'degree',
              value: rest,
              extraPeriod: yearEnd[2],
            };
          }
          return { field: 'degree', value: clean };
        };
        let pending: {
          degree: string[];
          institution: string[];
          period: string[];
        } = { degree: [], institution: [], period: [] };
        const flushPending = () => {
          if (
            pending.degree.length === 0 &&
            pending.institution.length === 0 &&
            pending.period.length === 0
          ) {
            return;
          }
          const degree = cleanEduField(pending.degree.join(' · '));
          const institution = cleanEduField(pending.institution.join(' · '));
          const period = pending.period.join(' ');
          pending = { degree: [], institution: [], period: [] };
          if (!degree && !institution) return;
          education.push({
            id: makeId('edu', education.length + 1),
            degree,
            institution,
            period,
          });
        };
        const addPeriod = (value: string) => {
          if (!value) return;
          const norm = normalizeText(value);
          if (!pending.period.some((p) => normalizeText(p) === norm)) {
            pending.period.push(value);
          }
        };
        for (const line of buckets.education) {
          const isBullet = /^[-•●*▪◦]\s/.test(line);
          const cls = classifyEduLine(line);
          if (cls.field === 'discard') continue;
          if (isBullet) {
            flushPending();
          } else if (
            cls.field === 'degree' &&
            pending.degree.length > 0 &&
            (pending.period.length > 0 || pending.institution.length > 0) &&
            /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9]/.test(cls.value)
          ) {
            // Nova linha de grau com o grupo já completo (grau + período
            // ou instituição): é outra formação, não continuação da
            // anterior.
            flushPending();
          }
          if (cls.field === 'degree') pending.degree.push(cls.value);
          else if (cls.field === 'institution') {
            pending.institution.push(cls.value);
          } else if (cls.field === 'period') addPeriod(cls.value);
          if (cls.extraPeriod) addPeriod(cls.extraPeriod);
        }
        flushPending();
      } else {
        for (const [index, line] of buckets.education.slice(0, 6).entries()) {
          const parts = line.split(/\s*[|·\-–]\s*/).map((s) => s.trim()).filter(Boolean);
          education.push({
            id: makeId('edu', index + 1),
            degree: cleanEduField(parts[0] ?? line),
            institution: cleanEduField(parts[1]),
            period: parts.find((p) => /\d{4}|andamento|conclu/i.test(p)) ?? '',
          });
        }
      }
    }
    // Descarta formações sem nenhum dado confiável (ex.: curso "E" de PDF
    // com texto quebrado) em vez de exibir rótulo genérico.
    for (let i = education.length - 1; i >= 0; i--) {
      if (!education[i].degree && !education[i].institution) {
        education.splice(i, 1);
      }
    }
  }

  // Limpa lista de habilidades juntando quebras de linha no meio da frase ("SQL e\nPower BI")
  const joinedSkillsText = buckets.skills.reduce((acc, line) => {
    if (!acc) return line;
    if (/^[•●\-*▪◦]/.test(line) || /^[A-Za-zÀ-ÿçÇ\s&/]+:\s/.test(line)) {
      return `${acc}, ${line}`;
    }
    return `${acc} ${line}`;
  }, '');

  const splitTopLevelAnd = (value: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === '(') depth += 1;
      else if (ch === ')' && depth > 0) depth -= 1;
      // Só separa no " e " quando o lado esquerdo já tem 2+ palavras:
      // "Rapidez e eficiência na tomada de decisões" é UMA habilidade e
      // não pode virar "Rapidez" + "eficiência na tomada de decisões".
      // O marcador "●" no início não conta como palavra.
      const leftClean = cur.replace(/^[•●\-*▪◦\s]+/, '').trim();
      const leftWords = leftClean.split(/\s+/).filter(Boolean).length;
      if (depth === 0 && leftWords >= 2 && /^\s+e\s+/i.test(value.slice(i))) {
        const match = value.slice(i).match(/^\s+e\s+/i);
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        i += (match?.[0].length ?? 3) - 1;
        continue;
      }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };

  const parsedSkills: string[] = [];
  if (joinedSkillsText) {
    for (const rawPiece of splitTopLevelList(joinedSkillsText)) {
      const piece = rawPiece.replace(/^[A-Za-zÀ-ÿçÇ\s&/]+:\s*/, '').trim();
      for (const rawItem of splitTopLevelAnd(piece)) {
        const clean = rawItem
          .replace(/^[•●\-*▪◦]\s*/, '')
          .replace(/[•●▪◦]+$/, '')
          .replace(/[.;]+$/, '')
          .trim();
        const openCount = (clean.match(/\(/g) ?? []).length;
        const closeCount = (clean.match(/\)/g) ?? []).length;
        const isPageJunk =
          /(?:page|p[áa]gina)\s+\d+/i.test(clean) ||
          (firstCandidateName && normalizeText(clean).includes(normalizeText(firstCandidateName))) ||
          clean.includes('@');
        if (clean.length < 2 || openCount !== closeCount || isPageJunk) {
          continue;
        }
        // Lista corrida sem separadores ("Excel Pacote Office ..."): divide
        // em habilidades antes do limite de 72 caracteres descartar tudo.
        const runOn = splitRunOnSkillList(clean);
        if (runOn) {
          parsedSkills.push(...runOn);
        } else if (clean.length <= 72) {
          parsedSkills.push(clean);
        }
      }
    }
  }

  // Habilidades de reserva: só quando o currículo NÃO tem seção de
  // habilidades. Antes, palavras do resumo/objetivo inteiro viravam
  // "habilidade" e misturavam as seções (frases do resumo aparecendo
  // como competência). E nenhuma frase que já está no resumo/objetivo
  // entra como habilidade.
  const declaredText = normalizeText(`${objective} ${summary}`);
  const extractedFallbackSkills =
    buckets.skills.length === 0
      ? extractKeywords(repairedText, 10).filter(
          (kw) => kw.length >= 3 && !declaredText.includes(normalizeText(kw)),
        )
      : [];
  // Palavras genéricas de texto corrido ("Suzano", "Administrativo",
  // "Suporte"), nomes de seção e partes do nome da pessoa nunca são
  // habilidade sozinhas — valem só em expressões ("Suporte técnico",
  // "Trabalho em equipe"). Vale também para o fallback por palavras-chave.
  const SECTION_SKILL_JUNK = new Set([
    'resumo', 'objetivo', 'perfil', 'contato', 'habilidades', 'competencias',
    'formacao', 'experiencia', 'idiomas', 'certificacoes', 'cursos',
    'projetos', 'educacao', 'escolaridade', 'curriculo', 'dados', 'pessoais',
    'historico', 'profissional', 'contatos', 'sobre', 'experiencias',
  ]);
  const nameParts = new Set(
    normalizeText(firstCandidateName).split(/\s+/).filter(Boolean),
  );
  const isJunkSkill = (skill: string): boolean => {
    const norm = normalizeText(skill);
    const words = norm.split(/\s+/).filter(Boolean);
    if (words.length === 1) {
      if (GENERIC_SKILL_WORDS.has(norm)) return true;
      if (CITY_COORDS[norm]) return true;
      if (SECTION_SKILL_JUNK.has(norm)) return true;
      if (nameParts.has(norm)) return true;
      return false;
    }
    if (/^(e|de|em|para|com)\s/.test(norm)) return true;
    return false;
  };
  const skills = Array.from(new Set([...parsedSkills, ...extractedFallbackSkills]))
    .filter((skill) => !isJunkSkill(skill))
    .slice(0, 18);

  const languages: LanguageItem[] = buckets.languages.slice(0, 5).map((line, index) => {
    const [name, level] = line.split(/[:\-–|]/).map((s) => s.trim());
    return {
      id: makeId('lang', index + 1),
      name: name || line,
      level: level || 'Informado no currículo',
    };
  });

  // Separação de seções: linhas de escolaridade ("Ensino Médio",
  // "Ensino Fundamental", "Curso de Robótica Concluído") NUNCA viram
  // projeto/certificação — voltam para a Formação Acadêmica, de onde
  // nunca deveriam ter saído.
  const misplacedEducation: EducationItem[] = [];
  const certificationLines = buckets.certifications.filter((line) => {
    if (!looksLikeEducationLine(line)) return true;
    const periodMatch = line.match(/\b(?:19|20)\d{2}\b/);
    misplacedEducation.push({
      id: makeId('edu', education.length + misplacedEducation.length + 1),
      degree: cleanEduField(line.replace(/\s*[|·\-–]\s*(?:conclu[íi]do|em andamento|cursando).*$/i, '').trim() || line),
      institution: '',
      period: periodMatch ? periodMatch[0] : '',
    });
    return false;
  });

  const certifications: ProjectOrCertItem[] = certificationLines.slice(0, 5).map((line, index) => {
    const [title, issuer, year] = line.split(/[|·\-–]/).map((s) => s.trim());
    return {
      id: makeId('cert', index + 1),
      title: title || line,
      issuer: issuer || '',
      year: year || '',
      description: '',
    };
  });
  education.push(...misplacedEducation);

  // Análise em várias passadas (identificar → repartir → verificar):
  // se alguma empresa veio juntada dentro de outra (ex.: cabeçalho com
  // travessão que o detector não pegou), ela é separada aqui — nunca
  // exibida ou adaptada como um bloco só.
  const analyzedExperiences = analyzeResumeCompanies({
    experiences,
  } as ResumeContent).experiences;

  const portfolioValue = portfolioMatch
    ? (portfolioMatch[1] || portfolioMatch[0]).replace(/[.,;)]+$/, '')
    : '';

  return {
    // E-mail sem @ e domínio é descartado aqui (nunca vira "e-mail" no
    // currículo) e o telefone sai formatado — ver contactUtils.
    contact: sanitizeParsedContact({
      fullName: firstCandidateName,
      headline: secondCandidateHeadline,
      email: emailMatch?.[0] ?? '',
      phone: phoneMatch?.[0] ?? '',
      location: detectedLocation,
      birthDate,
      linkedin: linkedinMatch?.[0] ?? '',
      portfolio: portfolioValue,
    }),
    content: {
      // Resumo vazio fica vazio: nunca inventar um perfil genérico.
      objective,
      summary,
      experiences: analyzedExperiences,
      education,
      skills,
      languages,
      certifications,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      includeExperiences: true,
    },
    engine: 'local',
  };
}

export function analyzeResumeLocally(content: ResumeContent): ResumeAnalysis {
  const allBullets = content.experiences.flatMap((e) => e.bullets);
  const fullText = flattenResumeText(content);
  const normalized = normalizeText(fullText);

  const summaryLength = content.summary.trim().length;
  const hasRichSummary = summaryLength >= 140 && summaryLength <= 520;

  const bulletsWithMetrics = allBullets.filter((b) => /\d+%|\d+\s?(?:ms|s|x|k|mil|dias|meses|anos|horas|usuários|clientes|reais|r\$)/i.test(b)).length;
  const bulletsWithActionVerb = allBullets.filter((b) => {
    const firstWord = normalizeText(b.trim().split(/\s+/)[0] ?? '');
    return ACTION_VERBS.includes(firstWord);
  }).length;

  const keywordScore = Math.min(95, 42 + content.skills.length * 4 + (content.certifications.length > 0 ? 6 : 0));
  const structureScore = Math.min(
    96,
    35 +
      (summaryLength > 40 ? 15 : 0) +
      (content.experiences.length >= 2 ? 20 : content.experiences.length * 10) +
      (content.education.length >= 1 ? 12 : 0) +
      (content.skills.length >= 6 ? 10 : content.skills.length) +
      (content.languages.length >= 1 ? 4 : 0),
  );
  const clarityScore = Math.min(
    95,
    45 +
      (hasRichSummary ? 15 : 6) +
      (allBullets.length > 0 ? Math.round((bulletsWithMetrics / allBullets.length) * 20) : 0) +
      (allBullets.length > 0 ? Math.round((bulletsWithActionVerb / allBullets.length) * 15) : 0),
  );

  const overallScore = Math.round(keywordScore * 0.35 + structureScore * 0.35 + clarityScore * 0.3);

  const strengths: string[] = [];
  if (hasRichSummary) {
    strengths.push('Resumo profissional bem dimensionado, facilitando leitura rápida por recrutadores.');
  }
  if (bulletsWithMetrics >= 2) {
    strengths.push(`Uso consistente de resultados mensuráveis em ${bulletsWithMetrics} conquistas de experiência.`);
  }
  if (content.skills.length >= 8) {
    strengths.push(`Boa cobertura de habilidades (${content.skills.length} competências mapeadas para filtros ATS).`);
  }
  if (content.experiences.length >= 2) {
    strengths.push('Histórico profissional estruturado em ordem cronológica clara.');
  }
  if (strengths.length === 0) {
    strengths.push('Estrutura inicial pronta para receber mais detalhes e métricas de impacto.');
  }

  const suggestions: AnalysisSuggestion[] = [];
  if (summaryLength < 120) {
    suggestions.push({
      id: 'sug-summary',
      section: 'summary',
      title: 'Fortalecer resumo profissional',
      reason: 'Um resumo entre 3 e 4 linhas com área de atuação, tempo de experiência e foco de impacto aumenta a retenção nos primeiros 6 segundos.',
      actionText: 'Usar "Melhorar com IA" no resumo',
    });
  }
  if (allBullets.length === 0 || bulletsWithMetrics < Math.max(2, Math.floor(allBullets.length / 2))) {
    suggestions.push({
      id: 'sug-metrics',
      section: 'experiences',
      title: 'Quantificar resultados nas experiências',
      reason: 'Sistemas ATS e lideranças valorizam números concretos (%, tempo economizado, volume atendido, receita ou melhoria de SLA).',
      actionText: 'Adicionar indicadores de resultado aos bullets',
    });
  }
  if (content.skills.length < 8) {
    suggestions.push({
      id: 'sug-skills',
      section: 'skills',
      title: 'Expandir lista de palavras-chave técnicas e comportamentais',
      reason: 'Recrutadores filtram currículos por termos exatos das ferramentas e metodologias exigidas na vaga.',
      actionText: 'Incluir pelo menos 8 a 12 habilidades reais',
    });
  }
  if (!normalized.includes('ingles') && content.languages.length === 0) {
    suggestions.push({
      id: 'sug-lang',
      section: 'languages',
      title: 'Informar nível nos idiomas',
      reason: 'Mesmo vagas no Brasil costumam pedir nível de leitura em inglês ou espanhol.',
      actionText: 'Adicionar idiomas e proficiência',
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      id: 'sug-tailor',
      section: 'geral',
      title: 'Adaptar para a descrição exata de cada vaga',
      reason: 'Seu currículo base está sólido; o próximo salto de nota vem ao espelhar a terminologia da vaga desejada.',
      actionText: 'Abrir a aba Adaptar à Vaga',
    });
  }

  return {
    overallScore,
    subScores: {
      keywords: keywordScore,
      structure: structureScore,
      clarity: clarityScore,
    },
    strengths,
    suggestions,
    summaryFeedback:
      overallScore >= 80
        ? 'Currículo muito bem estruturado para triagem ATS e leitura humana. Vale personalizar palavras-chave por vaga.'
        : 'Boa base profissional; adicionando métricas concretas e palavras-chave estratégicas sua nota sobe rapidamente.',
    engine: 'local',
    analyzedAt: new Date().toISOString(),
  };
}

type JobDomain =
  | 'production'
  | 'logistics'
  | 'maintenance'
  | 'administrative'
  | 'finance'
  | 'commercial'
  | 'hr'
  | 'health'
  | 'creative'
  | 'legal'
  | 'tech'
  | 'general';

function classifyJobDomain(title: string, description = ''): JobDomain {
  const norm = normalizeText(`${title} ${description.slice(0, 200)}`);
  if (/\b(producao|industrial|operador|fabrica|montagem|linha de producao|chao de fabrica)\b/.test(norm)) {
    return 'production';
  }
  if (/\b(logistica|almoxarifado|estoque|expedicao|conferente|empilhadeira|separador)\b/.test(norm)) {
    return 'logistics';
  }
  if (/\b(manutencao|mecanica|eletrica|eletromecanica)\b/.test(norm)) {
    return 'maintenance';
  }
  if (/\b(administrativ|escritorio|recep|secretar|backoffice)\b/.test(norm)) {
    return 'administrative';
  }
  if (/\b(financeir|contab|fiscal|banc|tesouraria|faturamento)\b/.test(norm)) {
    return 'finance';
  }
  if (/\b(venda|vendedor|comercial|consultor|sdr|bdr|atendimento|caixa|loja)\b/.test(norm)) {
    return 'commercial';
  }
  if (/\b(rh|recursos humanos|gente|recrut|dp|departamento pessoal)\b/.test(norm)) {
    return 'hr';
  }
  if (/\b(saude|enferm|farmac|clinic|hospital|medic)\b/.test(norm)) {
    return 'health';
  }
  if (/\b(design|ux|ui|marketing|social media|publicidade|branding|criacao)\b/.test(norm)) {
    return 'creative';
  }
  if (/\b(juridic|advog|direito|compliance)\b/.test(norm)) {
    return 'legal';
  }
  if (/\b(desenvolvedor|programador|software|frontend|backend|fullstack|ti|tech|suporte tecnico|dados|bi)\b/.test(norm)) {
    return 'tech';
  }
  return 'general';
}

function inferRoleDefaultKeywords(title: string): string[] {
  const domain = classifyJobDomain(title);
  switch (domain) {
    case 'production':
      return [
        'Linha de Produção',
        'Controle de Qualidade',
        'Organização 5S',
        'Segurança do Trabalho',
        'Agilidade Operacional',
        'Metas de Produtividade',
        'Trabalho em Equipe',
        'Controle Emocional sob Pressão',
      ];
    case 'logistics':
      return [
        'Controle de Estoque e Expedição',
        'Conferência de Materiais',
        'Organização 5S',
        'Segurança do Trabalho',
        'Sistemas ERP',
        'Agilidade Operacional',
        'Trabalho em Equipe',
      ];
    case 'maintenance':
      return [
        'Operação e Manutenção',
        'Inspeção Técnica',
        'Segurança do Trabalho',
        'Organização 5S',
        'Leitura de Processos',
        'Trabalho em Equipe',
      ];
    case 'administrative':
      return [
        'Rotinas Administrativas',
        'Excel',
        'Pacote Office',
        'Sistemas ERP',
        'Controle de Documentos',
        'Atendimento ao Cliente',
        'Organização',
        'Comunicação Clara',
      ];
    case 'finance':
      return [
        'Excel',
        'Rotinas Administrativas',
        'Conciliação e Conferência',
        'Sistemas ERP',
        'Organização',
        'Atenção a Prazos',
      ];
    case 'commercial':
      return [
        'Comercial / Vendas',
        'Atendimento ao Cliente',
        'Negociação',
        'Marketing / CRM',
        'Comunicação Clara',
        'Metas e Indicadores',
      ];
    case 'hr':
      return [
        'Recursos Humanos',
        'Recrutamento e Seleção',
        'Comunicação Clara',
        'Organização',
        'Excel',
      ];
    case 'health':
      return [
        'Atendimento Humanizado',
        'Protocolos e Segurança',
        'Organização',
        'Trabalho em Equipe',
        'Controle Emocional sob Pressão',
      ];
    case 'creative':
      return [
        'UX / Experiência do Usuário',
        'Marketing / CRM',
        'Figma',
        'Comunicação Clara',
        'Design System',
      ];
    case 'legal':
      return [
        'Gestão Documental',
        'Conformidade e Compliance',
        'Redação Técnica',
        'Organização',
        'Controle de Prazos',
      ];
    case 'tech':
      return [
        'Git',
        'APIs REST',
        'SQL',
        'Testes Automatizados',
        'Metodologias Ágeis (Scrum/Kanban)',
      ];
    default:
      return [
        'Comunicação Clara',
        'Organização',
        'Trabalho em Equipe',
        'Resolução de Problemas',
        'Controle Emocional sob Pressão',
      ];
  }
}

function isTransferableOperationalSkill(skill: string, domain: JobDomain): number {
  const norm = normalizeText(skill);
  const isPureCode =
    /^(?:java|python|c\+\+|c#|php|typescript|javascript|react|node\.js|html5?|css3?|graphql|docker|kubernetes)$/i.test(
      norm.trim(),
    );
  const isDataCode = /(?:linguagens|java|python|c\+\+|c#|php|git|devops|api)/i.test(norm);

  if (domain === 'tech') {
    if (isPureCode || isDataCode || /(?:sql|power bi|suporte|hardware|software|erp)/.test(norm)) {
      return 4;
    }
    return 0;
  }

  if (domain === 'production' || domain === 'logistics' || domain === 'maintenance') {
    if (/(?:emocional|press[ãa]o|organiza|equipe|excel|erp|bling|hardware|estoque|expedi|qualidade|seguranca)/.test(norm)) {
      return 5;
    }
    if (isPureCode || isDataCode) return -3;
    return 1;
  }

  if (domain === 'administrative' || domain === 'finance' || domain === 'commercial') {
    if (/(?:excel|office|erp|bling|atendimento|marketplace|mercado livre|shopee|cliente|planilha|emocional|comunica|organiza)/.test(norm)) {
      return 5;
    }
    if (isPureCode || isDataCode) return -3;
    return 1;
  }

  return isPureCode ? -1 : 1;
}

/**
 * Resumo adaptado para a vaga — sempre ancorado nos dados REAIS do
 * candidato, nunca inventado.
 *
 * Regras de fidelidade (o bug que gerava currículos de outra pessoa):
 * - O objetivo declarado pelo candidato (ex.: "estágio em TI") NUNCA é
 *   descartado nem reescrito para outra área só porque a vaga é de outro
 *   domínio (ex.: adaptar para Jovem Aprendiz não transforma o candidato
 *   num estudante de 15 anos em busca do primeiro emprego).
 * - Sem texto declarado e sem experiência/formação/habilidades reais, o
 *   resumo fica VAZIO — nunca um texto genérico de persona.
 * - Nenhum nome, idade, empresa, cargo, data ou diploma é criado aqui:
 *   só se reutiliza o que já existe em `content`.
 */
function buildRoleAlignedSummary(
  content: ResumeContent,
  targetRole: string,
  targetCompany: string,
  domain: JobDomain,
  topMatched: string[],
  job: JobInput,
): string {
  // O objetivo é do candidato: usa ele como base do resumo quando existe.
  const baseText = (content.objective || '').trim() || content.summary.trim();

  const kwSentence =
    topMatched.length > 0
      ? job.language === 'en'
        ? ` Core alignment with ${topMatched.join(', ')}.`
        : job.language === 'es'
          ? ` Foco en ${topMatched.join(', ')}.`
          : ` Competências em destaque: ${topMatched.join(', ')}.`
      : '';

  if (baseText.length >= 30) {
    if (job.language === 'en') {
      return `Targeted for ${targetRole}${targetCompany}. ${baseText}${kwSentence}`;
    }
    if (job.language === 'es') {
      return `Orientado al puesto de ${targetRole}${targetCompany}. ${baseText}${kwSentence}`;
    }
    // O prefixo de tom NUNCA pode inflar o nível do candidato: para
    // quem declarou nível de entrada (aprendiz/estágio/trainee/júnior)
    // não há "Especialista" nem "atuação estratégica" — só a
    // candidatura, com as palavras dele.
    const entryLevel =
      isEntryLevelGoal(content.objective) || isEntryLevelGoal(job.title);
    const tonePrefix = entryLevel
      ? `Candidato(a) à vaga de ${targetRole}${targetCompany}.`
      : job.tone === 'executivo'
        ? `Profissional com atuação voltada para ${targetRole}${targetCompany}.`
        : job.tone === 'tecnico'
          ? `Profissional alinhado(a) aos requisitos técnicos de ${targetRole}${targetCompany}.`
          : job.tone === 'criativo'
            ? `Profissional orientado(a) a soluções e experiência do usuário para ${targetRole}${targetCompany}.`
            : `Foco direto na posição de ${targetRole}${targetCompany}.`;
    return `${tonePrefix} ${baseText}${kwSentence}`.trim();
  }

  // Sem objetivo nem resumo declarado: só dados reais (experiência,
  // formação, habilidades). Sem dado real nenhum, resumo vazio.
  const realTransferableSkills = content.skills
    .filter((s) => isTransferableOperationalSkill(s, domain) >= 1)
    .slice(0, 4);
  const seenHighlights = new Set<string>();
  const highlights: string[] = [];
  for (const candidate of [...topMatched, ...realTransferableSkills]) {
    const key = normalizeText(candidate);
    if (!seenHighlights.has(key)) {
      seenHighlights.add(key);
      highlights.push(candidate);
    }
    if (highlights.length >= 4) break;
  }
  const recentExp = content.experiences[0];
  const latestEdu = content.education[0];

  const backgroundClause = recentExp
    ? `Experiência prévia como ${recentExp.role}${recentExp.company ? ` (${recentExp.company})` : ''}.`
    : latestEdu && (latestEdu.institution || latestEdu.degree)
      ? `Formação: ${[latestEdu.degree, latestEdu.institution].filter(Boolean).join(' — ')}.`
      : '';

  if (!backgroundClause && highlights.length === 0) return '';

  const intro =
    job.language === 'en'
      ? `Candidate for ${targetRole}${targetCompany}.`
      : job.language === 'es'
        ? `Candidato(a) al puesto de ${targetRole}${targetCompany}.`
        : `Candidato(a) à vaga de ${targetRole}${targetCompany}.`;

  return [
    intro,
    highlights.length > 0
      ? job.language === 'en'
        ? `Practical strengths: ${highlights.join(', ')}.`
        : `Competências em destaque: ${highlights.join(', ')}.`
      : '',
    backgroundClause,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Defesa em profundidade contra invenção do modelo Gemini (servidor e
 * navegador usam o mesmo): cargo, empresa, local e datas SEMPRE vêm do
 * currículo original (por id); só os bullets podem vir reescritos.
 * Habilidades: só as que já existem no original, reordenadas.
 * O objetivo fica intacto (vem no spread de `content`).
 * O resumo adaptado passa pela guarda de sentido e coerência (frases
 * com fatos de outra área, empresa inventada ou métrica inventada
 * saem; sem nada válido, volta o resumo original). Os bullets passam
 * pela guarda de tópico (empresa inventada ou métrica inventada sai).
 */
export function sanitizeAdaptedContent(
  content: ResumeContent,
  adapted: {
    tailoredSummary?: string;
    tailoredSkills?: string[];
    tailoredExperiences?: ResumeContent['experiences'];
  },
  job?: Pick<JobInput, 'title' | 'company' | 'description'>,
): ResumeContent {
  const normalizeSkill = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const originalSkills = content.skills ?? [];
  const originalSkillKeys = new Set(originalSkills.map(normalizeSkill));
  const tailoredSkills = [
    ...(adapted.tailoredSkills ?? []).filter((s) =>
      originalSkillKeys.has(normalizeSkill(s)),
    ),
    ...originalSkills.filter(
      (s) =>
        !(adapted.tailoredSkills ?? []).some(
          (t) => normalizeSkill(t) === normalizeSkill(s),
        ),
    ),
  ];
  // Base normalizada para o casamento por id/índice: se o currículo base
  // veio com empresas juntadas, o casamento não pode herdar a junção.
  const baseExperiences = normalizeExperiences(content.experiences ?? []);
  const jobPhrases = job ? [job.title, job.company].filter(Boolean) : [];
  const mappedExperiences = (adapted.tailoredExperiences ?? []).map(
    (exp, idx) => {
      const original =
        baseExperiences.find((e) => e.id === exp.id) ??
        baseExperiences[idx];
      return {
        id: original?.id || exp.id || `exp-${idx}`,
        role: original?.role ?? exp.role,
        company: original?.company ?? exp.company,
        location: original?.location ?? exp.location ?? '',
        locationManual: Boolean(original?.locationManual),
        startDate: original?.startDate ?? exp.startDate ?? '',
        endDate: original?.endDate ?? exp.endDate ?? '',
        current: Boolean(original?.current ?? exp.current),
        bullets: (exp.bullets ?? []).filter((b) =>
          isBulletGrounded(b, content, jobPhrases),
        ),
      };
    },
  );
  // Passo de verificação: nenhuma empresa pode sair daqui juntada com
  // outra. Se o modelo devolveu tópicos-cabeçalho, eles são repartidos.
  const verifiedExperiences = normalizeExperiences(
    mappedExperiences.length > 0 ? mappedExperiences : baseExperiences,
  );
  // Resumo adaptado: guarda de sentido e coerência. Sem frase válida,
  // volta o resumo original — nunca um resumo inventado.
  let summary = content.summary;
  if (adapted.tailoredSummary?.trim()) {
    const guarded = sanitizeGeneratedText({
      original: `${content.summary} ${content.objective}`.trim(),
      generated: adapted.tailoredSummary,
      goalText: job?.title ?? '',
      content,
      allowedPhrases: jobPhrases,
    });
    if (guarded.text.trim()) summary = guarded.text;
  }
  return {
    ...content,
    summary,
    skills: tailoredSkills,
    experiences: verifiedExperiences,
  };
}

/**
 * Limpa o resto da saída do Adaptar (Gemini): matchedKeywords só com
 * termos que de fato existem no currículo (o resto é "ainda não
 * demonstrado", não "já tem"); changesSummary e interviewTips sem
 * empresa inventada nem métrica inventada.
 */
export function sanitizeAdaptedOutput(
  content: ResumeContent,
  adapted: {
    tailoredSummary?: string;
    tailoredSkills?: string[];
    tailoredExperiences?: ResumeContent['experiences'];
    matchedKeywords?: string[];
    changesSummary?: string[];
    interviewTips?: string[];
  },
  job: Pick<JobInput, 'title' | 'company' | 'description'>,
): {
  tailoredContent: ResumeContent;
  matchedKeywords: string[];
  changesSummary: string[];
  interviewTips: string[];
} {
  const tailoredContent = sanitizeAdaptedContent(content, adapted, job);
  const resumeText = normalizeText(flattenResumeText(content));
  const allowedText = [flattenResumeForMatch(content), job.title, job.company].join(' ');
  const cleanList = (items: string[] | undefined): string[] =>
    (items ?? []).filter(
      (item) =>
        item.trim() &&
        !mentionsUnknownCompany(item, allowedText) &&
        !mentionsUnknownMetric(item, flattenResumeForMatch(content)),
    );
  return {
    tailoredContent,
    matchedKeywords: (adapted.matchedKeywords ?? []).filter((kw) =>
      termMatchesText(kw, resumeText),
    ),
    changesSummary: cleanList(adapted.changesSummary),
    interviewTips: cleanList(adapted.interviewTips),
  };
}

export function adaptResumeLocally(
  content: ResumeContent,
  job: JobInput,
): Omit<AdaptedResumeResult, 'id' | 'createdAt'> {
  // Passada 1 da análise (identificar → repartir → verificar): cada
  // empresa é identificada e separada ANTES de adaptar. Adaptar nunca
  // começa com empresas juntadas — qualidade antes de velocidade.
  content = {
    ...content,
    experiences: analyzeResumeCompanies(content).experiences,
  };
  const hasDescription = job.description.trim().length >= 20;
  const extracted = extractKeywords(
    `${job.title}\n${job.description}`,
    22,
  );
  const jobKeywords = hasDescription
    ? extracted
    : Array.from(new Set([...extracted, ...inferRoleDefaultKeywords(job.title)])).slice(0, 14);
  const resumeText = normalizeText(flattenResumeText(content));

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of jobKeywords) {
    if (termMatchesText(kw, resumeText)) {
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  const totalKw = Math.max(1, jobKeywords.length);
  const matchRatio = matchedKeywords.length / totalKw;
  const baseAnalysis = analyzeResumeLocally(content);
  // Mesmo cálculo do card da vaga (scoreJobMatch): o "Antes" da aba
  // Adaptar tem que ser igual ao % de match do card.
  const beforeScore = scoreJobMatch(
    `${job.title}\n${job.description}`,
    content,
  ).matchScore;

  const domain = classifyJobDomain(job.title, job.description);

  // Reordena habilidades priorizando match com a vaga + transferibilidade real ao cargo
  const sortedSkills = [...content.skills].sort((a, b) => {
    const aMatched = matchedKeywords.some(
      (kw) => termMatchesText(kw, normalizeText(a)) || termMatchesText(a, normalizeText(kw)),
    )
      ? 6
      : 0;
    const bMatched = matchedKeywords.some(
      (kw) => termMatchesText(kw, normalizeText(b)) || termMatchesText(b, normalizeText(kw)),
    )
      ? 6
      : 0;
    const aScore = aMatched + isTransferableOperationalSkill(a, domain);
    const bScore = bMatched + isTransferableOperationalSkill(b, domain);
    return bScore - aScore;
  });

  const topMatched = matchedKeywords.slice(0, 6);
  const rawRole = job.title.trim() || 'a posição desejada';
  const targetRole = rawRole.length > 0 ? toTitleCasePt(rawRole) : 'Posição Alvo';
  const targetCompany = job.company.trim() ? ` na ${job.company.trim()}` : '';

  const tailoredSummary = buildRoleAlignedSummary(
    content,
    targetRole,
    targetCompany,
    domain,
    topMatched,
    job,
  );

  // Reordena bullets dentro de cada experiência colocando os mais aderentes à vaga no topo
  const tailoredExperiences: ExperienceItem[] = content.experiences.map((exp) => {
    const rankedBullets = [...exp.bullets].sort((a, b) => {
      const scoreBullet = (bullet: string): number => {
        const norm = normalizeText(bullet);
        let hits = 0;
        for (const kw of matchedKeywords) {
          if (termMatchesText(kw, norm)) hits += 2;
        }
        if (/\d+%|\d+/.test(bullet)) hits += 1;
        return hits;
      };
      return scoreBullet(b) - scoreBullet(a);
    });
    return {
      ...exp,
      bullets: rankedBullets,
    };
  });
  // Passo de verificação do resultado adaptado: nenhuma empresa pode
  // sair daqui juntada com outra, mesmo que a reordenação tenha
  // embaralhado os tópicos.
  const verifiedTailoredExperiences =
    normalizeExperiences(tailoredExperiences);

  const tailoredContent: ResumeContent = {
    ...content,
    summary: tailoredSummary.trim(),
    skills: sortedSkills,
    experiences: verifiedTailoredExperiences,
  };

  const kwScoreAfter = Math.min(96, Math.max(baseAnalysis.subScores.keywords, Math.round(52 + matchRatio * 44)));
  const structureAfter = Math.min(97, baseAnalysis.subScores.structure + 4);
  const clarityAfter = Math.min(95, baseAnalysis.subScores.clarity + 6);
  const afterScore = Math.max(
    beforeScore + 8,
    Math.min(96, Math.round(kwScoreAfter * 0.4 + structureAfter * 0.3 + clarityAfter * 0.3)),
  );

  const changesSummary: string[] = [
    `Título e resumo reorientados diretamente para "${targetRole}"${targetCompany ? ` (${job.company.trim()})` : ''}, mantendo o objetivo declarado no currículo e destacando competências compatíveis.`,
    `Habilidades reordenadas por relevância ao cargo para colocar no topo os termos e competências mais aderentes à vaga.`,
    `Conquistas das experiências reorganizadas para priorizar entregas mensuráveis relacionadas ao escopo da vaga.`,
  ];

  const interviewTips: string[] = [
    topMatched.length > 0
      ? `Prepare exemplos reais (situação, ação e resultado numérico) envolvendo ${topMatched.slice(0, 3).join(', ')}.`
      : 'Traga 2 ou 3 casos reais de disciplina, pontualidade e trabalho em equipe das suas experiências anteriores.',
    missingKeywords.length > 0
      ? hasDescription
        ? `A vaga valoriza ${missingKeywords.slice(0, 3).join(', ')}; demonstre disposição prática para aprender rapidamente e seguir padrões operacionais.`
        : `Requisitos típicos para o cargo incluem ${missingKeywords.slice(0, 3).join(', ')}; demonstre disposição prática para aprender rapidamente e seguir padrões operacionais.`
      : 'Você cobre os principais requisitos citados; foque em demonstrar comprometimento e entrega prática.',
    `Pesquise como atua ${job.company.trim() ? `a empresa ${job.company.trim()}` : 'a empresa'} e conecte sua rotina e agilidade com a demanda da área.`,
  ];

  return {
    job,
    tailoredHeadline: targetRole,
    tailoredContent,
    beforeScore,
    afterScore,
    subScores: {
      keywords: kwScoreAfter,
      structure: structureAfter,
      clarity: clarityAfter,
    },
    matchedKeywords,
    missingKeywords,
    changesSummary,
    interviewTips,
    engine: 'local',
  };
}

/** Normaliza para comparação (minúsculas, sem acento). */
function normForMatch(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** O texto original já menciona este fato? (evita repetição na expansão). */
function mentions(text: string, key: string): boolean {
  const needle = normForMatch(key);
  if (!needle) return false;
  return normForMatch(text).includes(needle);
}

function lowerFirst(value: string): string {
  if (!value) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}

/**
 * Frases de expansão construídas SOMENTE com fatos reais do currículo,
 * na ordem: experiência mais recente, outras experiências, tarefas da
 * mais recente, habilidades, formação. Frases cujos fatos já aparecem
 * no texto original são puladas. Nada aqui inventa empresas, cargos,
 * habilidades ou cursos.
 */
/**
 * Frases de fatos reais do currículo para expandir um texto — SÓ com
 * fatos diretamente relevantes e coerentes com o objetivo declarado
 * (mesma área, mesmo nível). Fato de outra área sem relação não entra;
 * afirmação de senioridade não entra para objetivo de entrada. As
 * frases lêem como continuação do que o candidato escreveu.
 */
function buildFactSentences(
  content: ResumeContent,
  originalText: string,
  goalText: string,
): string[] {
  const sentences: string[] = [];
  const experiences = (content.experiences ?? []).filter(
    (e) => e.role?.trim() || e.company?.trim(),
  );
  // Só experiências coerentes com o objetivo: a relevância é julgada
  // com cargo + empresa + tarefas juntos (as tarefas desambiguam o
  // cargo — "Assistente técnico" de suporte é TI; de outra área, não).
  const relevantExps = experiences.filter((e) =>
    isFactRelevantToGoal(
      `${e.role ?? ''} ${e.company ?? ''} ${(e.bullets ?? []).join(' ')}`,
      goalText,
    ),
  );
  const first = relevantExps[0];
  if (first) {
    const role = first.role?.trim() ?? '';
    const company = first.company?.trim() ?? '';
    const firstCovered =
      (role && mentions(originalText, role)) ||
      (company && mentions(originalText, company));
    if (!firstCovered) {
      if (role && company) {
        sentences.push(`Tenho experiência como ${role} na ${company}.`);
      } else if (role) {
        sentences.push(`Tenho experiência como ${role}.`);
      } else {
        sentences.push(`Tenho experiência na ${company}.`);
      }
    }
    // Outras experiências relevantes (até 2) numa só frase.
    const others = relevantExps.slice(1, 3).filter((e) => {
      const c = e.company?.trim() ?? '';
      const r = e.role?.trim() ?? '';
      if (c && mentions(originalText, c)) return false;
      if (r && mentions(originalText, r)) return false;
      return Boolean(c || r);
    });
    if (others.length > 0) {
      const parts = others.map((e) => {
        const r = e.role?.trim() ?? '';
        const c = e.company?.trim() ?? '';
        return r && c ? `como ${r} na ${c}` : r ? `como ${r}` : `na ${c}`;
      });
      sentences.push(`Também atuei ${parts.join(' e ')}.`);
    }
    // Tarefas da experiência mais recente (até 3), só as coerentes
    // com o objetivo — tarefa de outra área não entra. Cada tarefa é
    // quebrada nos "e" internos ("atendimento e caixa" vira duas
    // tarefas) para a frase ler com vírgulas, não com "e ... e ... e".
    const bullets = (first.bullets ?? [])
      .filter(Boolean)
      .filter((b) => isFactRelevantToGoal(b, goalText))
      .slice(0, 3);
    if (bullets.length > 0 && !(company && mentions(originalText, company))) {
      const tasks = bullets
        .flatMap((b) =>
          b
            .replace(/[.;]$/, '')
            .trim()
            .split(/\s+e\s+/i)
            .map((part) => lowerFirst(part.trim())),
        )
        .filter(Boolean)
        .slice(0, 4);
      const joined =
        tasks.length === 1
          ? tasks[0]
          : tasks.length === 2
            ? `${tasks[0]} e ${tasks[1]}`
            : `${tasks.slice(0, -1).join(', ')} e ${tasks[tasks.length - 1]}`;
      sentences.push(`Atuei com ${joined}.`);
    }
  }
  // Habilidades: só as coerentes com o objetivo (até 3).
  const skills = (content.skills ?? [])
    .filter(Boolean)
    .filter((s) => isFactRelevantToGoal(s, goalText))
    .slice(0, 3);
  if (skills.length > 0 && !mentions(originalText, skills[0])) {
    const joined =
      skills.length === 1
        ? skills[0]
        : skills.length === 2
          ? `${skills[0]} e ${skills[1]}`
          : `${skills.slice(0, -1).join(', ')} e ${skills[skills.length - 1]}`;
    sentences.push(`Minhas principais habilidades incluem ${joined}.`);
  }
  // Formação: só se for coerente com o objetivo.
  const edu = (content.education ?? []).find(
    (e) =>
      e.degree?.trim() &&
      isFactRelevantToGoal(`${e.degree} ${e.institution ?? ''}`, goalText),
  );
  if (edu) {
    const degree = edu.degree.trim();
    const institution = edu.institution?.trim() ?? '';
    const period = `${edu.period ?? ''} ${edu.details ?? ''}`;
    const covered =
      mentions(originalText, degree) ||
      (institution ? mentions(originalText, institution) : false);
    // "Curso de Excel" quando Excel já entrou nas habilidades: a
    // formação não acrescenta nada — pular evita repetir a ideia.
    const degreeCore = degree.replace(/^curso\s+de\s+/i, '').trim();
    const alreadyInSkills = skills.some(
      (s) => mentions(degreeCore, s) || mentions(s, degreeCore),
    );
    if (!covered && !alreadyInSkills) {
      if (/cursando|em curso|atual/i.test(period)) {
        sentences.push(
          institution
            ? `Curso ${degreeCore} na ${institution}.`
            : `Estou cursando ${degreeCore}.`,
        );
      } else if (/conclu/i.test(period)) {
        sentences.push(
          institution
            ? `Concluí ${degreeCore} na ${institution}.`
            : `Concluí ${degreeCore}.`,
        );
      } else {
        sentences.push(
          institution
            ? `Tenho formação em ${degreeCore} na ${institution}.`
            : `Tenho formação em ${degreeCore}.`,
        );
      }
    }
  }
  return sentences;
}

/**
 * Expande um texto até o mínimo do tamanho escolhido, usando só fatos
 * reais do currículo DIRETAMENTE relevantes e coerentes com o objetivo
 * declarado (ver buildFactSentences). Sem fato coerente, não expande —
 * e avisa na nota em vez de forçar. O teto do tamanho continua
 * valendo (corte por frases inteiras).
 */
function expandToLength(
  text: string,
  length: TextLength | undefined,
  content: ResumeContent | undefined,
  goalText: string,
): {
  text: string;
  expanded: boolean;
  reachedMin: boolean;
  hasFacts: boolean;
  relevantFacts: number;
  addedSentences: string[];
} {
  const meta = length ? getTextLengthMeta(length) : undefined;
  const minWords = meta?.minWords ?? 0;
  const words = countWords(text);
  const hasFacts = Boolean(
    content &&
      ((content.experiences ?? []).length > 0 ||
        (content.skills ?? []).length > 0 ||
        (content.education ?? []).length > 0),
  );
  const none = {
    text,
    expanded: false,
    reachedMin: words >= minWords,
    hasFacts,
    relevantFacts: 0,
    addedSentences: [] as string[],
  };
  if (!meta || minWords === 0 || words >= minWords || !content) {
    return none;
  }
  const sentences = buildFactSentences(content, text, goalText);
  if (sentences.length === 0) {
    return none;
  }
  let expanded = text;
  // Fecha a frase original com ponto antes de acrescentar as frases de
  // fatos — senão o texto vira uma frase só ("Estagiário Tenho...").
  if (!/[.!?…:;]$/.test(expanded)) expanded = `${expanded}.`;
  let used = 0;
  for (const sentence of sentences) {
    if (countWords(expanded) >= minWords) break;
    expanded = `${expanded} ${sentence}`;
    used++;
  }
  // Aqui `length` é garantido: sem tamanho, a função já retornou no
  // início (meta indefinido). O `!` é só para o TypeScript enxergar.
  const { text: sized } = trimTextToLength(expanded, length!);
  // Frases acrescentadas que sobreviveram ao teto do tamanho.
  const originalNorm = text.replace(/\s+/g, ' ').trim();
  const addedSentences = splitSentences(sized).filter(
    (s) => !originalNorm.includes(s.replace(/\s+/g, ' ').trim()),
  );
  return {
    text: sized,
    expanded: used > 0,
    reachedMin: countWords(sized) >= minWords,
    hasFacts: true,
    relevantFacts: sentences.length,
    addedSentences,
  };
}

/**
 * Expansão explícita com dados do currículo ("Expandir com meus dados").
 * NÃO se aplica ao objetivo (ele é só o que o candidato declarou) nem
 * aos tópicos (completar um tópico inventaria realizações). Para o
 * resumo, devolve o texto expandido e as frases que serão acrescentadas,
 * para a tela mostrar antes e só aplicar se ele confirmar.
 */
export function expandSectionWithFacts(
  section: ImproveSection,
  text: string,
  length: TextLength | undefined,
  content: ResumeContent | undefined,
): {
  expandedText: string;
  addedSentences: string[];
  canExpand: boolean;
  notes: string;
} {
  const trimmed = (text || '').trim();
  if (section === 'objective') {
    return {
      expandedText: trimmed,
      addedSentences: [],
      canExpand: false,
      notes:
        'A expansão com dados do currículo não se aplica ao objetivo — ele é só o que você declarou que quer. Use "Melhorar com IA", que só acrescenta o que for ligado ao seu objetivo.',
    };
  }
  if (section === 'bullets') {
    return {
      expandedText: trimmed,
      addedSentences: [],
      canExpand: false,
      notes: 'Tópicos não são expandidos: completar um tópico inventaria realizações.',
    };
  }
  if (!trimmed) {
    return {
      expandedText: '',
      addedSentences: [],
      canExpand: false,
      notes:
        'Escreva primeiro o resumo — a expansão só usa o que você já escreveu, sem inventar.',
    };
  }
  if (!content) {
    return {
      expandedText: trimmed,
      addedSentences: [],
      canExpand: false,
      notes: 'Sem currículo carregado para expandir.',
    };
  }
  const expanded = expandToLength(
    trimmed,
    length,
    content,
    goalTextForContent(content),
  );
  if (expanded.addedSentences.length === 0) {
    return {
      expandedText: trimmed,
      addedSentences: [],
      canExpand: false,
      notes:
        'Não há no currículo fatos ligados ao seu objetivo para acrescentar — escreva mais sobre você.',
    };
  }
  return {
    expandedText: expanded.text,
    addedSentences: expanded.addedSentences,
    canExpand: true,
    notes: `Acrescenta ${expanded.addedSentences.length} frase(s) com fatos do seu currículo ligados ao seu objetivo.`,
  };
}

export function improveSectionLocally(
  section: ImproveSection,
  text: string,
  instruction?: string,
  length?: TextLength,
  content?: ResumeContent,
): { improvedText: string; notes: string; engine: 'local' } {
  const trimmed = text.trim();
  if (!trimmed) {
    // Seção vazia fica vazia: a IA não inventa um texto para o candidato.
    return {
      improvedText: '',
      notes:
        'Escreva primeiro o texto desta seção — a IA só melhora o que você já escreveu, sem inventar conteúdo.',
      engine: 'local',
    };
  }

  const focusNote = instruction?.trim()
    ? ` Direcionamento aplicado: ${instruction.trim()}.`
    : '';
  const lengthNote = length
    ? ` Tamanho ${getTextLengthMeta(length).label.toLowerCase()} aplicado (${getTextLengthMeta(length).hint}).`
    : '';

  if (section === 'objective') {
    // Objetivo é o que o candidato DECLAROU que quer: só clareza e
    // tamanho. Nada de sufixo de resultados nem de mudança de área,
    // cargo ou nível — e nada inventado. Quando está abaixo do mínimo
    // do tamanho, completa SÓ com fatos diretamente ligados ao objetivo
    // declarado (mesma área, mesmo nível); sem fato coerente, fica
    // curto e avisa honestamente em vez de forçar.
    const cleaned = trimmed.replace(/\s+/g, ' ');
    const expanded = expandToLength(cleaned, length, content, cleaned);
    const { text: sized, trimmed: wasTrimmed } = length
      ? trimTextToLength(expanded.text, length)
      : { text: expanded.text, trimmed: false };
    const meta = length ? getTextLengthMeta(length) : undefined;
    const expandNote = expanded.expanded
      ? ` Expandido com experiências e habilidades ligadas ao seu objetivo (${countWords(sized)} palavras).`
      : '';
    const shortNote =
      meta && meta.minWords > 0 && !expanded.reachedMin
        ? expanded.relevantFacts === 0
          ? ` Ficou com ${countWords(sized)} palavras: nenhuma experiência ou habilidade do currículo tem relação direta com este objetivo — escreva mais sobre o que você quer.`
          : ` Não chegou a ${meta.minWords} palavras — as experiências ligadas ao seu objetivo não bastaram para completar o tamanho.`
        : '';
    return {
      improvedText: sized,
      notes: `Objetivo mantido como você declarou, só com mais clareza.${expandNote}${shortNote}${wasTrimmed ? ' Encurtado para caber no tamanho escolhido.' : ''}${focusNote}${lengthNote}`,
      engine: 'local',
    };
  }

  if (section === 'summary') {
    // Resumo: só reescreve o que o candidato já escreveu, com mais
    // clareza e fluidez — NUNCA acrescenta fatos sozinho. Se estiver
    // abaixo do mínimo do tamanho, avisa e deixa curto; quem quiser
    // completar usa "Expandir com meus dados" (opção explícita, com
    // prévia do que será acrescentado).
    const cleaned = trimmed.replace(/\s+/g, ' ');
    const { text: sized, trimmed: wasTrimmed } = length
      ? trimTextToLength(cleaned, length)
      : { text: cleaned, trimmed: false };
    const meta = length ? getTextLengthMeta(length) : undefined;
    const words = countWords(sized);
    const shortNote =
      meta && meta.minWords > 0 && words < meta.minWords
        ? ` Seu resumo tem ${words} palavras — abaixo do ${meta.label.toLowerCase()} (${meta.hint}). Escreva mais sobre você, ou toque em "Expandir com meus dados".`
        : '';
    return {
      improvedText: sized,
      notes: `Clareza e fluidez aprimoradas no resumo.${shortNote}${wasTrimmed ? ' Encurtado para caber no tamanho escolhido.' : ''}${focusNote}${lengthNote}`,
      engine: 'local',
    };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.replace(/^[•●\-*▪◦]\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const capitalized = line.charAt(0).toUpperCase() + line.slice(1);
      return capitalized.endsWith('.') ? capitalized : `${capitalized}.`;
    });

  if (!length) {
    return {
      improvedText: lines.join('\n'),
      notes: 'Tópicos padronizados com início em letra maiúscula e pontuação objetiva.',
      engine: 'local',
    };
  }
  // Tamanho das conquistas: total de palavras de todos os tópicos.
  const joined = lines.join(' ');
  const { text: sized, trimmed: wasTrimmed } = trimTextToLength(joined, length);
  const sizedLines = sized
    .split(/(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    improvedText: sizedLines.join('\n'),
    notes: `Tópicos padronizados com início em letra maiúscula e pontuação objetiva.${wasTrimmed ? ' Encurtados para caber no tamanho escolhido.' : ''}${lengthNote}`,
    engine: 'local',
  };
}

export function generateCoverLetterLocally(
  content: ResumeContent,
  job: Pick<JobInput, 'title' | 'company' | 'description' | 'language'>,
  tone: CoverLetter['tone'],
): Omit<CoverLetter, 'id' | 'createdAt'> {
  const company = job.company.trim() || 'sua equipe';
  const role = job.title.trim() || 'a posição aberta';
  const jobKeywords = extractKeywords(`${job.title}\n${job.description}`, 12);
  const resumeText = normalizeText(flattenResumeText(content));
  const matched = jobKeywords.filter((kw) => termMatchesText(kw, resumeText)).slice(0, 4);
  const recentExp = content.experiences[0];

  const highlightExp =
    recentExp && recentExp.bullets[0]
      ? `Na minha experiência mais recente como ${recentExp.role}${recentExp.company ? ` (${recentExp.company})` : ''}, ${recentExp.bullets[0].replace(/\.$/, '').toLowerCase()}.`
      : recentExp
        ? `Minha experiência mais recente foi como ${recentExp.role}${recentExp.company ? ` (${recentExp.company})` : ''}.`
        : '';

  const skillsPhrase =
    matched.length > 0
      ? matched.join(', ')
      : content.skills.slice(0, 4).join(', ');

  const skillsSentence =
    skillsPhrase.length > 0 ? ` com experiência prática em ${skillsPhrase}` : '';

  if (job.language === 'en') {
    return {
      jobTitle: role,
      company,
      tone,
      subject: `Application for ${role} — ${company}`,
      body: `Dear Hiring Team at ${company},\n\nI am writing to express my strong interest in the ${role} position${skillsSentence}. I am excited about the opportunity to contribute to your team's upcoming goals.\n\n${content.summary || content.objective || ''}\n\nI would welcome the chance to discuss how my background aligns with ${company}'s needs.\n\nBest regards,\n[Seu Nome]`,
      engine: 'local',
    };
  }

  const opening =
    tone === 'caloroso'
      ? `Olá, time da ${company}! Acompanho com entusiasmo o trabalho de vocês e fiquei muito animado(a) ao ver a oportunidade para ${role}.`
      : tone === 'direto'
        ? `Prezados(as) da ${company}, apresento minha candidatura à vaga de ${role}${skillsSentence ? `, unindo prática comprovada em ${skillsPhrase}` : ''}.`
        : `Prezados(as) recrutadores(as) da ${company},\n\nVenho por meio desta apresentar minha candidatura para a vaga de ${role}.`;

  const trajectory = skillsPhrase
    ? `Minha trajetória combina atuação prática em ${skillsPhrase} com foco constante em resultados reais para o usuário e para o negócio.`
    : 'Minha trajetória é marcada por foco constante em resultados reais para o usuário e para o negócio.';

  // Fechamento ancorado em fatos reais (experiência mais recente +
  // habilidades do currículo): sem frase genérica vazia sobre "facilidade
  // em trabalhar em equipe" ou "aprender rápido" — o que vale é o que
  // ele de fato já fez.
  const closing = recentExp
    ? `Acredito que essa bagagem — especialmente como ${recentExp.role}${recentExp.company ? ` na ${recentExp.company}` : ''}${skillsPhrase ? `, com prática em ${skillsPhrase}` : ''} — dialoga diretamente com os desafios descritos para ${role} na ${company}.`
    : `Acredito que essa bagagem dialoga diretamente com os desafios descritos para ${role} na ${company}.`;

  const body = `${opening}

${trajectory}${highlightExp ? ` ${highlightExp}` : ''}

${closing}

Fico à disposição para conversarmos em uma entrevista sobre como posso contribuir desde as primeiras semanas.

Atenciosamente,
[Seu Nome]`;

  return {
    jobTitle: role,
    company,
    tone,
    subject: `Candidatura para ${role} — ${company}`,
    body,
    engine: 'local',
  };
}
