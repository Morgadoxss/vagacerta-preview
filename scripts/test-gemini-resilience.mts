/**
 * Resiliência ao 503 do Gemini (sobrecarga do Google).
 *
 * O modelo devolve 503 ("high demand") quando está sobrecarregado — é
 * transitório. O site agora: tenta de novo sozinho com espera, troca para
 * o Flash-Lite se o modelo escolhido continuar recusando, cai para o Modo
 * Local avisando honestamente, e nunca mostra a mensagem crua em inglês.
 *
 * Uso: npx tsx scripts/test-gemini-resilience.mts
 */
import {
  GEMINI_LOCAL_FALLBACK_NOTICE,
  GEMINI_MODEL_FALLBACK_NOTICE,
  GEMINI_OVERLOAD_MESSAGE,
  GEMINI_RETRIED_NOTICE,
  GeminiOverloadError,
  callWithGeminiResilience,
  describeGeminiError,
  isGeminiAuthError,
  isGeminiOverloadError,
  isGeminiQuotaError,
  isGeminiRetryableError,
  noticeForGeminiAttempt,
} from '../shared/geminiResilience.ts';
import type { GeminiModelId } from '../shared/types.ts';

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

const SDK_503 =
  '503 gemini-4-hydrogen is currently experiencing high demand, spikes in demand are usually temporary. Please try again later.';

function noSleep() {
  return Promise.resolve();
}

// --- Classificação do erro -------------------------------------------------

check('503 do SDK é sobrecarga', isGeminiOverloadError(new Error(SDK_503)));
check(
  '"high demand" é sobrecarga',
  isGeminiOverloadError(new Error('model is currently experiencing high demand')),
);
check('429 é cota', isGeminiQuotaError(new Error('429 Resource exhausted: quota exceeded')));
check('429 é tentável', isGeminiRetryableError(new Error('429 quota')));
check('503 é tentável', isGeminiRetryableError(new Error(SDK_503)));
check('401 é auth', isGeminiAuthError(new Error('401 API key not valid')));
check('401 não é tentável', !isGeminiRetryableError(new Error('401 API key not valid')));
check(
  'erro genérico não é tentável',
  !isGeminiRetryableError(new Error('A resposta da IA veio vazia.')),
);

const described503 = describeGeminiError(new Error(SDK_503));
check('503 classifica como overload', described503.code === 'overload');
check(
  'mensagem de sobrecarga é em português',
  described503.message === GEMINI_OVERLOAD_MESSAGE &&
    !/high demand|currently experiencing|Please try again|503/i.test(described503.message) &&
    described503.message.includes('sobrecarregado'),
);
check(
  '429 classifica como quota',
  describeGeminiError(new Error('429 quota')).code === 'quota',
);
check(
  '401 classifica como auth',
  describeGeminiError(new Error('API key invalid')).code === 'auth',
);
check(
  'erro genérico vira mensagem em português',
  describeGeminiError(new Error('boom')).code === 'generic' &&
    !describeGeminiError(new Error('boom')).message.includes('boom'),
);

// --- Tentativas com espera -------------------------------------------------

{
  let calls = 0;
  const waits: number[] = [];
  const result = await callWithGeminiResilience(
    async () => {
      calls++;
      if (calls < 3) throw new Error(SDK_503);
      return 'ok';
    },
    {
      sleep: async (ms) => {
        waits.push(ms);
      },
    },
  );
  check('503 duas vezes e sucesso na 3ª completa', result.value === 'ok');
  check('3ª tentativa usa o modelo escolhido', result.modelUsed === 'gemini-4-hydrogen');
  check('sem troca de modelo quando o escolhido responde', result.fellBack === false);
  check('conta 2 retentativas', result.retries === 2);
  check('espera crescente entre tentativas', waits.join(',') === '2000,5000', waits.join(','));
}

{
  let calls = 0;
  const result = await callWithGeminiResilience(
    async () => {
      calls++;
      if (calls < 2) throw new Error('429 quota');
      return 'ok';
    },
    { sleep: noSleep },
  );
  check('429 duas vezes e sucesso completa', result.value === 'ok' && calls === 2);
}

// --- Troca de modelo -------------------------------------------------------

{
  const tried: GeminiModelId[] = [];
  const result = await callWithGeminiResilience(
    async (model) => {
      tried.push(model);
      if (model === 'gemini-4-hydrogen') throw new Error(SDK_503);
      return 'leve-ok';
    },
    { sleep: noSleep },
  );
  check('503 persistente no Hydrogen completa no Flash-Lite', result.value === 'leve-ok');
  check('modelo usado é o Flash-Lite', result.modelUsed === 'gemini-3.5-flash-lite');
  check('marca que houve troca de modelo', result.fellBack === true);
  check(
    'Hydrogen tentado 3 vezes antes da troca',
    tried.filter((m) => m === 'gemini-4-hydrogen').length === 3,
    tried.join(','),
  );
}

