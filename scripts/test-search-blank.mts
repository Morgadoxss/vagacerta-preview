/**
 * Regressão do bug "tela em branco ao abrir a busca" (2026-12-09).
 * Uso: npx tsx scripts/test-search-blank.mts
 *
 * Causa raiz: em GlobalSearch.tsx o `useEffect` de rolagem ficava DEPOIS
 * do `if (!open) return null;`. Com a busca fechada rodavam 8 hooks e
 * com ela aberta 9 — o React derrubava o app inteiro com o erro #310
 * ("Rendered more hooks than during the previous render") e a tela
 * ficava escura/vazia até recarregar. Este teste é estático (sem
 * navegador): garante que nenhum hook aparece depois do retorno
 * antecipado em nenhum componente com `if (!open) return null`, e que
 * o ErrorBoundary protege busca, tour e conteúdo principal.
 */
import fs from 'node:fs';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const read = (p: string) => fs.readFileSync(p, 'utf8');
const app = read('src/App.tsx');
const search = read('src/components/ui/GlobalSearch.tsx');
const tour = read('src/components/ui/OnboardingTour.tsx');
const help = read('src/components/ui/HelpModal.tsx');
const aiConfig = read('src/components/ui/AiConfigModal.tsx');
const importModal = read('src/components/resume/ResumeImportModal.tsx');
const boundary = read('src/components/ui/ErrorBoundary.tsx');

// Encontra a linha do retorno antecipado e verifica se há algum hook
// depois dela dentro do MESMO componente (o arquivo pode ter mais de
// um componente, ex.: HelpModal.tsx tem HelpTooltip + SectionHelpButton).
const HOOK_RE = /\buse(State|Effect|Memo|Ref|Callback|Context|Reducer|ImperativeHandle|LayoutEffect|DeferredValue|Transition|Id|SyncExternalStore)\s*(<|[(])/g;
const TOP_LEVEL_RE = /^(export )?(function|class|const) /;

function hooksAfterEarlyReturn(source: string, file: string): string[] {
  const lines = source.split('\n');
  const bad: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*if\s*\(!open\)\s*return null;/.test(lines[i])) continue;
    // Varre até o fim deste componente (próxima declaração de topo).
    for (let j = i + 1; j < lines.length; j++) {
      if (j > i + 1 && TOP_LEVEL_RE.test(lines[j])) break;
      const m = lines[j].match(HOOK_RE);
      if (m) bad.push(`${file}:${j + 1} (${m.join(', ')})`);
    }
  }
  if (!lines.some((l) => /^\s*if\s*\(!open\)\s*return null;/.test(l))) {
    return [`${file}: sem "if (!open) return null;"`];
  }
  return bad;
}

const files: Array<[string, string]> = [
  ['GlobalSearch.tsx', search],
  ['OnboardingTour.tsx', tour],
  ['HelpModal.tsx', help],
  ['AiConfigModal.tsx', aiConfig],
  ['ResumeImportModal.tsx', importModal],
];

for (const [file, source] of files) {
  const bad = hooksAfterEarlyReturn(source, file);
  check(
    `${file}: nenhum hook depois do retorno antecipado`,
    bad.length === 0,
    bad.length > 0 ? bad.join('; ') : 'todos os hooks antes do return null',
  );
}

check(
  'GlobalSearch: o efeito de rolagem fica antes do return null',
  search.indexOf("querySelector('[data-active=") <
    search.indexOf('if (!open) return null;'),
  'scrollIntoView antes do early return',
);

check(
  'GlobalSearch: o efeito de rolagem só roda com a busca aberta',
  /useEffect\(\(\) => \{\s*if \(!open\) return;\s*const el = listRef\.current/.test(
    search,
  ),
  'guard if (!open) return dentro do efeito',
);

// ---------------------------------------------------------------------------
// ErrorBoundary: o app nunca mais pode ficar em branco por erro de render
// ---------------------------------------------------------------------------
check(
  'ErrorBoundary existe com getDerivedStateFromError e componentDidCatch',
  boundary.includes('getDerivedStateFromError') &&
    boundary.includes('componentDidCatch') &&
    boundary.includes('class ErrorBoundary'),
  'src/components/ui/ErrorBoundary.tsx',
);

check(
  'ErrorBoundary mostra aviso com botão de recarregar quando não há fallback',
  boundary.includes('Recarregar a página') &&
    boundary.includes('role="alert"'),
  'fallback padrão com aviso + recarregar',
);

check(
  'App envolve a busca global no ErrorBoundary (fallback nulo + toast)',
  app.includes('<ErrorBoundary') &&
    app.includes('<GlobalSearch') &&
    app.indexOf('<GlobalSearch') > app.lastIndexOf('<ErrorBoundary', app.indexOf('<GlobalSearch')),
  'GlobalSearch dentro de ErrorBoundary',
);

check(
  'App envolve o tour no ErrorBoundary (fallback nulo + toast)',
  app.includes('<OnboardingTour') &&
    app.indexOf('<OnboardingTour') > app.lastIndexOf('<ErrorBoundary', app.indexOf('<OnboardingTour')),
  'OnboardingTour dentro de ErrorBoundary',
);

check(
  'App envolve o conteúdo principal no ErrorBoundary com key={activeTab}',
  app.includes('<ErrorBoundary key={activeTab}>'),
  'trocar de aba reseta o erro da página',
);

check(
  'App avisa com toast quando a busca ou o tour quebram',
  app.includes('Não foi possível abrir a busca') &&
    app.includes('Não foi possível abrir o tour'),
  'onError com notify',
);

// ---------------------------------------------------------------------------
// Tour suspenso enquanto a busca está aberta: fechar a busca restaura o
// app exatamente como estava (tour intacto, foco na busca)
// ---------------------------------------------------------------------------
check(
  'Tour aceita suspended e não rouba o foco nem fecha com Escape suspenso',
  tour.includes('suspended?: boolean') &&
    tour.includes('if (!open || suspended) return;') &&
    tour.includes('[open, onDone, rect, suspended]'),
  'OnboardingTour com prop suspended',
);

check(
  'App suspende o tour enquanto a busca está aberta',
  app.includes('suspended={searchOpen}'),
  'OnboardingTour suspended={searchOpen}',
);

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} passaram` +
    (failed.length > 0 ? ` — ${failed.length} FALHARAM` : ''),
);
process.exit(failed.length > 0 ? 1 : 0);
