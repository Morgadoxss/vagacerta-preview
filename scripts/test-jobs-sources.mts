/**
 * Testes das novas fontes de vagas e do feed vazio personalizado (Vagas).
 * Uso: npx tsx scripts/test-jobs-sources.mts
 *
 * Parte 1: parsers das novas fontes (InfoJobs, Catho, Vagas.com,
 * Empregos.com) com HTML realista — título, empresa, localidade, data,
 * URL e salário quando informado. Nada é inventado: só o que o HTML traz.
 * Parte 2: aprendizado genérico por conta — qualquer termo buscado com
 * frequência empurra vagas parecidas para cima no feed vazio; limpar o
 * histórico remove o boost. Nenhum termo pode estar fixo no código.
 * Parte 3: feed vazio — mais recentes primeiro; busca preenchida filtra
 * só o termo; verificações estáticas do auto-browse e da ordenação.
 * Parte 4: fumaça ao vivo — as páginas recentes reais de cada fonte nova
 * devolvem vagas parseáveis agora (rede).
 */
import fs from 'node:fs';
import {
  brDateToIso,
  dayMonthToIso,
  infoJobsDateToIso,
  parseCathoHtml,
  parseEmpregosComHtml,
  parseInfoJobsHtml,
  parseVagasComHtml,
  relativePtDateToIso,
  toSearchSlug,
} from '../server/jobSearchService.js';
import { publishedAtMs } from '../shared/jobFilters.js';
import {
  clearSearchHistory,
  loadSearchHistory,
  personalBoostForJob,
  recordJobInterest,
  recordSearch,
  topInterestTerms,
} from '../src/utils/searchHistory.ts';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const todayIso = new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Parte 1: parsers das novas fontes
// ---------------------------------------------------------------------------
const INFOJOBS_HTML = `
<div id="vacancy12291957" data-modelversion="" data-id="12291957" class="pt-24 px-24 cursor-pointer js_vacancyLoad js_cardLink" data-href="/vaga-de-auxiliar-administrativo-celulares-em-espirito-santo__12291957.aspx" data-testabbutton="false">
  <div class="d-flex flex-wrap gap-8"><div hidden class="js_date" data-value="2026/12/08 10:08:00"></div></div>
  <div class="d-flex gap-8 justify-content-between">
    <a class="text-decoration-none" href="/vaga-de-auxiliar-administrativo-celulares-em-espirito-santo__12291957.aspx">
      <h2 class="h3 font-weight-bold text-body mb-2 js_vacancyTitle">Auxiliar Administrativo - CELULARES</h2>
    </a>
    <div class="text-medium small text-nowrap">Ontem</div>
  </div>
  <div class="d-flex align-items-baseline">
    <div class="text-body">
      <a class="text-body text-decoration-none" href="https://www.infojobs.com.br/empresa-txm-vitoria-ltda__-10127602.aspx">TXM VITORIA <span class="text-nowrap">LTDA</span></a>
    </div>
  </div>
  <div>Vit&#xF3;ria - ES | , 0 Km de você.</div>
  <div>R$ 1.730,00 a R$ 1.900,00</div>
  <div>Menos de 1 ano</div>
  <div>Ensino M&#xE9;dio (2&#xBA; Grau)</div>
  <div>Presencial</div>
  <div>Auxiliar na separação de ordem de serviço e controle de qualidade.</div>
</div>
<div id="vacancy12291958" data-modelversion="" data-id="12291958" class="pt-24 px-24 cursor-pointer js_vacancyLoad js_cardLink" data-href="/vaga-de-assistente-administrativo-em-sao-paulo__12291958.aspx">
  <div class="d-flex flex-wrap gap-8"><div hidden class="js_date" data-value="2026/12/07 09:00:00"></div></div>
  <a href="/vaga-de-assistente-administrativo-em-sao-paulo__12291958.aspx"><h2 class="h3 js_vacancyTitle">Assistente Administrativo</h2></a>
  <a href="https://www.infojobs.com.br/empresa-acme-ltda__-1.aspx">ACME</a>
  <div>São Paulo - SP | , 0 Km de você.</div>
  <div>Presencial</div>
  <div>Rotinas administrativas e atendimento.</div>
</div>`;

