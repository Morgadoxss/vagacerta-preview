/**
 * Testes da navegação lateral (sidebar) do VagaCerta.
 * Uso: npx tsx scripts/test-mobile-nav.mts
 *
 * Verificação estática do código-fonte (sem navegador): garante que as 8
 * seções continuam alcançáveis, que a ordem da lateral é Início,
 * Currículo, Adaptar, Cartas, Vagas, Candidaturas + Alertas e Usuários,
 * que "Usuários" continua só para o dono/admin (nunca para outros
 * usuários), que no celular a lateral vira drawer com hambúrguer óbvio
 * (sem barra inferior), que o drawer fecha com Escape, que existe
 * "Pular para o conteúdo", que o item ativo é pílula índigo/azul, que o
 * logo é a maleta azul com nome em sans, e que a barra fixa "Baixar PDF"
 * não é coberta por nenhuma navegação inferior.
 */
import fs from 'node:fs';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const app = fs.readFileSync('src/App.tsx', 'utf8');
const sidebar = fs.readFileSync('src/components/ui/AppSidebar.tsx', 'utf8');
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
// Parte 2: ordem da lateral igual à do VagaPronta (+ Alertas e Usuários)
// ---------------------------------------------------------------------------
const sidebarBlock =
  app.match(/const SIDEBAR_NAV_ITEMS[^;]*;/s)?.[0] ?? '';
const expectedOrder = [
  'inicio',
  'curriculo',
  'adaptar',
  'cartas',
  'vagas',
  'candidaturas',
  'alertas',
];
const orderOk =
  expectedOrder.every((id) => sidebarBlock.includes(`id: '${id}'`)) &&
  expectedOrder
    .map((id) => sidebarBlock.indexOf(`id: '${id}'`))
    .every((pos, i, arr) => i === 0 || pos > arr[i - 1]);
check(
  'lateral segue a ordem do VagaPronta',
  orderOk,
  'Início, Currículo, Adaptar, Cartas, Vagas, Candidaturas, Alertas',
);
check(
  'Usuários vem depois de Candidaturas e só para admin',
  app.includes('ADMIN_NAV_ITEM') &&
    /sidebarNavItems[^=]*=[\s\S]{0,200}ADMIN_NAV_ITEM/.test(app),
  'dono/admin ganha Usuários no fim da lista',
);
check(
  'não existe "Meu perfil" separado',
  !app.includes('Meu perfil') && !sidebar.includes('Meu perfil'),
  'a conta no rodapé da lateral cobre isso',
);

// ---------------------------------------------------------------------------
// Parte 3: "Usuários" continua só para o dono/admin
// ---------------------------------------------------------------------------
check(
  'Usuários só entra na lista quando isAdmin',
  app.includes('auth.user?.isAdmin') &&
    !sidebarBlock.includes('usuarios'),
  'lista base não tem Usuários; admin ganha ADMIN_NAV_ITEM',
);
check(
  'página Usuários só renderiza para admin com token',
  app.includes(`activeTab === 'usuarios' && auth.user?.isAdmin && auth.token`),
);

// ---------------------------------------------------------------------------
// Parte 4: sem barra inferior; drawer no celular, lateral fixa no desktop
// ---------------------------------------------------------------------------
check(
  'não há mais barra inferior nem menu "Mais"',
  !app.includes('Navegação inferior') &&
    !app.includes('PRIMARY_NAV_ITEMS') &&
    !app.includes('OVERFLOW_NAV_ITEMS') &&
    !app.includes('moreOpen'),
);
check(
  'lateral fixa à esquerda no desktop (w-72, md:block)',
  app.includes('fixed inset-y-0 left-0 z-40 hidden w-72') &&
    app.includes('md:pl-72'),
  'conteúdo deslocado com md:pl-72',
);
check(
  'hambúrguer óbvio no topo do celular',
  app.includes('aria-label="Abrir menu"') &&
    app.includes('md:hidden') &&
    app.includes('<Menu className="h-5 w-5"'),
);
check(
  'drawer móvel é um dialog modal com o mesmo conteúdo da lateral',
  app.includes('role="dialog"') &&
    app.includes('aria-modal="true"') &&
    app.includes('aria-label="Menu"') &&
    app.includes('<AppSidebar'),
);
check(
  'drawer fecha com Escape',
  app.includes(`e.key === 'Escape'`) &&
    app.includes(`window.addEventListener('keydown'`),
);
check(
  'drawer fecha ao tocar no fundo e ao trocar de aba',
  app.includes('aria-label="Fechar menu"') &&
    app.includes('bg-black/60') &&
    /useEffect\(\(\) => \{\s*setDrawerOpen\(false\);\s*\}, \[activeTab\]\)/.test(app),
);
check(
  'drawer trava a rolagem do fundo enquanto aberto',
  app.includes(`document.body.style.overflow = 'hidden'`),
);
check(
  'existe "Pular para o conteúdo" e o main tem id conteudo',
  app.includes('href="#conteudo"') &&
    app.includes('Pular para o conteúdo') &&
    app.includes('id="conteudo"'),
);

