/**
 * Testes do tour de boas-vindas, das ajudas por seção e da busca global.
 * Uso: npx tsx scripts/test-onboarding-search.mts
 *
 * Parte 1: verificação estática do código-fonte (sem navegador).
 * Parte 2: testes de lógica de verdade — importam o módulo puro
 * src/utils/onboarding.ts e verificam o filtro da busca (palavras e
 * sinônimos), o acesso por perfil (Usuários só para admin) e a
 * persistência do tour (mostra 1 vez, não volta depois de dispensado).
 */
import fs from 'node:fs';
import {
  TOUR_STEPS,
  buildSearchItems,
  filterSearchItems,
  hasSeenTour,
  markTourSeen,
  resolveTourTarget,
  tourSeenKey,
} from '../src/utils/onboarding';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const read = (p: string) => fs.readFileSync(p, 'utf8');
const app = read('src/App.tsx');
const sidebar = read('src/components/ui/AppSidebar.tsx');
const helpModal = read('src/components/ui/HelpModal.tsx');
const tour = read('src/components/ui/OnboardingTour.tsx');
const search = read('src/components/ui/GlobalSearch.tsx');
const onboarding = read('src/utils/onboarding.ts');

// ---------------------------------------------------------------------------
// Parte 1A: tour de boas-vindas
// ---------------------------------------------------------------------------
check(
  'tour tem exatamente 4 passos (currículo, IA, vagas, PDF)',
  TOUR_STEPS.length === 4,
  TOUR_STEPS.map((s) => s.title).join(' → '),
);
check(
  'passos do tour citam currículo, IA, vagas e PDF',
  ['curriculo', 'adaptar', 'vagas'].every((tab) =>
    TOUR_STEPS.some((s) => s.tab === tab),
  ) &&
    TOUR_STEPS.some((s) => /PDF/.test(s.body)) &&
    TOUR_STEPS.some((s) => /Gerar currículo com IA/.test(s.body)),
);
check(
  'tour tem Próximo, Pular e Não mostrar novamente',
  tour.includes('Próximo') &&
    tour.includes('Pular') &&
    tour.includes('Não mostrar novamente') &&
    tour.includes('Começar agora'),
);
check(
  'tour fecha com Escape e nunca bloqueia (botões de pular sempre visíveis)',
  tour.includes(`e.key === 'Escape'`) && tour.includes('onDone'),
);
check(
  'tour lembra por conta no localStorage (chave com storageKey)',
  onboarding.includes('vc-tour-seen-v1') &&
    onboarding.includes('tourSeenKey(storageKey)'),
);
check(
  'App abre o tour 1 vez por conta e marca como visto ao dispensar',
  app.includes('hasSeenTour(storageKey)') &&
    app.includes('markTourSeen(storageKey)') &&
    app.includes('<OnboardingTour'),
);
check(
  'tour mostra a aba do passo por trás do pop-up',
  tour.includes('onNavigate(TOUR_STEPS[step].tab)'),
);

// ---------------------------------------------------------------------------
// Parte 1B: ajuda por seção (botão "?")
// ---------------------------------------------------------------------------
const helpSections = [
  'curriculo',
  'vagas',
  'adaptar',
  'cartas',
  'candidaturas',
  'alertas',
] as const;
for (const section of helpSections) {
  check(
    `ajuda da seção '${section}' existe no conteúdo`,
    helpModal.includes(`${section}: {`) || onboarding.includes(`${section}: {`),
    section,
  );
}
const pages: Array<[string, string]> = [
  ['src/pages/ResumePage.tsx', 'curriculo'],
  ['src/pages/JobsPage.tsx', 'vagas'],
  ['src/pages/AdaptPage.tsx', 'adaptar'],
  ['src/pages/LettersPage.tsx', 'cartas'],
  ['src/pages/ApplicationsPage.tsx', 'candidaturas'],
  ['src/pages/AlertsPage.tsx', 'alertas'],
];
for (const [file, section] of pages) {
  const src = read(file);
  check(
    `página ${file.split('/').pop()} tem botão "?" da ajuda`,
    src.includes('SectionHelpButton') &&
      src.includes(`section="${section}"`),
    section,
  );
}
check(
  'pop-up de ajuda é dialog modal, fecha com Escape e com "Entendi"',
  helpModal.includes('role="dialog"') &&
    helpModal.includes(`e.key === 'Escape'`) &&
    helpModal.includes('Entendi'),
);

