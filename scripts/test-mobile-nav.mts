/**
 * Testes da navegação móvel com menu "Mais" (4 abas + overflow).
 * Uso: npx tsx scripts/test-mobile-nav.mts
 *
 * Verificação estática do código-fonte (sem navegador): garante que as 8
 * seções continuam alcançáveis, que o celular mostra só 4 abas + "Mais"
 * (Início, Currículo, Vagas, Adaptar — igual ao destaque da tela inicial;
 * Cartas fica no "Mais"), que Candidaturas/Alertas/Cartas/Usuários vivem
 * no menu "Mais", que "Usuários" continua só para o dono/admin (nunca
 * para outros usuários), que o menu fecha com Escape e que a barra fixa
 * "Baixar PDF" continua acima da navegação inferior (sem cobrir a barra,
 * bug antigo).
 */
import fs from 'node:fs';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const app = fs.readFileSync('src/App.tsx', 'utf8');
const resumePage = fs.readFileSync('src/pages/ResumePage.tsx', 'utf8');
const resumePreview = fs.readFileSync(
  'src/components/resume/ResumePreview.tsx',
  'utf8',
);

// ---------------------------------------------------------------------------
// Parte 1: as 8 seções existem e continuam alcançáveis
// ---------------------------------------------------------------------------
const allTabs = [
  'inicio',
  'curriculo',
  'vagas',
  'adaptar',
  'cartas',
  'candidaturas',
  'alertas',
  'usuarios',
];
for (const tab of allTabs) {
  check(
    `seção '${tab}' tem rota/render no App`,
    app.includes(`activeTab === '${tab}'`),
    tab,
  );
}

// ---------------------------------------------------------------------------
// Parte 2: 5 abas principais + overflow
// ---------------------------------------------------------------------------
const primaryBlock =
  app.match(/const PRIMARY_NAV_ITEMS[^;]*;/s)?.[0] ?? '';
const overflowBlock =
  app.match(/const OVERFLOW_NAV_ITEMS[^;]*;/s)?.[0] ?? '';

check(
  'barra móvel tem 4 abas principais',
  ['inicio', 'curriculo', 'vagas', 'adaptar'].every((id) =>
    primaryBlock.includes(`id: '${id}'`),
  ) &&
    !primaryBlock.includes('candidaturas') &&
    !primaryBlock.includes('cartas'),
  'Início, Currículo, Vagas, Adaptar (Cartas fora da barra)',
);
check(
  'overflow tem Candidaturas, Alertas e Cartas',
  overflowBlock.includes(`id: 'candidaturas'`) &&
    overflowBlock.includes(`id: 'alertas'`) &&
    overflowBlock.includes(`id: 'cartas'`),
);
check(
  'barra móvel renderiza PRIMARY_NAV_ITEMS + botão Mais',
  app.includes('PRIMARY_NAV_ITEMS.map') &&
    app.includes('Mais') &&
    app.includes('MoreHorizontal'),
  '4 abas + Mais',
);
check(
  'desktop continua com todas as abas (allNavItems)',
  app.includes('allNavItems.map'),
  'pílula do cabeçalho inalterada',
);

// ---------------------------------------------------------------------------
// Parte 3: "Usuários" continua só para o dono/admin
// ---------------------------------------------------------------------------
check(
  'Usuários só entra no menu quando isAdmin',
  app.includes('auth.user?.isAdmin') &&
    /overflowNavItems[^=]*=[\s\S]{0,200}ADMIN_NAV_ITEM/.test(app) &&
    !overflowBlock.includes('usuarios'),
  'overflow base não tem Usuários; admin ganha ADMIN_NAV_ITEM',
);
check(
  'página Usuários só renderiza para admin com token',
  app.includes(`activeTab === 'usuarios' && auth.user?.isAdmin && auth.token`),
);

