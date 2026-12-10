/**
 * Indicador de tempo nas operações de IA + aviso honesto de currículo
 * vazio + busca do e-mail de candidatura na página da vaga.
 *
 * Problema 1 — a IA demora e parece travada: cada etapa de IA (ler o
 * currículo importado, adaptar, melhorar uma seção, escrever a carta,
 * montar o treino) pode levar cerca de 2 minutos quando o Google está
 * lento, e a tela mostrava só o rótulo da etapa sem nenhuma indicação
 * de tempo. Agora o tempo decorrido aparece junto ao rótulo, com um
 * aviso honesto de que pode levar até 2 minutos.
 *
 * Problema 2 — aviso enganoso no Currículo: com o currículo vazio a
 * página dizia "a IA já preencheu tudo a partir do seu PDF", mas a
 * prévia mostrava "Adicione seu nome" e "0 experiência(s)". Agora o
 * aviso de preenchimento automático só aparece com currículo
 * carregado; vazio, a página diz que nenhum currículo foi carregado.
 *
 * Problema 3 — e-mail de candidatura: o modal preparava assunto e
 * carta, mas o campo do recrutador ficava vazio quando a vaga não
 * informava e-mail, e o botão ficava desabilitado sem o usuário saber
 * o que fazer. Agora o modal busca o e-mail sozinho na página
 * original da vaga (perto de palavras de candidatura, ignorando
 * e-mails do portal) e, quando não há em lugar nenhum, mostra um
 * guia curto com o link para abrir a página da vaga. O envio
 * continua bloqueado sem e-mail válido — proteção, não bug — e nenhum
 * e-mail é inventado.
 *
 * Parte dos testes é estrutural (o React não roda aqui): lê os fontes
 * e confirma que o cronômetro e o guia estão ligados.
 *
 * Uso: npx tsx scripts/test-ai-progress-and-email.mts
 */
import { readFileSync } from 'node:fs';
import {
  AI_SLOW_HINT,
  formatElapsedSeconds,
} from '../shared/elapsedTime.ts';
import {
  extractApplicationEmail,
  extractApplicationEmailFromPage,
  findApplicationEmail,
} from '../shared/emailApply.ts';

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

function readSource(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf-8');
}

// ---------------------------------------------------------------- 1. Tempo
console.log('— tempo decorrido');
check('0 s', formatElapsedSeconds(0) === '0 s');
check('5 s', formatElapsedSeconds(5) === '5 s');
check('45 s', formatElapsedSeconds(45) === '45 s');
check('59 s', formatElapsedSeconds(59) === '59 s');
check('60 s vira 1 min 00 s', formatElapsedSeconds(60) === '1 min 00 s');
check('65 s vira 1 min 05 s', formatElapsedSeconds(65) === '1 min 05 s');
check('120 s vira 2 min 00 s', formatElapsedSeconds(120) === '2 min 00 s');
check(
  '125 s vira 2 min 05 s',
  formatElapsedSeconds(125) === '2 min 05 s',
);
check('negativo vira 0 s', formatElapsedSeconds(-10) === '0 s');
check(
  'aviso fala em até 2 minutos e em não fechar a página',
  AI_SLOW_HINT.includes('2 minutos') &&
    AI_SLOW_HINT.includes('não feche a página'),
);
check(
  'aviso não promete tempo exato',
  !/em \d+ segundos|em exatamente/i.test(AI_SLOW_HINT),
);

// ------------------------------------------------- 1. Cronômetro ligado
console.log('— cronômetro ligado nas telas');
const elapsedTime = readSource('../src/components/ui/ElapsedTime.tsx');
check(
  'ElapsedTime exporta useElapsedTime e o componente',
  elapsedTime.includes('export function useElapsedTime') &&
    elapsedTime.includes('export function ElapsedTime'),
);
check(
  'ElapsedTime usa setInterval de 1 s e limpa o timer',
  elapsedTime.includes('setInterval') && elapsedTime.includes('clearInterval'),
);
check(
  'ElapsedTime zera quando a operação termina',
  elapsedTime.includes('setElapsed(0)'),
);