const infoJobs = parseInfoJobsHtml(INFOJOBS_HTML);
check('InfoJobs: parseia 2 vagas', infoJobs.length === 2, `n=${infoJobs.length}`);
check(
  'InfoJobs: título, empresa, localidade e data da 1ª',
  infoJobs[0]?.title === 'Auxiliar Administrativo - CELULARES' &&
    infoJobs[0]?.company === 'TXM VITORIA LTDA' &&
    infoJobs[0]?.location === 'Vitória - ES' &&
    infoJobs[0]?.publishedAt === '2026-12-08',
  JSON.stringify(infoJobs[0]),
);
check(
  'InfoJobs: URL aponta para o anúncio real',
  infoJobs[0]?.url ===
    'https://www.infojobs.com.br/vaga-de-auxiliar-administrativo-celulares-em-espirito-santo__12291957.aspx',
  infoJobs[0]?.url ?? '',
);
check(
  'InfoJobs: salário de faixa extraído',
  (infoJobs[0]?.salary ?? '').includes('1.730') &&
    (infoJobs[0]?.salary ?? '').includes('1.900'),
  infoJobs[0]?.salary ?? '',
);
check(
  'InfoJobs: fonte e selo certos',
  infoJobs[0]?.source === 'infojobs' && infoJobs[0]?.sourceLabel === 'InfoJobs',
);

const CATHO_HTML = `
<li data-offer-item="39588076" data-blind="false" class="mb-5">
  <article class="offer highlight">
    <span class="tag pub_ontem mb-2">Publicada em 07/12</span>
    <h2 class="title_offer"><a href="/vagas/auxiliar-administrativo-jr./39588076" title="Auxiliar Administrativo Jr.">Auxiliar Administrativo Jr.</a></h2>
    <p class="mb-2"><span class="text-12">CIES GLOBAL</span></p>
    <p><span class="icon i_job_location"></span><strong>1 vaga</strong> - S&#xE3;o Paulo</p>
    <p><span class="icon i_salary"></span><strong>A Combinar</strong><span>+</span><strong>4 benefícios</strong></p>
  </article>
</li>
<li data-offer-item="39612172" data-blind="false" class="mb-5">
  <article class="offer">
    <span class="tag pub_hoje mb-2">Publicada Hoje</span>
    <h2 class="title_offer"><a href="/vagas/auxiliar-administrativo/39612172" title="Auxiliar Administrativo">Auxiliar Administrativo</a></h2>
    <p class="mb-2"><span class="text-12">FUNCIONAL EMPREGOS</span></p>
    <p><span class="icon i_job_location"></span><strong>2 vagas</strong> - Rio de Janeiro</p>
    <p><span class="icon i_salary"></span><strong>R$ 2.500,00</strong></p>
  </article>
</li>`;

const catho = parseCathoHtml(CATHO_HTML);
check('Catho: parseia 2 vagas', catho.length === 2, `n=${catho.length}`);
check(
  'Catho: título, empresa e localidade da 1ª',
  catho[0]?.title === 'Auxiliar Administrativo Jr.' &&
    catho[0]?.company === 'CIES GLOBAL' &&
    catho[0]?.location === 'São Paulo',
  JSON.stringify(catho[0]),
);
check(
  'Catho: data DD/MM vira ISO do mês corrente',
  (catho[0]?.publishedAt ?? '').endsWith('-12-07'),
  catho[0]?.publishedAt ?? '',
);
check(
  'Catho: "Publicada Hoje" vira hoje',
  catho[1]?.publishedAt === todayIso,
  catho[1]?.publishedAt ?? '',
);
check(
  'Catho: salário numérico extraído, "A Combinar" vira vazio',
  (catho[1]?.salary ?? '').includes('2.500') && catho[0]?.salary === undefined,
  `1ª=${catho[0]?.salary} 2ª=${catho[1]?.salary}`,
);
check(
  'Catho: URL aponta para o anúncio real',
  catho[0]?.url === 'https://www.catho.com.br/vagas/auxiliar-administrativo-jr./39588076',
  catho[0]?.url ?? '',
);