// ---------------------------------------------------------------------------
// Parte 1D: tour com holofote (tooltip pequeno ancorado no lugar real)
// ---------------------------------------------------------------------------
const tourTargets: Array<[string, string]> = [
  ['src/pages/ResumePage.tsx', 'btn-enviar-curriculo'],
  ['src/pages/AdaptPage.tsx', 'btn-gerar-curriculo-ia'],
  ['src/pages/JobsPage.tsx', 'jobs-query-input'],
  ['src/pages/AdaptPage.tsx', 'btn-baixar-pdf-adaptado'],
];
for (const [file, id] of tourTargets) {
  check(
    `alvo do tour '${id}' existe de verdade em ${file.split('/').pop()}`,
    read(file).includes(`id="${id}"`),
    id,
  );
}
check(
  'cada passo do tour aponta para um elemento real (targetId)',
  TOUR_STEPS.every((s) => typeof s.targetId === 'string' && s.targetId.length > 0) &&
    TOUR_STEPS.map((s) => s.targetId).join(',') ===
      'btn-enviar-curriculo,btn-gerar-curriculo-ia,jobs-query-input,btn-baixar-pdf-adaptado',
);
check(
  'passo do PDF tem alvo reserva (gerar IA) e texto próprio para ele',
  TOUR_STEPS[3].fallbackTargetId === 'btn-gerar-curriculo-ia' &&
    typeof TOUR_STEPS[3].fallbackBody === 'string' &&
    TOUR_STEPS[3].fallbackBody.length > 20,
);
check(
  'textos do tour enfatizam o lugar ("É aqui...") em todos os passos',
  TOUR_STEPS.every((s) => s.body.startsWith('É aqui')),
);
check(
  'tour usa holofote: recorte sobre o alvo, rola até ele e descreve o alvo',
  tour.includes('tour-cutout') &&
    tour.includes('getBoundingClientRect') &&
    tour.includes('scrollIntoView') &&
    tour.includes(`aria-describedby', 'tour-tooltip`) &&
    !tour.includes('items-center justify-center bg-black/45'),
);
check(
  'tooltip do tour é pequeno e ancorado (embaixo/acima do alvo, encaixe em baixo no celular)',
  tour.includes(`'below'`) &&
    tour.includes(`'above'`) &&
    tour.includes(`'dock'`) &&
    tour.includes('clamp(12px') &&
    tour.includes('safe-area-inset-bottom'),
);
const css = read('src/index.css');
check(
  'CSS tem o holofote com pulso (tour-pulse) e o tooltip',
  css.includes('@keyframes tour-pulse') &&
    css.includes('.tour-cutout') &&
    css.includes('.tooltip-in') &&
    css.includes('prefers-reduced-motion'),
);
check(
  'ajuda virou tooltip pequeno ancorado no botão "?" (sem modal central)',
  helpModal.includes('anchorRect') &&
    helpModal.includes('getBoundingClientRect') &&
    helpModal.includes('Entendi') &&
    helpModal.includes(`e.key === 'Escape'`) &&
    !helpModal.includes('items-center justify-center bg-black/45'),
);

// ---------------------------------------------------------------------------
// Parte 1C: busca global
// ---------------------------------------------------------------------------
check(
  'busca global abre com Ctrl+K / Cmd+K no App',
  app.includes(`e.key.toLowerCase() === 'k'`) &&
    app.includes('e.ctrlKey || e.metaKey') &&
    app.includes('<GlobalSearch'),
);
check(
  'botão de busca na lateral (desktop e drawer) e no cabeçalho móvel',
  sidebar.includes('onOpenSearch') &&
    sidebar.includes('Buscar…') &&
    sidebar.includes('Ctrl K') &&
    app.includes('aria-label="Buscar no site (Ctrl+K)"'),
);
check(
  'busca tem setas, Enter e Escape, e estado vazio amigável',
  search.includes('ArrowDown') &&
    search.includes('ArrowUp') &&
    search.includes(`e.key === 'Enter'`) &&
    search.includes(`e.key === 'Escape'`) &&
    search.includes('Nada por aqui — tente outra palavra'),
);
check(
  'busca é local (filtro no navegador, sem ir ao servidor)',
  search.includes('filterSearchItems') &&
    onboarding.includes('filterSearchItems') &&
    !onboarding.includes('fetch('),
);
check(
  'busca foca o controle da ação quando possível (Baixar PDF, alerta)',
  app.includes('navigateAndFocus') &&
    app.includes(`document.getElementById(elementId)`),
);
check(
  'botões focáveis pela busca têm id (analisar, baixar PDFs)',
  read('src/pages/ResumePage.tsx').includes('id="btn-analisar-curriculo"') &&
    read('src/pages/ResumePage.tsx').includes('id="btn-baixar-pdf-base"') &&
    read('src/pages/AdaptPage.tsx').includes('id="btn-baixar-pdf-adaptado"'),
);

// ---------------------------------------------------------------------------
// Parte 2A: filtro da busca (lógica de verdade)
// ---------------------------------------------------------------------------
const noop = () => {};
const items = buildSearchItems({
  isAdmin: false,
  onNavigate: noop,
  onOpenImport: noop,
  onOpenAiConfig: noop,
  onToggleTheme: noop,
  onExportBackup: noop,
  onSignOut: noop,
  onReplayTour: noop,
  onFocusAfterNavigate: noop,
});
const labels = (q: string) => filterSearchItems(items, q).map((i) => i.label);

