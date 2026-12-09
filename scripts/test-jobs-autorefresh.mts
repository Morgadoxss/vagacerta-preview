/**
 * Testes da atualização automática da lista de vagas (Vagas).
 * Uso: npx tsx scripts/test-jobs-autorefresh.mts
 *
 * Parte 1: lógica real (não só texto) — identidade estável da vaga,
 * detecção de vagas novas e texto de "atualizado há...".
 * Parte 2: verificação estática do código-fonte — intervalo de 60 s,
 * pausa ao digitar e com aba escondida, sem sobrepor buscas, falha que
 * mantém a lista antiga, selo "Nova" no topo, botão manual e indicador
 * de última atualização.
 */
import fs from 'node:fs';
import {
  detectNewJobs,
  formatUpdatedAgo,
  jobIdentityKey,
} from '../shared/jobFilters.ts';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const jobs = fs.readFileSync('src/pages/JobsPage.tsx', 'utf8');
const css = fs.readFileSync('src/index.css', 'utf8');
const filters = fs.readFileSync('shared/jobFilters.ts', 'utf8');

// ---------------------------------------------------------------------------
// Parte 1: identidade estável da vaga
// ---------------------------------------------------------------------------
const gupyA = {
  source: 'gupy',
  title: 'Estágio em TI',
  company: 'Acme',
  url: 'https://gupy.io/vaga/1',
};
const gupyA2 = { ...gupyA };
check(
  'mesma vaga tem a mesma chave entre buscas',
  jobIdentityKey(gupyA) === jobIdentityKey(gupyA2),
);
check(
  'chave ignora maiúsculas e acentos no título/empresa',
  jobIdentityKey(gupyA) ===
    jobIdentityKey({
      source: 'gupy',
      title: 'ESTÁGIO EM TI',
      company: 'ACME',
      url: 'https://gupy.io/vaga/1',
    }),
);
check(
  'vagas diferentes têm chaves diferentes',
  jobIdentityKey(gupyA) !==
    jobIdentityKey({ ...gupyA, url: 'https://gupy.io/vaga/2' }),
);
// Vagas do Gemini recebem id com Date.now() a cada busca — o id NÃO pode
// ser a identidade, senão toda vaga pareceria nova a cada atualização.
const geminiA = {
  source: 'web',
  title: 'Assistente Administrativo',
  company: 'Beta',
  url: 'https://exemplo.com/vaga',
};
const geminiARefresh = { ...geminiA };
check(
  'vaga Gemini (id com timestamp) mantém a mesma chave entre buscas',
  jobIdentityKey(geminiA) === jobIdentityKey(geminiARefresh),
);

// ---------------------------------------------------------------------------
// Parte 1b: detecção de vagas novas
// ---------------------------------------------------------------------------
const prev = new Set([jobIdentityKey(gupyA)]);
const fresh = detectNewJobs(prev, [
  gupyA,
  { source: 'gupy', title: 'Estágio em TI', company: 'Acme', url: 'https://gupy.io/vaga/9' },
]);
check(
  'detecta só a vaga que não estava no resultado anterior',
  fresh.length === 1 && fresh[0].url === 'https://gupy.io/vaga/9',
);
check(
  'sem resultado anterior, nada é marcado como novo',
  detectNewJobs(null, [gupyA]).length === 0,
);
check(
  'resultado repetido não tem vagas novas',
  detectNewJobs(prev, [gupyA]).length === 0,
);

// ---------------------------------------------------------------------------
// Parte 1c: texto de "atualizado há..."
// ---------------------------------------------------------------------------
const now = Date.now();
check('menos de 10 s vira "Atualizado agora"', formatUpdatedAgo(now - 5_000, now) === 'Atualizado agora');
check('30 s vira "Atualizado há 30 s"', formatUpdatedAgo(now - 30_000, now) === 'Atualizado há 30 s');
check('1 min vira "Atualizado há 1 min"', formatUpdatedAgo(now - 65_000, now) === 'Atualizado há 1 min');
check('12 min vira "Atualizado há 12 min"', formatUpdatedAgo(now - 12 * 60_000, now) === 'Atualizado há 12 min');
check(
  'nunca mostra data/hora absoluta',
  !/\d{2}:\d{2}/.test(formatUpdatedAgo(now - 65_000, now)),
);