const VAGASCOM_HTML = `
<li class="vaga odd ">
  <header class="clearfix">
    <div class="informacoes-header">
      <h2 class="cargo">
        <a class="link-detalhes-vaga" data-id-vaga="2842450" title="Assistente Administrativo" id="v2842450" href="/vagas/v2842450/assistente-administrativo">
          <mark>Assistente</mark> Administrativo</a>
      </h2>
      <span class="emprVaga">Confidencial</span>
      <div class="nivelQtdVagas"><span class="nivelVaga">Auxiliar/Operacional</span></div>
    </div>
  </header>
  <div class="detalhes"><p>Ensino médio completo. Conhecimento no pacote office. Vale-Alimentação e Vale-Refeição.</p></div>
  <footer>
    <div class="vaga-local"><i class="bx bx-map"></i>São Paulo / SP</div>
    <span class="data-publicacao"><i class="bx bx-time-five"></i>09/11/2026</span>
  </footer>
</li>`;

const vagasCom = parseVagasComHtml(VAGASCOM_HTML);
check('Vagas.com: parseia 1 vaga', vagasCom.length === 1, `n=${vagasCom.length}`);
check(
  'Vagas.com: título sem <mark>, empresa, localidade e data',
  vagasCom[0]?.title === 'Assistente Administrativo' &&
    vagasCom[0]?.company === 'Confidencial' &&
    vagasCom[0]?.location === 'São Paulo / SP' &&
    vagasCom[0]?.publishedAt === '2026-11-09',
  JSON.stringify(vagasCom[0]),
);
check(
  'Vagas.com: descrição real do anúncio',
  (vagasCom[0]?.description ?? '').includes('Ensino médio completo'),
  vagasCom[0]?.description ?? '',
);
check(
  'Vagas.com: URL aponta para o anúncio real',
  vagasCom[0]?.url === 'https://www.vagas.com.br/vagas/v2842450/assistente-administrativo',
  vagasCom[0]?.url ?? '',
);

const EMPREGOSCOM_HTML = `
<div id="job-card" class="cmp-job-card-area-expand" role="button" tabindex="0" aria-label="Abrir detalhes da vaga Auxiliar administrativo" expand-clickable-area="true">
  <div class="flex flex-col"><h2 class="max-w-96 break-words"><span class="text-base text-cinza90 font-medium leading-[18px]">Auxiliar Administrativo</span></h2>
  <h3 class="text-sm lg:text-base text-ciano100 font-normal leading-[18px] text-wrap">LBV</h3></div>
  <div><button id="share" aria-label="Compartilhar vaga"><span class="sr-only">Compartilhar vaga</span></button></div>
  <div style="display:none;" id="share-modal-mobile"><a href="mailto:?subject=Auxiliar%20administrativo&amp;body=%2Fvaga%2F12081676%2Fauxiliar-administrativo-em-ipatinga-mg">Email</a></div>
  <div><img alt="Ícone de localização"><h3 title="Ipatinga, MG">Ipatinga, MG</h3></div>
  <div><img alt="Ícone de pessoa"><span>Presencial</span></div>
  <div><img alt="Ícone de calendário"><h3>Publicada hoje</h3></div>
  <div class="mt-2 mb-1"><div>VAGA ABERTA AUXILIAR ADMINISTRATIVO PRINCIPAIS ATIVIDADES Realizar contato telefônico com companhias aéreas. REQUISITOS Ensino médio completo. REMUNERAÇÃO E BENEFÍCIOS Salário: R$ 1.902,00 Vale-transporte.</div></div>
</div>`;

const empregosCom = parseEmpregosComHtml(EMPREGOSCOM_HTML);
check('Empregos.com: parseia 1 vaga', empregosCom.length === 1, `n=${empregosCom.length}`);
check(
  'Empregos.com: título, empresa, localidade, modalidade e data',
  empregosCom[0]?.title === 'Auxiliar administrativo' &&
    empregosCom[0]?.company === 'LBV' &&
    empregosCom[0]?.location === 'Ipatinga, MG' &&
    empregosCom[0]?.workMode === 'Presencial' &&
    empregosCom[0]?.publishedAt === todayIso,
  JSON.stringify(empregosCom[0]),
);
check(
  'Empregos.com: URL monta do link de compartilhar',
  empregosCom[0]?.url ===
    'https://www.empregos.com.br/vaga/12081676/auxiliar-administrativo-em-ipatinga-mg',
  empregosCom[0]?.url ?? '',
);
check(
  'Empregos.com: salário dentro da descrição é extraído',
  (empregosCom[0]?.salary ?? '').includes('1.902'),
  empregosCom[0]?.salary ?? '',
);
check(
  'Empregos.com: descrição sem o lixo do modal de compartilhar',
  !(empregosCom[0]?.description ?? '').includes('Compartilhar vaga') &&
    (empregosCom[0]?.description ?? '').includes('PRINCIPAIS ATIVIDADES'),
  (empregosCom[0]?.description ?? '').slice(0, 120),
);

