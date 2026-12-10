/**
 * Teste da mini landing page + polimento da tela de login.
 * Uso: npx tsx scripts/test-landing-login.mts
 *
 * Parte 1 (estática): a tela de login mostra a apresentação (3 passos,
 * benefícios, prévia de exemplo) sem quebrar o login; o texto repetido
 * de "Criar conta" sumiu; os links "Voltar para o login" estão
 * centralizados; o banner verde não vaza da borda do cartão; os links
 * de Termos/Privacidade abrem conteúdo de verdade. A prévia é um mock
 * genérico e bonito, sem nome de pessoa ("Seu nome") — o nome "Mariana"
 * não aparece em nenhuma tela.
 *
 * Parte 2 (runtime): a abertura do site faz cada chamada uma vez só —
 * checkApiHealth() chamado 2 vezes (sequencial e em paralelo) bate no
 * /api/health exatamente 1 vez, porque o payload fica guardado numa
 * única promise; e a tela de login não busca /api/auth/google/config
 * separada (o health já traz googleConfigured).
 */
import fs from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function read(rel: string): string {
  return fs.readFileSync(`${ROOT}/${rel}`, 'utf8');
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

async function part1Static(): Promise<void> {
  console.log('\n=== Parte 1: landing + polimento da tela de login ===');
  const login = read('src/pages/LoginPage.tsx');
  const intro = read('src/components/ui/LoginIntro.tsx');
  const legal = read('src/components/ui/LegalModal.tsx');
  const api = read('src/services/api.ts');
  const app = read('src/App.tsx');

  // --- Mini landing page ---
  check(
    'tela de login renderiza a apresentação (LoginIntro)',
    login.includes('<LoginIntro />'),
  );
  check(
    'apresentação fica ao lado no desktop e empilhada no celular',
    login.includes('lg:flex-row') && login.includes('flex-col'),
  );
  check(
    'login vem primeiro no celular (botão de entrar visível sem rolar)',
    login.includes('order-1 w-full max-w-md') &&
      login.includes('order-2 w-full max-w-xl'),
  );
  check(
    'login fica fixo no desktop enquanto a apresentação rola',
    login.includes('lg:sticky'),
  );
  check(
    'apresentação mostra os 3 passos',
    intro.includes('Cole a descrição da vaga') &&
      intro.includes('Envie os seus dados') &&
      intro.includes('Receba o currículo adaptado'),
  );
  check(
    'apresentação mostra os benefícios (tempo, filtros de RH, alertas, treino)',
    intro.includes('Economize tempo') &&
      intro.includes('filtros de RH (ATS)') &&
      intro.includes('alertas por e-mail') &&
      intro.includes('Treino de entrevista'),
  );
  check(
    'apresentação não promete emprego nem números inventados',
    !/garantimos emprego|garante emprego|100% de chance/i.test(intro),
  );
  check(
    'prévia visual é um mock genérico e bonito, sem nome de pessoa, e avisa que é exemplo',
    !intro.includes('Mariana') &&
      intro.includes('Seu nome') &&
      intro.includes('Cargo desejado') &&
      intro.includes('Exemplo — um currículo gerado no VagaCerta'),
  );
  check(
    'mock da prévia tem acabamento premium: monograma, cabeçalho em gradiente, selo de exemplo e chips de habilidades',
    intro.includes('SN') &&
      intro.includes('bg-gradient-to-br from-accent') &&
      intro.includes('Exemplo') &&
      intro.includes('MOCK_SKILLS') &&
      intro.includes('rounded-[20px]'),
  );
  check(
    'nenhuma tela cita "Mariana": nem a landing, nem o exemplo, nem os banners, nem o toast (os identificadores do exemplo legado vivem só em shared/sampleUtils.ts, como dados de detecção/migração — ver test-legacy-sample.mts)',
    !intro.includes('Mariana') &&
      !read('src/data/samples.ts').includes('Mariana') &&
      !read('src/pages/HomePage.tsx').includes('Mariana') &&
      !read('src/pages/ResumePage.tsx').includes('Mariana') &&
      !read('src/App.tsx').includes('Mariana') &&
      !read('src/hooks/useAppState.ts').includes('Mariana') &&
      !read('shared/types.ts').includes('Mariana'),
  );
  check(
    'currículo de exemplo é neutro: nome genérico e sem nome de pessoa',
    read('src/data/samples.ts').includes("name: 'Currículo de exemplo'") &&
      read('src/data/samples.ts').includes("fullName: 'Seu nome'") &&
      read('shared/sampleUtils.ts').includes(
        "SAMPLE_RESUME_NAME = 'Currículo de exemplo'",
      ),
  );
  check(
    'login continua a 1 toque: botão de entrar e criar conta presentes',
    login.includes('Entrar e receber código') &&
      login.includes('Não tenho conta — criar a minha'),
  );

  // --- Polimento: texto repetido ---
  check(
    '"Você ainda não tem conta" aparece só 1 vez (banner verde) — descrição não repete',
    countOccurrences(login, 'Você ainda não tem conta') === 1,
    `${countOccurrences(login, 'Você ainda não tem conta')} ocorrência(s)`,
  );

  // --- Polimento: alinhamento dos links ---
  const voltarButtons = login.match(
    /Voltar para o login/g,
  );
  check(
    'links "Voltar para o login" centralizados (w-full text-center)',
    (voltarButtons?.length ?? 0) === 2 &&
      countOccurrences(login, 'w-full text-center text-xs font-medium text-accent hover:underline') >= 2,
    `${voltarButtons?.length ?? 0} botão(ões) "Voltar para o login"`,
  );

  // --- Polimento: bordinha do banner verde ---
  check(
    'cartão do login corta o banner verde no raio da borda (overflow-hidden)',
    login.includes('editorial-card space-y-4 overflow-hidden p-6'),
  );

  // --- Polimento: Termos e Privacidade com conteúdo de verdade ---
  check(
    'rodapé do login tem links de Termos de Uso e Política de Privacidade',
    login.includes('Termos de Uso') &&
      login.includes('Política de Privacidade') &&
      login.includes("setLegalDoc('termos')") &&
      login.includes("setLegalDoc('privacidade')"),
  );
  check(
    'rodapé principal do site também tem os links legais',
    app.includes('Termos de Uso') && app.includes('Política de Privacidade'),
  );
  check(
    'Termos falam de conta por usuário e de não garantir emprego',
    legal.includes('Um e-mail = uma conta') &&
      legal.includes('não garante emprego'),
  );
  check(
    'Privacidade cita Supabase (código), SendGrid (alertas) e Gemini (IA)',
    legal.includes('Supabase') &&
      legal.includes('SendGrid') &&
      legal.includes('Gemini'),
  );
  check(
    'Privacidade diz que os dados nunca se misturam entre contas',
    legal.includes('nunca se misturam com os de outra pessoa'),
  );
  check(
    'modal legal abre e fecha (Escape + botão Entendi)',
    legal.includes("e.key === 'Escape'") && legal.includes('Entendi'),
  );
}

async function part2NoDuplicateRequests(): Promise<void> {
  console.log('\n=== Parte 2: sem requisição duplicada na abertura ===');
  const login = read('src/pages/LoginPage.tsx');
  const api = read('src/services/api.ts');
  const app = read('src/App.tsx');

  check(
    'checkApiHealth não busca /api/health de novo (reutiliza o payload guardado)',
    !api.includes("requestJson('/api/health'"),
  );
  check(
    'tela de login não importa mais fetchGoogleConfig',
    !login.includes('fetchGoogleConfig'),
  );
  check(
    'App passa googleConfigured (do health) para a tela de login',
    app.includes('googleConfigured={googleConfigured}') &&
      login.includes('googleConfigured?: boolean | null'),
  );

  // Runtime: substitui o fetch global por um stub que conta cada chamada
  // ao /api/health e responde o payload do health. (O endereço da API
  // vem de import.meta.env, que o tsx deixa vazio — então o teste não
  // depende de servidor local nem de variável de ambiente: o que está
  // em prova é a lógica de cache do checkApiHealth.)
  let healthHits = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url = String(input);
    if (url === '/api/health' || url.endsWith('/api/health')) {
      healthHits += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          envKeyConfigured: true,
          googleConfigured: true,
          defaultModel: 'gemini-4-hydrogen',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return realFetch(input as never, init as never);
  }) as typeof fetch;

  try {
    const { checkApiHealth } = (await import(
      '../src/services/api.js'
    )) as typeof import('../src/services/api.js');

    const first = await checkApiHealth();
    const [second, third] = await Promise.all([
      checkApiHealth(),
      checkApiHealth(),
    ]);
    check(
      'checkApiHealth chamado 3 vezes (1 sequencial + 2 em paralelo) bate no /api/health só 1 vez',
      healthHits === 1,
      `${healthHits} chamada(s) ao /api/health`,
    );
    check(
      'o payload guardado traz googleConfigured (sem precisar de outra rota)',
      first.googleConfigured === true &&
        second.googleConfigured === true &&
        third.googleConfigured === true,
    );
    check(
      'o payload guardado traz envKeyConfigured',
      first.envKeyConfigured === true,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

await part1Static();
await part2NoDuplicateRequests();

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