// ---------------------------------------------------------------------------
// Parte 2: intervalo e regras de pausa
// ---------------------------------------------------------------------------
check(
  'intervalo de atualização é 60 s',
  jobs.includes('AUTO_REFRESH_MS = 60_000') && jobs.includes('setInterval') && jobs.includes('AUTO_REFRESH_MS'),
);
check(
  'polling só existe quando há resultado e não está na aba Salvas',
  jobs.includes('if (!result || savedOnly) return;'),
);
check(
  'aba escondida pausa (document.hidden) e voltar renova na hora',
  jobs.includes("document.hidden") &&
    jobs.includes("visibilitychange") &&
    jobs.includes('if (!document.hidden) void refreshJobs();'),
);
check(
  'digitar pausa a atualização (3 s após a última tecla)',
  jobs.includes('TYPING_PAUSE_MS = 3_000') &&
    jobs.includes('Date.now() - lastTypingRef.current < TYPING_PAUSE_MS'),
);
check(
  'ciclo não começa se a busca anterior ainda está rodando',
  jobs.includes('if (refreshingRef.current) return;'),
);
check(
  'intervalo e listener morrem na limpeza do efeito',
  jobs.includes('window.clearInterval(id)') &&
    jobs.includes("document.removeEventListener('visibilitychange', onVisibility)"),
);
check(
  'busca manual não reseta os filtros (refresh não toca sourceFilter)',
  jobs.includes('setSourceFilter') &&
    !/refreshJobs[\s\S]*?setSourceFilter/.test(
      jobs.split('const refreshJobs')[1]?.split('}, []);')[0] ?? '',
    ),
);

// ---------------------------------------------------------------------------
// Parte 2b: falha mantém a lista antiga
// ---------------------------------------------------------------------------
check(
  'falha na atualização só marca erro, sem limpar o resultado',
  /catch \{\s*\/\/ Mantém a lista antiga/.test(jobs) &&
    jobs.includes('setRefreshError(true)'),
);
check(
  'aviso pequeno de falha, sem apagar a lista',
  jobs.includes('Não foi possível atualizar agora — mostrando a lista anterior.'),
);

// ---------------------------------------------------------------------------
// Parte 2c: vagas novas no topo, com selo e destaque
// ---------------------------------------------------------------------------
check(
  'ordenação coloca vagas novas antes das demais',
  jobs.includes('const aNew = newJobIds.has(a.id);') &&
    jobs.includes('if (aNew !== bNew) return aNew ? -1 : 1;'),
);
check(
  'cartão de vaga nova tem selo "Nova"',
  jobs.includes('Nova') && jobs.includes("newJobIds.has(job.id)"),
);
check(
  'cartão de vaga nova recebe a classe de destaque job-new',
  jobs.includes("' job-new'") || jobs.includes('" job-new"'),
);
check(
  'pílula "N vagas novas" aparece e pode ser dispensada',
  jobs.includes('vagas novas') &&
    jobs.includes('visibleNewCount') &&
    jobs.includes('onClick={() => setNewJobIds(new Set())}'),
);
check(
  'toast avisa quantas vagas novas chegaram',
  jobs.includes('vaga nova acabou de chegar') &&
    jobs.includes('vagas novas acabaram de chegar'),
);
check(
  'busca manual zera o destaque de novas e a base de comparação',
  jobs.includes('seenKeysRef.current = new Set(data.jobs.map(jobIdentityKey))') &&
    jobs.includes('setNewJobIds(new Set())'),
);

// ---------------------------------------------------------------------------
// Parte 2d: indicador de última atualização e botão manual
// ---------------------------------------------------------------------------
check(
  'indicador mostra "Atualizado..." com o relógio relativo',
  jobs.includes('formatUpdatedAgo(lastUpdatedAt, nowTick)'),
);
check(
  'botão manual "Atualizar agora" chama a mesma renovação',
  jobs.includes('Atualizar agora') && jobs.includes('onClick={() => void refreshJobs()}'),
);
check(
  'botão manual mostra "Atualizando..." enquanto busca',
  jobs.includes("refreshing ? 'Atualizando...' : 'Atualizar agora'"),
);

// ---------------------------------------------------------------------------
// Parte 2e: animação do destaque (rápida, só sombra, sem zoom)
// ---------------------------------------------------------------------------
check("keyframes 'job-new' existe em index.css", css.includes('@keyframes job-new'));
check("classe '.job-new' existe em index.css", css.includes('.job-new'));
const jobNewBlock = css.split('@keyframes job-new')[1]?.split('@keyframes')[0] ?? '';
check(
  'job-new é só sombra (sem transform/scale)',
  /box-shadow/.test(jobNewBlock) && !/transform|scale\(/.test(jobNewBlock),
);
check(
  'job-new dura 0,6s (rápido, como as outras entradas)',
  /\.job-new\s*\{[^}]*animation: job-new 0\.6s/.test(css),
);

// ---------------------------------------------------------------------------
// Resumo
// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passaram.`);
if (failed.length > 0) {
  console.log(`FALHAS: ${failed.map((f) => f.name).join('; ')}`);
  process.exit(1);
}