check(
  'busca vazia lista todas as opções',
  filterSearchItems(items, '').length === items.length,
  `${items.length} opções`,
);
check(
  '"vagas" encontra a seção Vagas',
  labels('vagas').includes('Vagas'),
);
check(
  '"carta" encontra Cartas e Nova carta (sinônimo)',
  labels('carta').includes('Cartas') && labels('carta').includes('Nova carta'),
);
check(
  '"pdf" encontra os dois Baixar PDF',
  labels('pdf').includes('Baixar PDF do currículo adaptado') &&
    labels('pdf').includes('Baixar PDF do currículo base'),
);
check(
  '"alerta" encontra Alertas, Criar alerta e Verificar alertas',
  labels('alerta').includes('Alertas') &&
    labels('alerta').includes('Criar alerta') &&
    labels('alerta').includes('Verificar alertas agora'),
);
check(
  '"gemini" e "chave" encontram Configurar IA',
  labels('gemini').includes('Configurar IA (chave Gemini)') &&
    labels('chave').includes('Configurar IA (chave Gemini)'),
);
check(
  '"escuro" e "tema" encontram Trocar tema',
  labels('escuro').includes('Trocar tema (claro / escuro)') &&
    labels('tema').includes('Trocar tema (claro / escuro)'),
);
check(
  '"tour" encontra rever o tour de boas-vindas',
  labels('tour').includes('Ver tour de boas-vindas novamente'),
);
check(
  '"salvas" encontra Ver vagas salvas',
  labels('salvas').includes('Ver vagas salvas'),
);
check(
  '"baixar pdf adaptado" encontra só o PDF adaptado (todas as palavras)',
  labels('baixar pdf adaptado').length === 1 &&
    labels('baixar pdf adaptado')[0] === 'Baixar PDF do currículo adaptado',
);
check(
  'busca ignora acento: "curriculo" encontra Currículo',
  labels('curriculo').includes('Currículo'),
);
check(
  'busca sem resultado retorna lista vazia (o componente mostra o estado vazio)',
  filterSearchItems(items, 'xyzqwerty').length === 0,
);

// ---------------------------------------------------------------------------
// Parte 2B: acesso por perfil (Usuários só para admin)
// ---------------------------------------------------------------------------
const adminItems = buildSearchItems({
  isAdmin: true,
  onNavigate: noop,
  onOpenImport: noop,
  onOpenAiConfig: noop,
  onToggleTheme: noop,
  onExportBackup: noop,
  onSignOut: noop,
  onReplayTour: noop,
  onFocusAfterNavigate: noop,
});
check(
  'conta comum NÃO vê Usuários na busca',
  !items.some((i) => i.id === 'usuarios'),
);
check(
  'conta do dono/admin vê Usuários na busca',
  adminItems.some((i) => i.id === 'usuarios') &&
    filterSearchItems(adminItems, 'usuarios').some((i) => i.id === 'usuarios'),
);

// ---------------------------------------------------------------------------
// Parte 2C: persistência do tour (mostra 1 vez, não volta)
// ---------------------------------------------------------------------------
function fakeStorage(): {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
  data: Record<string, string>;
} {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}
const store = fakeStorage();
check(
  'tour ainda não visto para a conta (1ª vez mostra)',
  !hasSeenTour('user:123', store),
);
markTourSeen('user:123', store);
check(
  'depois de dispensado, tour não mostra mais para a mesma conta',
  hasSeenTour('user:123', store),
);
check(
  'outra conta ainda vê o tour (chave separada por conta)',
  !hasSeenTour('user:456', store) &&
    tourSeenKey('user:123') !== tourSeenKey('user:456'),
);

// ---------------------------------------------------------------------------
// Parte 2D: resolução do alvo do tour (lógica de verdade)
// ---------------------------------------------------------------------------
const stepPdf = TOUR_STEPS[3];
check(
  'alvo principal existe → usa o principal, sem reserva',
  (() => {
    const r = resolveTourTarget(stepPdf, () => true);
    return r?.id === 'btn-baixar-pdf-adaptado' && r.fallback === false;
  })(),
);
check(
  'alvo principal falta → cai no reserva e marca fallback',
  (() => {
    const r = resolveTourTarget(
      stepPdf,
      (id) => id === 'btn-gerar-curriculo-ia',
    );
    return r?.id === 'btn-gerar-curriculo-ia' && r.fallback === true;
  })(),
);
check(
  'nem principal nem reserva existem → nenhum alvo (nunca aponta para o nada)',
  resolveTourTarget(stepPdf, () => false) === null,
);
check(
  'passo sem reserva e sem alvo principal → nenhum alvo',
  resolveTourTarget(TOUR_STEPS[0], () => false) === null,
);

const failed = results.filter((r) => !r.ok);
console.log(
  `\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`,
);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