const importModal = readSource(
  '../src/components/resume/ResumeImportModal.tsx',
);
check(
  'importação mostra o tempo decorrido enquanto processa',
  importModal.includes('ElapsedTime active={processing}'),
);
check(
  'importação mostra o aviso de demora enquanto processa',
  importModal.includes('AI_SLOW_HINT'),
);

const adaptPage = readSource('../src/pages/AdaptPage.tsx');
check(
  'Adaptar mostra o tempo decorrido no botão gerar',
  adaptPage.includes('ElapsedTime active={generating}'),
);
check(
  'Adaptar mostra o aviso de demora enquanto gera',
  adaptPage.includes('AI_SLOW_HINT'),
);

const resumePage = readSource('../src/pages/ResumePage.tsx');
check(
  'Currículo mostra o tempo no botão Analisar',
  resumePage.includes('ElapsedTime active={analyzing}'),
);
check(
  'Currículo mostra o tempo nos botões Melhorar com IA',
  resumePage.includes("ElapsedTime active={improvingKey === 'objective'}") &&
    resumePage.includes("ElapsedTime active={improvingKey === 'summary'}") &&
    resumePage.includes('ElapsedTime active={improvingKey === exp.id}'),
);
check(
  'Currículo mostra o tempo na aba de análise (Analisando…)',
  resumePage.includes('formatElapsedSeconds(analyzeElapsed)'),
);

const lettersPage = readSource('../src/pages/LettersPage.tsx');
check(
  'Cartas mostra o tempo decorrido enquanto gera',
  lettersPage.includes('ElapsedTime active={generating}'),
);
check(
  'Cartas mostra o aviso de demora enquanto gera',
  lettersPage.includes('AI_SLOW_HINT'),
);

const trainer = readSource(
  '../src/components/interview/InterviewTrainer.tsx',
);
check(
  'treino mostra o tempo decorrido na preparação',
  trainer.includes("ElapsedTime active={phase === 'preparing'}"),
);
check(
  'treino mostra o tempo decorrido ao avaliar a resposta',
  trainer.includes('ElapsedTime active={evaluating}'),
);

const emailModal = readSource('../src/components/jobs/EmailApplyModal.tsx');
check(
  'modal de e-mail mostra o tempo decorrido ao escrever a carta',
  emailModal.includes('ElapsedTime active={preparing}'),
);

// ------------------------------------------------ 2. Aviso de currículo vazio
console.log('— aviso honesto de currículo vazio');
check(
  'aviso automático só aparece com currículo carregado',
  resumePage.includes('resumeHasContent ?') &&
    resumePage.includes(
      '<strong>Automático:</strong> a IA já preencheu tudo',
    ),
);
check(
  'currículo vazio mostra estado vazio honesto',
  resumePage.includes('Nenhum currículo carregado ainda'),
);
check(
  'regra de "tem currículo" é a mesma do resto do site',
  resumePage.includes('contact.fullName.trim()') &&
    resumePage.includes('content.summary.trim()') &&
    resumePage.includes('content.experiences.length > 0') &&
    resumePage.includes('content.skills.length > 0'),
);

// ------------------------------------------- 3. E-mail na página da vaga
console.log('— e-mail na página da vaga');
const pageWithRecruiter = [
  'Vaga de Aprendiz - Produção',
  'Empresa XYZ busca jovem aprendiz.',
  'Envie seu currículo para rh@empresa.com.br até sexta-feira.',
  'Benefícios: vale-transporte e refeição.',
].join('\n');
check(
  'encontra e-mail perto de "envie seu currículo" na página',
  extractApplicationEmailFromPage(pageWithRecruiter) ===
    'rh@empresa.com.br',
);

