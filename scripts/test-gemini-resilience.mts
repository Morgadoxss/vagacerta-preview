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
  GEMINI_BOTH_KEYS_INVALID_NOTICE,
  GEMINI_ENV_KEY_INVALID_MESSAGE,
  GEMINI_ENV_KEY_LOCAL_NOTICE,
  GEMINI_LOCAL_FALLBACK_NOTICE,
  GEMINI_MODEL_FALLBACK_NOTICE,
  GEMINI_OVERLOAD_MESSAGE,
  GEMINI_PERSONAL_KEY_FALLBACK_NOTICE,
  GEMINI_PERSONAL_KEY_INVALID_MESSAGE,
  GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE,
  GEMINI_PERSONAL_KEY_LOCAL_NOTICE,
  GEMINI_RETRIED_NOTICE,
  GeminiAuthError,
  GeminiOverloadError,
  attemptWithKeyFallback,
  callWithGeminiResilience,
  describeGeminiError,
  isGeminiAuthError,
  isGeminiOverloadError,
  isGeminiQuotaError,
  isGeminiRetryableError,
  noticeForGeminiAttempt,
  removePersonalKeyLabel,
  removePersonalKeyMessage,
} from '../shared/geminiResilience.ts';
import { runGeminiOpWithKeyFallback } from '../server/geminiKeyFallback.ts';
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

// --- Mensagem de erro por chave (pessoal x automática x nenhuma) --------

check(
  '401 pessoal com automática existente manda remover a chave e usar a automática',
  describeGeminiError(new Error('401 API key not valid'), {
    keySource: 'personal',
  }).message === GEMINI_PERSONAL_KEY_INVALID_MESSAGE &&
    GEMINI_PERSONAL_KEY_INVALID_MESSAGE.includes('lixeira') &&
    GEMINI_PERSONAL_KEY_INVALID_MESSAGE.includes('automática'),
);
check(
  '401 pessoal sem automática manda remover e cair no Modo Local',
  describeGeminiError(new Error('401 API key not valid'), {
    keySource: 'personal',
    serverKeyAvailable: false,
  }).message === GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE &&
    GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE.includes('Modo Local'),
);
check(
  '401 da automática diz que o problema é no servidor (Render)',
  describeGeminiError(new Error('401 API key not valid'), {
    keySource: 'server',
  }).message === GEMINI_ENV_KEY_INVALID_MESSAGE &&
    GEMINI_ENV_KEY_INVALID_MESSAGE.includes('servidor') &&
    GEMINI_ENV_KEY_INVALID_MESSAGE.includes('Render'),
);
check(
  '401 sem origem mantém a mensagem genérica antiga',
  describeGeminiError(new Error('API key invalid')).message.includes(
    'Verifique em "Configurar IA"',
  ),
);
check(
  'nenhuma mensagem de auth traz texto cru em inglês',
  [
    GEMINI_PERSONAL_KEY_INVALID_MESSAGE,
    GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE,
    GEMINI_ENV_KEY_INVALID_MESSAGE,
  ].every((m) => !/API key not valid|not valid|expired|unauthenticated/i.test(m)),
);
check(
  'GeminiAuthError devolve a própria mensagem com a origem',
  describeGeminiError(
    new GeminiAuthError('server', GEMINI_ENV_KEY_INVALID_MESSAGE),
  ).message === GEMINI_ENV_KEY_INVALID_MESSAGE,
);

// --- Remover a chave: mensagem e rótulo por chave automática ------------

check(
  'remover chave com automática existente fala da automática',
  removePersonalKeyMessage(true).includes('automática') &&
    !removePersonalKeyMessage(true).includes('Modo Local'),
);
check(
  'remover chave sem automática fala do Modo Local',
  removePersonalKeyMessage(false).includes('Modo Local'),
);
check(
  'rótulo de remover com automática fala da automática',
  removePersonalKeyLabel(true).includes('automática'),
);
check(
  'rótulo de remover sem automática fala do Modo Local',
  removePersonalKeyLabel(false).includes('Modo Local'),
);

// --- Troca de chave (pessoal recusada → automática) -----------------------

const AUTH_401 = '401 API key not valid. Please pass a valid API key.';

{
  const tried: string[] = [];
  const result = await attemptWithKeyFallback({
    primaryKey: 'key-pessoal',
    primarySource: 'personal',
    fallbackKey: 'key-servidor',
    run: async (key) => {
      tried.push(key);
      if (key === 'key-pessoal') throw new Error(AUTH_401);
      return 'ok-servidor';
    },
  });
  check('401 pessoal cai para a automática e completa', result.value === 'ok-servidor');
  check('marca que usou a reserva', result.usedFallback === true);
  check('origem final é a automática', result.keySource === 'server');
  check(
    'tentou a pessoal antes da automática',
    tried.join(',') === 'key-pessoal,key-servidor',
    tried.join(','),
  );
}

{
  // As duas chaves recusadas: lança GeminiAuthError da automática.
  try {
    await attemptWithKeyFallback({
      primaryKey: 'key-pessoal',
      primarySource: 'personal',
      fallbackKey: 'key-servidor',
      run: async () => {
        throw new Error(AUTH_401);
      },
    });
    check('duas chaves recusadas lançam erro', false);
  } catch (error) {
    check(
      'duas chaves recusadas lançam GeminiAuthError da automática',
      error instanceof GeminiAuthError &&
        error.keySource === 'server' &&
        error.message === GEMINI_ENV_KEY_INVALID_MESSAGE,
    );
  }
}