// ---------------------------------------------------------------------------
// Parte 5: linguagem visual moderna e limpa na navegação (refresh 2026-12-09:
// índigo/azul no lugar do laranja; sans de sistema no lugar da serifada)
// ---------------------------------------------------------------------------
check(
  'logo é a maleta azul (imagem) com nome em sans, sem tile laranja',
  sidebar.includes(`from '../../assets/logo.svg'`) &&
    sidebar.includes('<img') &&
    sidebar.includes('logoUrl') &&
    sidebar.includes('font-sans') &&
    !sidebar.includes('font-serif') &&
    !sidebar.includes('from-orange-400') &&
    !sidebar.includes('from-orange-600'),
);
check(
  'item ativo é pílula índigo/azul (fundo suave + texto índigo)',
  sidebar.includes('rounded-full px-4 py-2.5') &&
    sidebar.includes('bg-accent-soft') &&
    sidebar.includes('text-accent-strong'),
);
check(
  'conta fica no rodapé da lateral (e-mail + sair)',
  sidebar.includes('Seus dados ficam separados por conta.') &&
    sidebar.includes('Sair'),
);
check(
  'Alertas mostra contador de alertas ativos na lateral',
  sidebar.includes('activeAlertsCount') &&
    sidebar.includes(`item.id === 'alertas'`),
);
check(
  'acento índigo/azul vale para a navegação (sem laranja em lugar nenhum)',
  !/from-orange|text-orange|bg-orange|orange-/.test(app) &&
    !/from-orange|text-orange|bg-orange|orange-/.test(sidebar),
);

// ---------------------------------------------------------------------------
// Parte 6: barra "Baixar PDF" não é coberta por navegação inferior
// ---------------------------------------------------------------------------
check(
  'barra fixa "Baixar PDF" encostada embaixo (bottom-4, sem nav embaixo)',
  resumePage.includes('bottom-4 z-40') &&
    resumePreview.includes('bottom-4 z-40') &&
    !resumePage.includes('bottom-[4.25rem]') &&
    !resumePreview.includes('bottom-[4.25rem]'),
  'ResumePage + ResumePreview',
);

// ---------------------------------------------------------------------------
// Parte 7: logo nova (maleta azul) presente no projeto e no build
// ---------------------------------------------------------------------------
const loginPage = fs.readFileSync('src/pages/LoginPage.tsx', 'utf8');
const indexHtml = fs.readFileSync('index.html', 'utf8');
const logoStat = fs.existsSync('src/assets/logo.svg')
  ? fs.statSync('src/assets/logo.svg')
  : null;
check(
  'arquivo da logo existe (src/assets/logo.svg, vetor)',
  logoStat !== null && logoStat.size > 500,
  logoStat ? `${logoStat.size} bytes` : 'arquivo ausente',
);
check(
  'login usa a mesma imagem da logo',
  loginPage.includes(`from '../assets/logo.svg'`) &&
    loginPage.includes('<img') &&
    loginPage.includes('logoUrl'),
);
check(
  'favicon é a maleta azul (public/favicon.svg)',
  fs.existsSync('public/favicon.svg') &&
    indexHtml.includes('./favicon.svg') &&
    fs.readFileSync('public/favicon.svg', 'utf8').includes('vc-blue'),
);
if (fs.existsSync('dist')) {
  // O SVG tem 1,3 KB: o Vite o embute como data URI no bundle JS em vez
  // de emitir arquivo separado (assetsInlineLimit padrão de 4 KB).
  const distJs = fs.existsSync('dist/assets')
    ? fs.readdirSync('dist/assets').filter((f) => f.endsWith('.js'))
    : [];
  const bundleHasLogo = distJs.some((f) =>
    fs.readFileSync(`dist/assets/${f}`, 'utf8').includes('vc-blue'),
  );
  check(
    'build inclui a logo (embutida no bundle JS, id vc-blue)',
    bundleHasLogo,
    distJs.join(', ') || 'sem JS em dist/assets',
  );
  check(
    'build inclui o favicon (dist/favicon.svg)',
    fs.existsSync('dist/favicon.svg'),
  );
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`,
);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
