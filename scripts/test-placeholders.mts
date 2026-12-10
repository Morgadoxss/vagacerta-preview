/**
 * Placeholders de exemplo (de fundo) no editor manual: Objetivo x Resumo.
 *
 * Muita gente confunde os dois campos e inverte sem perceber. A correção é
 * só visual: cada campo vazio mostra um exemplo cinza de fundo (atributo
 * `placeholder`), que some quando a pessoa digita — nunca é conteúdo
 * pré-preenchido e nunca é salvo como dado do currículo. Cada campo ganhou
 * também uma frase curta de ajuda explicando, em português simples, o que
 * vai ali:
 * - Objetivo: o que a pessoa QUER (cargo/área que está buscando).
 * - Resumo: o que a pessoa JÁ SABE FAZER (experiência e habilidades).
 *
 * Os exemplos são genéricos: não usam dados de nenhuma pessoa real (nem do
 * Guilherme, nem do João Pedro, nem da Mariana) e não citam empresas reais.
 *
 * Parte dos testes é estrutural (o React não roda aqui): lê o fonte do
 * editor e confirma que os placeholders e as frases de ajuda existem, são
 * diferentes entre si e não viram conteúdo salvo.
 *
 * Uso: npx tsx scripts/test-placeholders.mts
 */
import { readFileSync } from 'node:fs';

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
    console.log(`FALHOU - ${name}${detail ? ` (${detail})` : ''}`);
  }
}

const resumePage = readFileSync('src/pages/ResumePage.tsx', 'utf-8');
const localEngine = readFileSync('shared/localEngine.ts', 'utf-8');
// O JSX quebra as frases em várias linhas: colapsa o espaço em branco
// para comparar o texto corrido.
const resumePageFlat = resumePage.replace(/\s+/g, ' ');

const OBJECTIVE_PLACEHOLDER = 'Ex.: Atuar como Auxiliar Administrativo';
const SUMMARY_PLACEHOLDER =
  'Ex.: Profissional com 2 anos de experiência em atendimento ao cliente e organização de loja. Ágil, organizado e com facilidade para lidar com pessoas.';
const BULLETS_PLACEHOLDER = 'Ex.: Atendimento a clientes e operação de caixa';

// Conta em quantos lugares a string aparece no fonte do editor.
function countIn(haystack: string, needle: string) {
  return haystack.split(needle).length - 1;
}

// --- os placeholders existem e são de fundo (atributo placeholder) ---
check(
  'placeholder do Objetivo existe e mostra o que a pessoa quer (cargo desejado)',
  resumePage.includes(`placeholder="${OBJECTIVE_PLACEHOLDER}"`),
);
check(
  'placeholder do Resumo existe e é um mini exemplo de resumo (experiência + habilidade)',
  resumePage.includes(`placeholder="${SUMMARY_PLACEHOLDER}"`),
);
check(
  'placeholders de Objetivo e Resumo são diferentes entre si',
  OBJECTIVE_PLACEHOLDER !== SUMMARY_PLACEHOLDER &&
    !SUMMARY_PLACEHOLDER.includes('Atuar como Auxiliar Administrativo'),
);
check(
  'placeholder do Objetivo fala de objetivo (cargo/área desejada), não de experiência',
  /Atuar como/.test(OBJECTIVE_PLACEHOLDER) &&
    !/anos de experiência|experiência em/.test(OBJECTIVE_PLACEHOLDER),
);
check(
  'placeholder do Resumo fala de experiência e habilidade, não de objetivo',
  /anos de experiência/.test(SUMMARY_PLACEHOLDER) &&
    /organizado|facilidade/.test(SUMMARY_PLACEHOLDER) &&
    !/Atuar como|busca de oportunidade como/.test(SUMMARY_PLACEHOLDER),
);

// --- as frases de ajuda explicam a diferença de primeira ---
check(
  'ajuda do Objetivo deixa claro que ali vai o que a pessoa QUER',
  resumePageFlat.includes('Aqui vai o que você QUER: o cargo e a área que você está buscando.'),
);
check(
  'ajuda do Objetivo exclui o outro lado (não é o que já fez)',
  resumePageFlat.includes('Não é o que você já fez — é o que você quer fazer.'),
);
check(
  'ajuda do Resumo deixa claro que ali vai o que a pessoa JÁ SABE FAZER',
  resumePageFlat.includes('Aqui vai o que você JÁ SABE FAZER: sua experiência e suas habilidades até hoje.'),
);
check(
  'ajuda do Resumo exclui o outro lado (não é o que quer)',
  resumePageFlat.includes('Não é o que você quer — é o que você já fez.'),
);
check(
  'as duas ajudas são espelho uma da outra (QUER x JÁ SABE FAZER)',
  resumePage.includes('o que você QUER') &&
    resumePage.includes('o que você JÁ SABE FAZER'),
);

// --- o placeholder nunca vira conteúdo salvo ---
check(
  'cada exemplo aparece uma única vez no editor, só dentro do atributo placeholder',
  countIn(resumePage, OBJECTIVE_PLACEHOLDER) === 1 &&
    countIn(resumePage, SUMMARY_PLACEHOLDER) === 1 &&
    countIn(resumePage, BULLETS_PLACEHOLDER) === 1,
);
check(
  'o valor dos campos continua ligado ao conteúdo real, não ao exemplo',
  resumePage.includes('value={content.objective}') &&
    resumePage.includes('value={content.summary}') &&
    !resumePage.includes('value={content.objective ||') &&
    !resumePage.includes('value={content.summary ||'),
);
check(
  'campo vazio continua avisando "escreva primeiro" em vez de usar o exemplo',
  resumePage.includes('Escreva primeiro o seu objetivo') &&
    resumePage.includes('Escreva primeiro o seu resumo') &&
    localEngine.includes('Escreva primeiro o texto desta seção'),
);

// --- os exemplos são genéricos: nada de pessoa real ---
const forbidden = [
  'Guilherme',
  'João Pedro',
  'Mariana',
  'Nadir',
  'Sniper',
  'Subway',
  'Obento',
  'Aristech',
  'Bianconi',
  'B4B',
];
check(
  'exemplos e ajudas não usam dados de nenhuma pessoa real nem empresa real',
  forbidden.every(
    (name) =>
      !OBJECTIVE_PLACEHOLDER.includes(name) &&
      !SUMMARY_PLACEHOLDER.includes(name) &&
      !BULLETS_PLACEHOLDER.includes(name),
  ),
);

// --- tópicos de experiência também ganharam exemplo de fundo ---
check(
  'tópicos de experiência têm placeholder de exemplo (uma tarefa por linha)',
  resumePage.includes(`placeholder="${BULLETS_PLACEHOLDER}"`),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
