/**
 * Testes do carregamento infinito ao buscar vagas com filtro
 * (reclamação do Guilherme, 2026-12-15).
 * Uso: npx tsx scripts/test-search-loading.mts
 *
 * Causa raiz: a atualização automática (60 s) roubava a sequência da
 * busca manual em andamento; a resposta era descartada e o estado de
 * carregando nunca desligava. E não havia teto de tempo: o caminho
 * Gemini (Indeed/CIEE) podia segurar a busca inteira.
 */
import fs from 'node:fs';
import { SearchSequenceGate } from '../shared/searchRace.ts';
import { withTimeout } from '../shared/withTimeout.ts';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// --- Atualização automática durante busca manual não trava o loading ---
{
  const gate = new SearchSequenceGate();
  const manual = gate.beginManual(); // busca com filtro começa, loading liga
  const refresh = gate.beginRefresh(); // timer de 60 s dispara no meio
  check(
    'atualização automática não começa durante busca manual',
    refresh === null,
  );
  check(
    'resposta da busca manual continua valendo',
    gate.isCurrent(manual),
  );
  check(
    'loading desliga quando a busca manual termina',
    gate.finishManual(manual) === true && !gate.isManualInFlight(),
  );
  check(
    'atualização automática volta a poder rodar depois',
    gate.beginRefresh() !== null,
  );
}

// --- Busca manual mais nova vence; a antiga não desliga o loading dela ---
{
  const gate = new SearchSequenceGate();
  const first = gate.beginManual();
  const second = gate.beginManual();
  check('resposta da busca antiga é descartada', !gate.isCurrent(first));
  check(
    'busca antiga terminando não desliga o loading da nova',
    gate.finishManual(first) === false && gate.isManualInFlight(),
  );
  check(
    'busca nova terminando desliga o loading',
    gate.finishManual(second) === true && !gate.isManualInFlight(),
  );
}

// --- Atualização automática antes, busca manual depois ---
{
  const gate = new SearchSequenceGate();
  const refresh = gate.beginRefresh();
  const manual = gate.beginManual();
  check(
    'resposta da atualização antiga é descartada',
    refresh !== null && !gate.isCurrent(refresh),
  );
  check(
    'loading da busca manual desliga no fim',
    gate.finishManual(manual) === true,
  );
}

// --- Fonte/Gemini que nunca responde não trava a busca ---
{
  const started = Date.now();
  let message = '';
  try {
    await withTimeout(
      new Promise<never>(() => {}), // nunca responde
      60,
      'demorou demais',
    );
  } catch (err) {
    message = err instanceof Error ? err.message : '';
  }
  check(
    'promise que nunca responde estoura o teto com a mensagem dada',
    message === 'demorou demais' && Date.now() - started < 2000,
    `${Date.now() - started}ms`,
  );
  const value = await withTimeout(Promise.resolve(42), 1000, 'demorou');
  check('promise rápida passa normalmente pelo teto', value === 42);
  let rejected = '';
  try {
    await withTimeout(Promise.reject(new Error('falha da fonte')), 1000, 'demorou');
  } catch (err) {
    rejected = err instanceof Error ? err.message : '';
  }
  check('erro da fonte continua sendo o erro dela', rejected === 'falha da fonte');
}

// --- Fiação no código (cliente e servidor) ---
const jobsPage = fs.readFileSync('src/pages/JobsPage.tsx', 'utf8');
const api = fs.readFileSync('src/services/api.ts', 'utf8');
const server = fs.readFileSync('server/jobSearchService.ts', 'utf8');
check(
  'JobsPage usa a trava de sequência (busca manual x atualização)',
  jobsPage.includes('SearchSequenceGate') &&
    jobsPage.includes('beginRefresh()') &&
    jobsPage.includes('finishManual(seq)'),
);
check(
  'cliente tem teto de tempo na busca de vagas, com mensagem em português',
  api.includes('JOB_SEARCH_TIMEOUT_MS') &&
    api.includes('AbortSignal.timeout') &&
    api.includes('A busca demorou demais'),
);
check(
  'servidor limita o caminho Gemini e roda a 2ª rodada PCD em paralelo',
  server.includes('GEMINI_JOB_SEARCH_TIMEOUT_MS') &&
    server.includes('withTimeout(') &&
    server.includes('...variantSearches'),
);

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} testes passaram`,
);
if (failed.length > 0) process.exit(1);