// Auxiliares de data/slug
check('brDateToIso: 09/11/2026 -> 2026-11-09', brDateToIso('09/11/2026') === '2026-11-09');
check('infoJobsDateToIso: 2026/12/08 10:08:00 -> 2026-12-08', infoJobsDateToIso('2026/12/08 10:08:00') === '2026-12-08');
check(
  'relativePtDateToIso: "há 3 dias" volta 3 dias',
  relativePtDateToIso('Publicada há 3 dias', new Date('2026-12-09T12:00:00')) === '2026-12-06',
);
check(
  'relativePtDateToIso: "ontem" volta 1 dia',
  relativePtDateToIso('ontem', new Date('2026-12-09T12:00:00')) === '2026-12-08',
);
check(
  'dayMonthToIso: 07/12 no futuro volta um ano',
  dayMonthToIso('07/12', new Date('2026-06-01T12:00:00')) === '2025-12-07',
);
check('toSearchSlug: tira acento e espaços', toSearchSlug('Auxiliar Administrativo') === 'auxiliar-administrativo');
check('toSearchSlug: ciências contábeis', toSearchSlug('Ciências Contábeis') === 'ciencias-contabeis');

// ---------------------------------------------------------------------------
// Parte 2: aprendizado genérico por conta
// ---------------------------------------------------------------------------
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

const KEY = 'user:teste-123';
const now = Date.now();

{
  const storage = fakeStorage();
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  recordSearch(KEY, 'auxiliar administrativo', now, storage);
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  const history = loadSearchHistory(KEY, storage);
  check(
    'Aprendizado: 3 buscas iguais viram 1 termo com contagem 3',
    history.searches.length === 1 &&
      history.searches[0]?.term === 'auxiliar administrativo' &&
      history.searches[0]?.count === 3,
    JSON.stringify(history.searches),
  );
  const jobMatch = { title: 'Auxiliar Administrativo Jr', description: '' };
  const jobOther = { title: 'Desenvolvedor React', description: '' };
  const boostMatch = personalBoostForJob(jobMatch, history, now);
  const boostOther = personalBoostForJob(jobOther, history, now);
  check(
    'Aprendizado: vaga do termo buscado ganha boost, outra não',
    boostMatch.boost > 0 && boostOther.boost === 0,
    `match=${boostMatch.boost} outro=${boostOther.boost}`,
  );
  check(
    'Aprendizado: termo em destaque é o termo real buscado',
    boostMatch.topTerm === 'auxiliar administrativo' &&
      topInterestTerms(history, 2, now)[0] === 'auxiliar administrativo',
    boostMatch.topTerm,
  );
}

{
  // Genérico: qualquer outro termo funciona igual — nada fixo no código.
  const storage = fakeStorage();
  recordSearch(KEY, 'Auxiliar de Produção', now, storage);
  recordSearch(KEY, 'Auxiliar de Produção', now, storage);
  recordSearch(KEY, 'Auxiliar de Produção', now, storage);
  const history = loadSearchHistory(KEY, storage);
  const boostProd = personalBoostForJob(
    { title: 'Auxiliar de Produção', description: '' },
    history,
    now,
  );
  const boostAdm = personalBoostForJob(
    { title: 'Auxiliar Administrativo', description: '' },
    history,
    now,
  );
  check(
    'Aprendizado genérico: "auxiliar de produção" 3x sobe produção, não administrativo',
    boostProd.boost > 0 && boostAdm.boost === 0,
    `producao=${boostProd.boost} adm=${boostAdm.boost}`,
  );
}

{
  // Acento não atrapalha o aprendizado.
  const storage = fakeStorage();
  recordSearch(KEY, 'Ciências Contábeis', now, storage);
  recordSearch(KEY, 'Ciências Contábeis', now, storage);
  const history = loadSearchHistory(KEY, storage);
  const boost = personalBoostForJob(
    { title: 'Analista de Ciências Contábeis', description: '' },
    history,
    now,
  );
  check('Aprendizado: acento é ignorado no match', boost.boost > 0, `boost=${boost.boost}`);
}