const pageWithPortalAndRecruiter = [
  'Vaga publicada no portal',
  'Dúvidas? Fale com contato@catho.com.br',
  'Para se candidatar, envie seu currículo para selecao@empresa.com.br',
  'Rodapé do portal: suporte@vagas.com.br',
].join('\n');
check(
  'e-mail do recrutador vence o e-mail do portal',
  extractApplicationEmailFromPage(pageWithPortalAndRecruiter) ===
    'selecao@empresa.com.br',
);
check(
  'página só com e-mail do portal não preenche nada',
  extractApplicationEmailFromPage(
    'Vaga no portal.\nFale conosco: contato@catho.com.br\nSuporte: suporte@vagas.com.br',
  ) === '',
);
check(
  'ignora noreply na página',
  extractApplicationEmailFromPage(
    'Candidate-se aqui.\nNão responda: noreply@empresa.com.br',
  ) === '',
);
check(
  'página sem e-mail não preenche nada',
  extractApplicationEmailFromPage('Vaga de aprendiz, sem contato.') === '',
);
check(
  'e-mail perto de candidatura vence e-mail solto no texto',
  extractApplicationEmailFromPage(
    [
      'Assine nossa newsletter: novidades@portal-exemplo.com.br',
      'Candidate-se enviando seu currículo para vagas@empresa.com.br',
    ].join('\n'),
  ) === 'vagas@empresa.com.br',
);

const desc = 'Aprendiz de Produção. Envie para rh@empresa.com.br.';
check(
  'descrição tem prioridade sobre a página',
  findApplicationEmail(desc, pageWithRecruiter).email ===
    'rh@empresa.com.br' &&
    findApplicationEmail(desc, pageWithRecruiter).source === 'descricao',
);
check(
  'sem e-mail na descrição, usa o da página com origem',
  findApplicationEmail('Vaga sem e-mail.', pageWithRecruiter).email ===
    'rh@empresa.com.br' &&
    findApplicationEmail('Vaga sem e-mail.', pageWithRecruiter).source ===
      'pagina',
);
check(
  'sem e-mail em lugar nenhum, vazio e sem origem',
  findApplicationEmail('Vaga sem e-mail.', 'Página sem contato.').email ===
    '' &&
    findApplicationEmail('Vaga sem e-mail.', 'Página sem contato.').source ===
      null,
);
check(
  'descrição continua funcionando (regressão)',
  extractApplicationEmail(
    'Envie seu currículo para recrutamento@empresa.com.br até sexta.',
  ) === 'recrutamento@empresa.com.br',
);

console.log('— modal de e-mail ligado');
check(
  'modal busca a página da vaga quando não há e-mail na descrição',
  emailModal.includes('fetchJobFromUrl(job.url)') &&
    emailModal.includes('extractApplicationEmailFromPage'),
);
check(
  'modal mostra de onde veio o e-mail (descrição ou página)',
  emailModal.includes('Encontramos esse e-mail na descrição da vaga') &&
    emailModal.includes('Encontramos esse e-mail na página da vaga'),
);
check(
  'modal mostra guia quando não há e-mail em lugar nenhum',
  emailModal.includes('procure por “e-mail”') &&
    emailModal.includes('“candidate-se”'),
);
check(
  'modal tem link para abrir a página da vaga',
  emailModal.includes('Abrir página da vaga') &&
    emailModal.includes('href={job.url}'),
);
check(
  'envio continua bloqueado sem e-mail válido',
  emailModal.includes('disabled={!isValidEmail(to)'),
);
check(
  'aviso de PDF não anexado continua no modal',
  emailModal.includes('não vai anexado') &&
    emailModal.includes('automaticamente'),
);

console.log(`\n${passed} ok, ${failed} falhou`);
if (failed > 0) {
  console.log(`Falhas: ${failures.join(', ')}`);
  process.exit(1);
}