// ---------------------------------------------------------------------------
// Parte 4: comportamento do menu "Mais"
// ---------------------------------------------------------------------------
check(
  'menu "Mais" é um dialog modal com aria-label',
  app.includes('role="dialog"') &&
    app.includes('aria-modal="true"') &&
    app.includes('aria-label="Mais opções"'),
);
check(
  'menu fecha com Escape',
  app.includes(`e.key === 'Escape'`) &&
    app.includes(`window.addEventListener('keydown'`),
);
check(
  'menu fecha ao tocar no fundo (backdrop)',
  app.includes('aria-label="Fechar menu"') &&
    app.includes('bg-black/60'),
);
check(
  'menu fecha ao trocar de aba por outro caminho',
  /useEffect\(\(\) => \{\s*setMoreOpen\(false\);\s*\}, \[activeTab\]\)/.test(app),
);
check(
  '"Mais" fica ativo quando a aba é Candidaturas, Alertas, Cartas ou Usuários',
  app.includes('isOverflowActive') &&
    app.includes('overflowNavItems.some'),
);
check(
  'botão "Mais" tem aria-expanded e aria-haspopup',
  app.includes('aria-expanded={moreOpen}') &&
    app.includes('aria-haspopup="dialog"'),
);
check(
  'Alertas mostra contador de alertas ativos no menu',
  app.includes('activeAlertsCount') &&
    app.includes(`item.id === 'alertas'`),
);

// ---------------------------------------------------------------------------
// Parte 5: barra "Baixar PDF" não cobre a navegação inferior
// ---------------------------------------------------------------------------
check(
  'barra fixa "Baixar PDF" continua acima da nav (bottom 4.25rem)',
  resumePage.includes('bottom-[4.25rem]') &&
    resumePreview.includes('bottom-[4.25rem]'),
  'ResumePage + ResumePreview',
);
check(
  'navegação móvel continua fixa embaixo com mesma altura (py-1.5 + pílula)',
  app.includes('fixed bottom-0 left-0 right-0 z-30') &&
    app.includes('py-1.5 text-[11px]'),
);

// ---------------------------------------------------------------------------
// Parte 6: linguagem visual VagaPronta na navegação (sem mudar as cores
// gerais do site nem o tema escuro): pílulas, cantos bem arredondados,
// sem bordas visíveis, sombra suave, título editorial e muito respiro.
// ---------------------------------------------------------------------------
check(
  'aba ativa vira pílula suave (igual à pílula do desktop)',
  app.includes('rounded-full px-3 py-1') &&
    app.includes(`isActive ? 'bg-accent-soft' : ''`),
);
check(
  'barra inferior sem borda visível, com sombra suave',
  app.includes('shadow-[0_-10px_28px_-16px_rgb(0_0_0/0.55)]') &&
    !/fixed bottom-0 left-0 right-0 z-30 flex border-t/.test(app),
);
check(
  'menu "Mais" tem cantos bem arredondados e sombra suave, sem borda',
  app.includes('rounded-t-[2rem]') &&
    app.includes('shadow-[0_-12px_36px_-12px_rgb(0_0_0/0.55)]') &&
    !app.includes('rounded-t-2xl border-t border-line'),
);
check(
  'título do menu é editorial (display, negrito) com subtítulo direto',
  app.includes('font-display text-base font-bold') &&
    app.includes('Todo o resto, num só lugar.'),
);
check(
  'linhas do menu têm cantos bem arredondados e mais respiro',
  app.includes('rounded-2xl px-3 py-3.5'),
);
check(
  'estilo não introduz cor nova na navegação (só tokens do tema)',
  !/peach|orange|laranja/i.test(app) &&
    !/#[0-9a-fA-F]{3,8}/.test(
      app.slice(
        app.indexOf('Navegação inferior no celular'),
        app.indexOf('Menu "Mais"'),
      ),
    ),
);

const failed = results.filter((r) => !r.ok);
console.log(
  `\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`,
);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