{
  // Cliques em vagas também ensinam (palavras do título, peso menor).
  const storage = fakeStorage();
  recordJobInterest(KEY, { title: 'Auxiliar de Produção' }, now, storage);
  recordJobInterest(KEY, { title: 'Auxiliar de Produção' }, now, storage);
  const history = loadSearchHistory(KEY, storage);
  const boost = personalBoostForJob(
    { title: 'Auxiliar de Produção - Turno da noite', description: '' },
    history,
    now,
  );
  check('Aprendizado: cliques no título geram boost', boost.boost > 0, `boost=${boost.boost}`);
  const boostOther = personalBoostForJob(
    { title: 'Desenvolvedor React', description: '' },
    history,
    now,
  );
  check('Aprendizado: clique não empurra vaga sem relação', boostOther.boost === 0);
}

{
  // Sem histórico, ninguém sobe; limpar apaga o boost.
  const storage = fakeStorage();
  const empty = loadSearchHistory(KEY, storage);
  check(
    'Aprendizado: sem histórico o boost é sempre 0',
    personalBoostForJob({ title: 'Auxiliar Administrativo', description: '' }, empty, now).boost === 0,
  );
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  clearSearchHistory(KEY, storage);
  const cleared = loadSearchHistory(KEY, storage);
  check(
    'Aprendizado: "esquecer o que eu busco" zera o histórico e o boost',
    cleared.searches.length === 0 &&
      cleared.words.length === 0 &&
      personalBoostForJob(
        { title: 'Auxiliar Administrativo', description: '' },
        cleared,
        now,
      ).boost === 0,
  );
}

{
  // Isolamento por conta: outra chave não herda o aprendizado.
  const storage = fakeStorage();
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  const other = loadSearchHistory('user:outra-conta', storage);
  check(
    'Aprendizado: histórico não vaza para outra conta',
    other.searches.length === 0 && other.words.length === 0,
  );
}

// Nenhum termo pode estar fixo como preferido no código de aprendizado.
const searchHistorySrc = fs.readFileSync('src/utils/searchHistory.ts', 'utf8');
check(
  'Aprendizado: nenhum termo de exemplo fixo no código',
  !/auxiliar administrativo|auxiliar de produ[cç][aã]o|ci[eê]ncias cont[aá]beis/i.test(
    searchHistorySrc,
  ),
);
const jobsPageSrc = fs.readFileSync('src/pages/JobsPage.tsx', 'utf8');
check(
  'Aprendizado: JobsPage não tem termo preferido fixo',
  !/recordSearch\([^)]*'auxiliar/i.test(jobsPageSrc),
);

// ---------------------------------------------------------------------------
// Parte 3: feed vazio — mais recentes primeiro; busca cheia filtra o termo
// ---------------------------------------------------------------------------
{
  const jobs = [
    { publishedAt: '2026-12-07' },
    { publishedAt: undefined },
    { publishedAt: '2026-12-09' },
    { publishedAt: '2026-12-08' },
  ];
  const sorted = [...jobs].sort((a, b) => publishedAtMs(b) - publishedAtMs(a));
  check(
    'Feed vazio: ordena por recência (09, 08, 07, sem data por último)',
    sorted[0]?.publishedAt === '2026-12-09' &&
      sorted[1]?.publishedAt === '2026-12-08' &&
      sorted[2]?.publishedAt === '2026-12-07' &&
      sorted[3]?.publishedAt === undefined,
    JSON.stringify(sorted.map((j) => j.publishedAt)),
  );
  // Boost pessoal decide antes da recência no feed vazio.
  const storage = fakeStorage();
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  recordSearch(KEY, 'Auxiliar Administrativo', now, storage);
  const history = loadSearchHistory(KEY, storage);
  const feed = [
    { title: 'Desenvolvedor React', description: '', publishedAt: '2026-12-09' },
    { title: 'Auxiliar Administrativo', description: '', publishedAt: '2026-12-07' },
  ];
  const ranked = [...feed].sort(
    (a, b) =>
      personalBoostForJob(b, history, now).boost -
        personalBoostForJob(a, history, now).boost ||
      publishedAtMs(b) - publishedAtMs(a),
  );
  check(
    'Feed vazio: vaga do termo buscado sobe mesmo sendo mais antiga',
    ranked[0]?.title === 'Auxiliar Administrativo',
    JSON.stringify(ranked.map((j) => j.title)),
  );
}

