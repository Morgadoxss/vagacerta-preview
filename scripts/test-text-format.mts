/**
 * Formato "Texto corrido" / "Em tópicos" por campo do currículo.
 *
 * - dividir por frases/linhas para virar tópicos e juntar com espaços
 *   para virar texto não muda as palavras (só o formato);
 * - texto curto demais para tópicos (1 tópico só) continua parágrafo;
 * - padrões por campo: corrido para objetivo/resumo, tópicos para
 *   experiências/formação/habilidades;
 * - validação de valores inválidos.
 *
 * Uso: npx tsx scripts/test-text-format.mts
 */
import {
  DEFAULT_TEXT_FORMATS,
  formatEducationAsText,
  formatSkillsAsText,
  formatText,
  getTextFormat,
  isTextFormat,
  joinTopicsAsText,
  splitIntoTopics,
} from '../shared/textFormat.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`ok - ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`FALHOU - ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

const SUMMARY =
  'Atendimento ao cliente e operação de caixa na Subway. Preparo de lanches e organização do salão. Apoio administrativo e atendimento a chamados na Aristech.';

// --- dividir e juntar preservam as palavras ---
const topics = splitIntoTopics(SUMMARY);
check('resumo vira 3 tópicos', topics.length === 3, topics.join(' | '));
check(
  'tópicos mantêm as frases inteiras',
  topics[0].startsWith('Atendimento ao cliente') && topics[2].includes('Aristech'),
  topics.join(' | '),
);
const rejoined = joinTopicsAsText(topics);
check(
  'juntar tópicos devolve o mesmo texto',
  rejoined === SUMMARY,
  rejoined,
);
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
check(
  'ida e volta não muda a contagem de palavras',
  words(joinTopicsAsText(splitIntoTopics(SUMMARY))) === words(SUMMARY),
);

// --- formatText: parágrafo ou tópicos ---
const asTopics = formatText(SUMMARY, 'topicos');
check('formato tópicos vira lista', asTopics.kind === 'topics' && asTopics.topics.length === 3);
check('formato tópicos não marca fallback', asTopics.fellBack === false);
const asText = formatText(SUMMARY, 'corrido');
check('formato corrido vira parágrafo', asText.kind === 'paragraph');
check(
  'formato corrido não divide em tópicos (o texto original é mostrado)',
  asText.topics.length === 0 && asText.fellBack === false,
);

const short = 'Busco oportunidade como Jovem Aprendiz/Estagiário.';
const shortTopics = formatText(short, 'topicos');
check(
  'texto curto (1 tópico) continua parágrafo',
  shortTopics.kind === 'paragraph' && shortTopics.fellBack === true,
  JSON.stringify(shortTopics),
);
check(
  'texto vazio não vira tópico',
  formatText('', 'topicos').kind === 'paragraph',
);

// --- padrões por campo ---
check('padrão do objetivo é corrido', DEFAULT_TEXT_FORMATS.objective === 'corrido');
check('padrão do resumo é corrido', DEFAULT_TEXT_FORMATS.summary === 'corrido');
check('padrão das experiências é tópicos', DEFAULT_TEXT_FORMATS.experiences === 'topicos');
check('padrão da formação é tópicos', DEFAULT_TEXT_FORMATS.education === 'topicos');
check('padrão das habilidades é tópicos', DEFAULT_TEXT_FORMATS.skills === 'topicos');

// --- validação e fallback ---
check('isTextFormat aceita corrido e topicos', isTextFormat('corrido') && isTextFormat('topicos'));
check('isTextFormat rejeita inválido', !isTextFormat('lista') && !isTextFormat(''));
check(
  'getTextFormat usa o padrão quando ausente',
  getTextFormat(undefined, 'corrido') === 'corrido',
);
check(
  'getTextFormat rejeita valor inválido e usa o padrão',
  getTextFormat('lista' as never, 'topicos') === 'topicos',
);
check(
  'getTextFormat respeita a escolha salva',
  getTextFormat('topicos', 'corrido') === 'topicos',
);

// --- formação e habilidades como texto ---
const educationText = formatEducationAsText([
  {
    degree: 'Ensino Médio Técnico em Administração',
    institution: 'Escola Luiz Bianconi',
    period: 'cursando - 2º ano',
  },
  { degree: 'Curso de Excel', institution: '', period: '40h' },
]);
check(
  'formação em texto junta grau, instituição e período',
  educationText.includes('Ensino Médio Técnico em Administração') &&
    educationText.includes('Escola Luiz Bianconi') &&
    educationText.includes('cursando - 2º ano') &&
    educationText.includes('Curso de Excel (40h)'),
  educationText,
);
check(
  'habilidades em texto usam " • "',
  formatSkillsAsText(['Excel', 'Pacote Office']) === 'Excel  •  Pacote Office',
);

// --- quebras de linha também viram tópicos ---
const multiline = 'Atendimento ao cliente.\nOperação de caixa.\nOrganização do salão.';
check(
  'linhas separadas viram tópicos',
  splitIntoTopics(multiline).length === 3,
  splitIntoTopics(multiline).join(' | '),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