{
  // O Carbon pago nunca é usado como fallback: pedido como escolhido,
  // falha, e a rota de emergência é o Flash-Lite.
  const tried: GeminiModelId[] = [];
  const result = await callWithGeminiResilience(
    async (model) => {
      tried.push(model);
      if (model !== 'gemini-3.5-flash-lite') throw new Error(SDK_503);
      return 'leve-ok';
    },
    { model: 'gemini-4-carbon', sleep: noSleep },
  );
  check(
    'Carbon falhando cai no Flash-Lite, nunca no Carbon de novo',
    result.modelUsed === 'gemini-3.5-flash-lite' &&
      tried.filter((m) => m === 'gemini-4-carbon').length === 3,
    tried.join(','),
  );
}

{
  // Pedido direto no Flash-Lite: não há outro modelo para trocar.
  let calls = 0;
  try {
    await callWithGeminiResilience(
      async () => {
        calls++;
        throw new Error(SDK_503);
      },
      { model: 'gemini-3.5-flash-lite', sleep: noSleep },
    );
    check('Flash-Lite com 503 em tudo lança erro', false);
  } catch (error) {
    check(
      'Flash-Lite com 503 em tudo lança erro de sobrecarga',
      error instanceof GeminiOverloadError,
    );
    check('só 3 tentativas no Flash-Lite', calls === 3, `calls=${calls}`);
  }
}

// --- Falha total: erro final em português ----------------------------------

{
  let calls = 0;
  try {
    await callWithGeminiResilience(
      async () => {
        calls++;
        throw new Error(SDK_503);
      },
      { sleep: noSleep },
    );
    check('503 em todos os modelos lança erro', false);
  } catch (error) {
    check(
      '503 em todos os modelos lança GeminiOverloadError',
      error instanceof GeminiOverloadError,
    );
    check(
      'erro final é a mensagem em português, sem texto cru',
      error instanceof Error &&
        error.message === GEMINI_OVERLOAD_MESSAGE &&
        !/high demand|currently experiencing|Please try again|503/i.test(error.message),
    );
    check(
      'tentou 3 vezes por modelo (Hydrogen + Flash-Lite)',
      calls === 6,
      `calls=${calls}`,
    );
  }
}

{
  // Erro de autenticação falha na hora, sem retentativa.
  let calls = 0;
  try {
    await callWithGeminiResilience(
      async () => {
        calls++;
        throw new Error('401 API key not valid. Please pass a valid API key.');
      },
      { sleep: noSleep },
    );
    check('erro de auth lança', false);
  } catch (error) {
    check('erro de auth lança na hora, sem tentar de novo', calls === 1, `calls=${calls}`);
    check(
      'erro de auth não vira erro de sobrecarga',
      !(error instanceof GeminiOverloadError),
    );
  }
}

{
  // Erro não transitório falha na hora, sem retentativa.
  let calls = 0;
  try {
    await callWithGeminiResilience(
      async () => {
        calls++;
        throw new Error('A resposta da IA veio vazia.');
      },
      { sleep: noSleep },
    );
    check('erro genérico lança', false);
  } catch (error) {
    check('erro genérico lança na hora', calls === 1, `calls=${calls}`);
    check(
      'erro genérico é o original',
      error instanceof Error && error.message === 'A resposta da IA veio vazia.',
    );
  }
}

// --- Avisos honestos -------------------------------------------------------

check(
  'aviso de troca de modelo menciona o Flash-Lite sem mudar a escolha',
  GEMINI_MODEL_FALLBACK_NOTICE.includes('Flash-Lite') &&
    GEMINI_MODEL_FALLBACK_NOTICE.includes('sem mudar a sua escolha'),
);
check(
  'aviso de retentativa é em português',
  GEMINI_RETRIED_NOTICE.includes('sobrecarregado') &&
    !/high demand|try again/i.test(GEMINI_RETRIED_NOTICE),
);
check(
  'aviso de modo local é em português e cita o modo local',
  GEMINI_LOCAL_FALLBACK_NOTICE.includes('modo local') &&
    GEMINI_LOCAL_FALLBACK_NOTICE.includes('sobrecarregado'),
);
check(
  'notice: troca de modelo ganha aviso de modelo',
  noticeForGeminiAttempt({ fellBack: true, retries: 2 }) === GEMINI_MODEL_FALLBACK_NOTICE,
);
check(
  'notice: retentativa ganha aviso de retentativa',
  noticeForGeminiAttempt({ fellBack: false, retries: 1 }) === GEMINI_RETRIED_NOTICE,
);
check(
  'notice: sem dificuldade não há aviso',
  noticeForGeminiAttempt({ fellBack: false, retries: 0 }) === undefined,
);

console.log(`\n${passed} ok, ${failed} falhou`);
if (failed > 0) {
  console.log(`Falhas: ${failures.join(', ')}`);
  process.exit(1);
}