const serverSrc = fs.readFileSync('server/jobSearchService.ts', 'utf8');
check(
  'Fontes: InfoJobs, Catho, Vagas.com e Empregos.com buscadas junto às demais',
  ['searchInfoJobsJobs', 'searchCathoJobs', 'searchVagasComJobs', 'searchEmpregosComJobs'].every(
    (fn) => serverSrc.includes(fn),
  ),
);
check(
  'Feed vazio: servidor ordena por data quando a busca está vazia',
  serverSrc.includes('isBrowse') && serverSrc.includes('publishedMs(b) - publishedMs(a)'),
);
check(
  'Fontes: atalhos diretos incluem as 4 novas fontes',
  ['InfoJobs', 'Catho', 'Vagas.com', 'Empregos.com'].every((label) =>
    serverSrc.includes(`label: '${label}'`),
  ),
);
const routeSrc = fs.readFileSync('server/index.ts', 'utf8');
check(
  'Rota: busca vazia é aceita (só 1 caractere é recusado)',
  routeSrc.includes('query.length === 1'),
);
check(
  'JobsPage: abre a aba já navegando (auto-browse com busca vazia)',
  jobsPageSrc.includes("executeSearch('', '')") && jobsPageSrc.includes('autoBrowsedRef'),
);
check(
  'JobsPage: ordenação do feed vazio usa boost + recência',
  jobsPageSrc.includes('publishedAtMs(b) - publishedAtMs(a)') &&
    jobsPageSrc.includes('boostOf(b) - boostOf(a)'),
);
check(
  'JobsPage: botão "Esquecer o que eu busco" existe',
  jobsPageSrc.includes('Esquecer o que eu busco'),
);
check(
  'JobsPage: notinha explica o porquê ("porque você busca bastante")',
  jobsPageSrc.includes('porque você busca bastante por isso'),
);
check(
  'JobsPage: filtro por fonte inclui as 4 novas fontes',
  ["['infojobs', 'InfoJobs']", "['catho', 'Catho']", "['vagascom', 'Vagas.com']", "['empregoscom', 'Empregos.com']"].every(
    (s) => jobsPageSrc.includes(s),
  ),
);
check(
  'JobsPage: selo "Pra você" nas vagas impulsionadas',
  jobsPageSrc.includes('Pra você'),
);

// ---------------------------------------------------------------------------
// Parte 4: fumaça ao vivo — páginas recentes reais devolvem vagas parseáveis
// ---------------------------------------------------------------------------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const liveTargets: Array<{
  name: string;
  url: string;
  parse: (html: string) => Array<{ title: string; url: string }>;
}> = [
  { name: 'InfoJobs recentes', url: 'https://www.infojobs.com.br/empregos.aspx', parse: parseInfoJobsHtml },
  { name: 'Catho recentes', url: 'https://www.catho.com.br/vagas/', parse: parseCathoHtml },
  {
    name: 'Vagas.com recentes',
    url: 'https://www.vagas.com.br/vagas-de-emprego?ordenar_por=mais_recentes',
    parse: parseVagasComHtml,
  },
  { name: 'Empregos.com recentes', url: 'https://www.empregos.com.br/vagas/', parse: parseEmpregosComHtml },
];
for (const target of liveTargets) {
  try {
    const html = await fetchHtml(target.url);
    const jobs = target.parse(html);
    check(
      `Ao vivo: ${target.name} devolve vagas reais parseáveis`,
      jobs.length >= 3 && jobs.every((j) => j.title && j.url.startsWith('https://')),
      `n=${jobs.length} ex.: ${jobs[0]?.title ?? '—'}`,
    );
  } catch (err) {
    check(`Ao vivo: ${target.name} devolve vagas reais parseáveis`, false, err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passaram.`);
if (failed.length > 0) {
  console.log('FALHAS:');
  for (const f of failed) console.log(` - ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
  process.exit(1);
}