{
  // Pessoal recusada sem automática: lança GeminiAuthError da pessoal.
  try {
    await attemptWithKeyFallback({
      primaryKey: 'key-pessoal',
      primarySource: 'personal',
      run: async () => {
        throw new Error(AUTH_401);
      },
    });
    check('pessoal recusada sem reserva lança erro', false);
  } catch (error) {
    check(
      'pessoal recusada sem reserva lança GeminiAuthError da pessoal',
      error instanceof GeminiAuthError &&
        error.keySource === 'personal' &&
        error.message === GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE,
    );
  }
}

{
  // Automática recusada (sem chave pessoal): lança da automática.
  try {
    await attemptWithKeyFallback({
      primaryKey: 'key-servidor',
      primarySource: 'server',
      run: async () => {
        throw new Error(AUTH_401);
      },
    });
    check('automática recusada lança erro', false);
  } catch (error) {
    check(
      'automática recusada lança GeminiAuthError do servidor',
      error instanceof GeminiAuthError &&
        error.keySource === 'server' &&
        error.message === GEMINI_ENV_KEY_INVALID_MESSAGE,
    );
  }
}

{
  // Erro que não é de auth não tenta a reserva.
  let calls = 0;
  try {
    await attemptWithKeyFallback({
      primaryKey: 'key-pessoal',
      primarySource: 'personal',
      fallbackKey: 'key-servidor',
      run: async () => {
        calls++;
        throw new Error('A resposta da IA veio vazia.');
      },
    });
    check('erro genérico lança', false);
  } catch (error) {
    check('erro genérico não tenta a reserva', calls === 1, `calls=${calls}`);
    check(
      'erro genérico é o original',
      error instanceof Error && error.message === 'A resposta da IA veio vazia.',
    );
  }
}

{
  // Sucesso de primeira: sem troca de chave.
  const result = await attemptWithKeyFallback({
    primaryKey: 'key-pessoal',
    primarySource: 'personal',
    fallbackKey: 'key-servidor',
    run: async () => 'ok-pessoal',
  });
  check(
    'sucesso na pessoal não usa a reserva',
    result.value === 'ok-pessoal' && result.usedFallback === false,
  );
}

// --- Operação completa com fallback de chave + modo local -----------------

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: '',
    envKey: '',
    run: async () => {
      throw new Error('não deveria chamar o Gemini sem chave');
    },
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'sem chave nenhuma vai direto ao modo local',
    out.result.text === 'local' && out.personalKeyInvalid === false,
  );
}

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: 'key-pessoal',
    envKey: 'key-servidor',
    run: async (key) => {
      if (key === 'key-pessoal') throw new Error(AUTH_401);
      return { text: 'via-automatica', notice: undefined as string | undefined };
    },
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'pessoal recusada completa com a automática',
    out.result.text === 'via-automatica',
  );
  check(
    'aviso diz que a pessoal foi recusada e a automática assumiu',
    out.result.notice === GEMINI_PERSONAL_KEY_FALLBACK_NOTICE,
    out.result.notice ?? '',
  );
  check('marca a chave pessoal como inválida', out.personalKeyInvalid === true);
}

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: 'key-pessoal',
    envKey: 'key-servidor',
    run: async () => {
      throw new Error(AUTH_401);
    },
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'duas chaves recusadas caem no modo local',
    out.result.text === 'local',
  );
  check(
    'aviso das duas chaves recusadas',
    out.result.notice === GEMINI_BOTH_KEYS_INVALID_NOTICE,
    out.result.notice ?? '',
  );
  check('marca a chave pessoal como inválida', out.personalKeyInvalid === true);
}

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: 'key-pessoal',
    envKey: '',
    run: async () => {
      throw new Error(AUTH_401);
    },
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'pessoal recusada sem automática cai no modo local',
    out.result.text === 'local',
  );
  check(
    'aviso da pessoal recusada sem automática',
    out.result.notice === GEMINI_PERSONAL_KEY_LOCAL_NOTICE,
    out.result.notice ?? '',
  );
  check('marca a chave pessoal como inválida', out.personalKeyInvalid === true);
}

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: '',
    envKey: 'key-servidor',
    run: async () => {
      throw new Error(AUTH_401);
    },
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'automática recusada cai no modo local',
    out.result.text === 'local',
  );
  check(
    'aviso da automática recusada',
    out.result.notice === GEMINI_ENV_KEY_LOCAL_NOTICE,
    out.result.notice ?? '',
  );
  check(
    'não marca chave pessoal como inválida (não havia)',
    out.personalKeyInvalid === false,
  );
}

{
  const out = await runGeminiOpWithKeyFallback({
    headerKey: 'key-pessoal',
    envKey: 'key-servidor',
    run: async () => ({ text: 'ok', notice: undefined as string | undefined }),
    local: () => ({ text: 'local', notice: undefined as string | undefined }),
  });
  check(
    'sucesso com a pessoal não muda nada',
    out.result.text === 'ok' &&
      out.result.notice === undefined &&
      out.personalKeyInvalid === false,
  );
}

{
  // Erro que não é de auth passa direto (a rota trata sobrecarga/cota).
  try {
    await runGeminiOpWithKeyFallback({
      headerKey: 'key-pessoal',
      envKey: 'key-servidor',
      run: async () => {
        throw new Error(SDK_503);
      },
      local: () => ({ text: 'local', notice: undefined as string | undefined }),
    });
    check('sobrecarga passa direto', false);
  } catch (error) {
    check(
      'sobrecarga não vira fallback de chave nem modo local',
      error instanceof Error && error.message === SDK_503,
    );
  }
}

console.log(`\n${passed} ok, ${failed} falhou`);
if (failed > 0) {
  console.log(`Falhas: ${failures.join(', ')}`);
  process.exit(1);
}
