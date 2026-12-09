/**
 * Testes das animações do site (só CSS, sem biblioteca nova).
 * Uso: npx tsx scripts/test-animations.mts
 *
 * Verificação estática do código-fonte (sem navegador): garante que os
 * keyframes e as classes de animação existem, que a troca de aba tem
 * transição, que o drawer desliza, que o anel de nota anima ao montar,
 * que existe esqueleto com brilho, que `prefers-reduced-motion` desliga
 * as animações e que nada tem zoom lento, Ken Burns ou duração longa.
 */
import fs from 'node:fs';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const css = fs.readFileSync('src/index.css', 'utf8');
const app = fs.readFileSync('src/App.tsx', 'utf8');
const sidebar = fs.readFileSync('src/components/ui/AppSidebar.tsx', 'utf8');
const scoreRing = fs.readFileSync('src/components/ui/ScoreRing.tsx', 'utf8');
const toast = fs.readFileSync('src/components/ui/ToastContainer.tsx', 'utf8');
const home = fs.readFileSync('src/pages/HomePage.tsx', 'utf8');
const jobs = fs.readFileSync('src/pages/JobsPage.tsx', 'utf8');
const letters = fs.readFileSync('src/pages/LettersPage.tsx', 'utf8');
const applications = fs.readFileSync('src/pages/ApplicationsPage.tsx', 'utf8');
const alerts = fs.readFileSync('src/pages/AlertsPage.tsx', 'utf8');

// ---------------------------------------------------------------------------
// Parte 1: keyframes e classes existem no CSS
// ---------------------------------------------------------------------------
for (const kf of ['page-in', 'stagger-in', 'shimmer', 'drawer-in', 'overlay-in', 'toast-in', 'cta-glow']) {
  check(`keyframes '${kf}' existe em index.css`, css.includes(`@keyframes ${kf}`), kf);
}
for (const cls of ['.page-in', '.stagger-in', '.card-hover', '.cta-glow', '.skeleton-shimmer', '.drawer-in', '.overlay-in', '.toast-in']) {
  check(`classe '${cls}' existe em index.css`, css.includes(cls), cls);
}

// ---------------------------------------------------------------------------
// Parte 2: movimento reduzido respeitado
// ---------------------------------------------------------------------------
check(
  'prefers-reduced-motion desliga animações e transições',
  /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms !important/.test(css),
);
check(
  'prefers-reduced-motion também zera o atraso das animações',
  /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-delay: 0ms !important/.test(css),
);

// ---------------------------------------------------------------------------
// Parte 3: nada lento, sem zoom, sem Ken Burns
// ---------------------------------------------------------------------------
// Comentários são ignorados: a palavra "zoom" aparece no comentário do
// próprio bloco ("Sem zoom, sem Ken Burns").
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
check('sem zoom lento / Ken Burns', !/ken-?burns|scale\(1\.[2-9]|zoom/i.test(cssNoComments));
const slowDurations = [...cssNoComments.matchAll(/animation:[^;]*?(\d+(?:\.\d+)?)s/g)]
  .map((m) => parseFloat(m[1]))
  .filter((d) => d > 0.6);
// O brilho do CTA (2.6s), o shimmer (1.4s) e o pulso do holofote do
// tour (1.6s) são loops suaves contínuos (sombra e brilho deslizante),
// não durações de entrada; todos são permitidos e verificados à
// parte. Entradas são ≤ 0,6s.
const entryDurations = [...cssNoComments.matchAll(/animation: (?:page-in|stagger-in|drawer-in|overlay-in|toast-in|auth-mode-in)[^;]*?(\d+(?:\.\d+)?)s/g)]
  .map((m) => parseFloat(m[1]));
check(
  'animações de entrada duram no máximo 0,6s',
  entryDurations.length > 0 && entryDurations.every((d) => d <= 0.6),
  `entradas: ${entryDurations.join(', ')}s`,
);
check(
  'acima de 0,6s só os loops suaves (glow do CTA 2.6s, shimmer 1.4s, pulso do tour 1.6s)',
  slowDurations.every((d) => d === 2.6 || d === 1.4 || d === 1.6),
  `durações > 0,6s: ${slowDurations.join(', ') || 'nenhuma'}s`,
);
check(
  'tour-pulse é só sombra (sem transform/scale), como o cta-glow',
  /@keyframes tour-pulse[\s\S]*?box-shadow/.test(css) &&
    !/@keyframes tour-pulse[\s\S]*?transform/.test(css.split('@keyframes tour-pulse')[1]?.split('@keyframes')[0] ?? ''),
);
check(
  'cta-glow é só sombra (sem transform/scale)',
  /@keyframes cta-glow[\s\S]*?box-shadow/.test(css) &&
    !/@keyframes cta-glow[\s\S]*?transform/.test(css.split('@keyframes cta-glow')[1]?.split('@keyframes')[0] ?? ''),
);

// ---------------------------------------------------------------------------
// Parte 4: transição de aba e drawer
// ---------------------------------------------------------------------------
check(
  'conteúdo principal remonta por aba com page-in',
  app.includes('key={activeTab}') && app.includes('className="page-in"'),
);
check('drawer móvel usa drawer-in', app.includes('drawer-in'));
check('fundo do drawer usa overlay-in', app.includes('overlay-in'));
check(
  'item ativo da lateral tem transição suave (transition-all)',
  sidebar.includes('transition-all duration-200'),
);

// ---------------------------------------------------------------------------
// Parte 5: anel de nota anima ao montar (não nasce pronto)
// ---------------------------------------------------------------------------
check(
  'ScoreRing começa em 0 e anima até o valor (requestAnimationFrame)',
  scoreRing.includes('requestAnimationFrame') &&
    scoreRing.includes('setShown(true)') &&
    scoreRing.includes('displayScore'),
);
check(
  'ScoreRing mostra o número contando (displayScore)',
  scoreRing.includes('{displayScore}'),
);
check(
  'barras de métrica crescem de 0 ao montar',
  scoreRing.includes("style={{ width: `${shown ? safe : 0}%` }}"),
);

// ---------------------------------------------------------------------------
// Parte 6: esqueleto com brilho e CTA com glow
// ---------------------------------------------------------------------------
check(
  'tela de carregamento usa skeleton-shimmer',
  app.includes('skeleton-shimmer'),
);
check(
  'busca de vagas mostra esqueleto com brilho enquanto procura',
  jobs.includes('searching && !result') && jobs.includes('skeleton-shimmer'),
);
check(
  'botão "Gerar currículo com IA" tem cta-glow',
  home.includes('btn-primary cta-glow') && home.includes('Gerar currículo com IA'),
);

// ---------------------------------------------------------------------------
// Parte 7: cascata nas listas e hover nos cartões
// ---------------------------------------------------------------------------
check('cartões de vagas usam stagger-in + card-hover', jobs.includes('stagger-in card-hover'));
check('cartões de vagas limitam a cascata (--i: idx % 8)', jobs.includes("'--i': idx % 8"));
check('cartões da home usam stagger-in', home.includes('stagger-in card-hover'));
check('chips de cartas usam stagger-in', letters.includes('stagger-in rounded-full'));
check('candidaturas usam stagger-in + card-hover', applications.includes('stagger-in card-hover'));
check('alertas usam stagger-in + card-hover', alerts.includes('stagger-in card-hover'));
check('toasts entram com toast-in', toast.includes('toast-in'));

// ---------------------------------------------------------------------------
// Resumo
// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passaram.`);
if (failed.length > 0) {
  console.log(`FALHAS: ${failed.map((f) => f.name).join('; ')}`);
  process.exit(1);
}
