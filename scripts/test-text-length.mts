/**
 * Tamanho curto/médio/longo + "Melhorar com IA" no Objetivo.
 *
 * - contagem de palavras e metas (curto até 40, médio 60–90, longo 100–120);
 * - improveSectionLocally('objective', ...) preserva a vaga declarada e
 *   respeita o tamanho, sem inventar qualificações;
 * - curto gera texto menor que longo para o mesmo conteúdo (local, sem
 *   chave Gemini — o caminho honesto quando não há IA);
 * - resumo e tópicos também respeitam o tamanho;
 * - texto vazio continua vazio (a IA não inventa conteúdo).
 *
 * Uso: npx tsx scripts/test-text-length.mts
 */
import { improveSectionLocally } from '../shared/localEngine.ts';
import {
  countWords,
  getTextLengthMeta,
  isTextLength,
  lengthGuidance,
  trimTextToLength,
} from '../shared/textLength.ts';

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

const LONG_SUMMARY =
  'Profissional de tecnologia com experiência em suporte técnico, atendimento ao cliente e organização de processos administrativos. ' +
  'Atuei com manutenção de computadores, instalação de sistemas e redes, além de rotinas de escritório com planilhas e documentos. ' +
  'Tenho facilidade para aprender ferramentas novas, trabalho bem em equipe e busco sempre entregar com qualidade e dentro do prazo. ' +
  'Também já ajudei a treinar colegas novos, documentei procedimentos internos e participei de projetos de melhoria que reduziram retrabalho e organizaram melhor o atendimento. ' +
  'Atualmente curso Análise e Desenvolvimento de Sistemas e procuro uma oportunidade de estágio na área de TI para aplicar o que aprendo e crescer junto com a empresa.';

// --- contagem e metas ---
check('countWords vazio é 0', countWords('') === 0);
check('countWords ignora espaços extras', countWords('  um   dois\ntrês ') === 3);
check('countWords do resumo longo > 90', countWords(LONG_SUMMARY) > 90, `${countWords(LONG_SUMMARY)} palavras`);
check('meta curto é até 40 palavras', getTextLengthMeta('curto').maxWords === 40);
check('meta médio é 60–90 palavras', getTextLengthMeta('medio').minWords === 60 && getTextLengthMeta('medio').maxWords === 90);
check('meta longo é 100–120 palavras', getTextLengthMeta('longo').minWords === 100 && getTextLengthMeta('longo').maxWords === 120);
check('meta inválida cai no médio', getTextLengthMeta('inexistente').id === 'medio');
check('isTextLength valida os três', isTextLength('curto') && isTextLength('medio') && isTextLength('longo') && !isTextLength('gigante'));
check('lengthGuidance curto cita 40', lengthGuidance('curto').includes('40'));
check('lengthGuidance longo cita 100 e 120', lengthGuidance('longo').includes('100') && lengthGuidance('longo').includes('120'));

// --- trim por frases inteiras ---
const trimmedShort = trimTextToLength(LONG_SUMMARY, 'curto');
check('curto corta para até 40 palavras', countWords(trimmedShort.text) <= 40, `${countWords(trimmedShort.text)} palavras`);
check('curto marca que cortou', trimmedShort.trimmed === true);
check('curto mantém frases inteiras', trimmedShort.text.endsWith('.'));
const trimmedLong = trimTextToLength(LONG_SUMMARY, 'longo');
check('longo corta menos que o curto', countWords(trimmedLong.text) >= countWords(trimmedShort.text));
check('texto curto não é alterado', trimTextToLength('Em busca de estágio em TI.', 'curto').trimmed === false);

// --- objetivo: preserva a vaga declarada, sem inventar ---
const objective = 'Em busca de oportunidade de estágio na área de TI, com foco em suporte técnico e desenvolvimento.';
const improvedObjective = improveSectionLocally('objective', objective, undefined, 'medio');
check(
  'objetivo preserva estágio e TI',
  improvedObjective.improvedText.includes('estágio') && improvedObjective.improvedText.includes('TI'),
  improvedObjective.improvedText,
);
check(
  'objetivo não ganha sufixo de resultados inventado',
  !improvedObjective.improvedText.includes('entregas mensuráveis'),
  improvedObjective.improvedText,
);
const longObjective =
  'Em busca de oportunidade de estágio na área de tecnologia da informação com foco em suporte técnico, desenvolvimento de sistemas, banco de dados, redes de computadores, atendimento ao cliente, organização de processos, planilhas e documentação, para aplicar meus conhecimentos e crescer profissionalmente dentro de uma empresa que valorize aprendizado contínuo.';
const shortObjective = improveSectionLocally('objective', longObjective, undefined, 'curto');
const longObjectiveKept = improveSectionLocally('objective', longObjective, undefined, 'longo');
check('objetivo curto respeita 40 palavras', countWords(shortObjective.improvedText) <= 40, `${countWords(shortObjective.improvedText)} palavras`);
check(
  'objetivo curto é menor que o longo',
  countWords(shortObjective.improvedText) < countWords(longObjectiveKept.improvedText),
  `${countWords(shortObjective.improvedText)} < ${countWords(longObjectiveKept.improvedText)}`,
);
check('objetivo curto ainda fala de estágio', shortObjective.improvedText.includes('estágio'));

// --- resumo: curto menor que longo ---
const shortSummary = improveSectionLocally('summary', LONG_SUMMARY, undefined, 'curto');
const longSummary = improveSectionLocally('summary', LONG_SUMMARY, undefined, 'longo');
check('resumo curto respeita 40 palavras', countWords(shortSummary.improvedText) <= 40, `${countWords(shortSummary.improvedText)} palavras`);
check(
  'resumo curto é menor que o longo',
  countWords(shortSummary.improvedText) < countWords(longSummary.improvedText),
  `${countWords(shortSummary.improvedText)} < ${countWords(longSummary.improvedText)}`,
);

// --- tópicos: tamanho total, um por linha ---
const bullets = [
  'Atendimento ao cliente por telefone e presencial com registro em sistema.',
  'Organização de documentos, planilhas de controle e arquivamento de processos administrativos do setor.',
  'Apoio na instalação e configuração de computadores, impressoras e redes internas da empresa.',
  'Controle de estoque de materiais de escritório e solicitação de compras junto a fornecedores.',
  'Elaboração de relatórios mensais de atendimento com indicadores de prazo e satisfação do cliente.',
].join('\n');
const shortBullets = improveSectionLocally('bullets', bullets, undefined, 'curto');
const longBullets = improveSectionLocally('bullets', bullets, undefined, 'longo');
check('tópicos curtos respeitam 40 palavras no total', countWords(shortBullets.improvedText) <= 40, `${countWords(shortBullets.improvedText)} palavras`);
check(
  'tópicos curtos são menos palavras que os longos',
  countWords(shortBullets.improvedText) < countWords(longBullets.improvedText),
  `${countWords(shortBullets.improvedText)} < ${countWords(longBullets.improvedText)}`,
);
check('tópicos longos mantêm um por linha', longBullets.improvedText.split('\n').length >= 3);

// --- vazio não inventa ---
check("objetivo vazio fica vazio", improveSectionLocally('objective', '').improvedText === '');
check("resumo vazio fica vazio", improveSectionLocally('summary', '').improvedText === '');
check("tópicos vazios ficam vazios", improveSectionLocally('bullets', '').improvedText === '');

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
