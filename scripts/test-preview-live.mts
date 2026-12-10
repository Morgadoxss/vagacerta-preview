/**
 * Prévia ao vivo do editor manual + status do salvamento + botão "Aplicar".
 *
 * Causa do bug original: a prévia (o papel do currículo) já era ao vivo
 * no fluxo de dados — editar chama onUpdateResume -> setResume ->
 * ResumePreview re-renderiza com o conteúdo novo — mas ela ficava
 * escondida atrás da aba "Nota & Dicas ATS" (aba padrão), e a análise
 * mostrada ali é um retrato calculado uma vez, que nunca se atualiza ao
 * editar. O usuário editava e nada do que estava na tela mudava.
 *
 * Correção testada aqui:
 * - abrir o editor manual mostra a prévia ao lado (troca para a aba
 *   "Prévia do PDF");
 * - status do salvamento visível perto do editor (Salvando… / Salvo
 *   automaticamente às HH:MM / erro honesto);
 * - análise desatualizada avisa e oferece recalcular;
 * - botão "Aplicar" (pedido explícito do usuário, que achou o automático
 *   demorado): descarrega o salvamento local na hora, remonta o papel
 *   com os valores atuais, salva no servidor sem esperar o debounce de
 *   1,5 s, mostra "Aplicado às HH:MM" e traz o papel para a vista.
 *   O salvamento automático continua como rede de segurança.
 *
 * Por que o automático parecia demorar: cada tecla grava o estado
 * inteiro no localStorage de forma síncrona e marca "Salvando…", e a
 * confirmação só vem 1,5 s de debounce + ida e volta à rede depois
 * (bem mais se a instância gratuita do Render estiver dormindo); no
 * celular o papel ainda fica abaixo do editor, fora da vista.
 *
 * Sobreposição da barra "Baixar PDF": a barra é `fixed bottom-4` e
 * flutua sobre a viewport — o conteúdo não reserva espaço para ela
 * sozinho. O respiro era `pb-36` só no celular e `lg:pb-0` no PC, então
 * no desktop a barra cobria o botão "Aplicar alterações no currículo"
 * (texto cortado) e o rodapé do papel. A correção é `pb-36` em todos
 * os tamanhos: na raiz da prévia (papel) e na raiz da página Currículo
 * (botão "Aplicar" do final do editor). 144 px cobre a barra
 * (~80–95 px com o subtítulo em duas linhas no celular estreito).
 *
 * Parte dos testes é estrutural (o React não roda aqui): lê os fontes e
 * confirma que o fluxo ao vivo existe e que a correção está ligada.
 *
 * Uso: npx tsx scripts/test-preview-live.mts
 */
import { readFileSync } from 'node:fs';
import {
  formatSaveTime,
  isAnalysisStale,
  saveStatusText,
} from '../shared/saveStatus.ts';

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

const ROOT = new URL('..', import.meta.url).pathname;
const read = (p: string) => readFileSync(`${ROOT}${p}`, 'utf8');
const resumePage = read('src/pages/ResumePage.tsx');
const resumePreview = read('src/components/resume/ResumePreview.tsx');
const app = read('src/App.tsx');
const useAppState = read('src/hooks/useAppState.ts');

// --- helpers puros do status de salvamento ---
// Hora construída no fuso local da máquina que roda o teste (o VM pode
// estar em UTC e o usuário em -03): assim "20:15" vale em qualquer fuso.
const AT_2015 = new Date(2026, 11, 9, 20, 15, 0).toISOString();
check(
  'formatSaveTime formata HH:MM',
  formatSaveTime(AT_2015) === '20:15',
  String(formatSaveTime(AT_2015)),
);
check('formatSaveTime rejeita inválido', formatSaveTime('não-é-data') === null);
check('formatSaveTime aceita vazio', formatSaveTime(null) === null);
check(
  'salvando mostra "Salvando…"',
  saveStatusText(true, { state: 'saving', at: null }, AT_2015) === 'Salvando…',
);
check(
  'salvo mostra a hora',
  saveStatusText(true, { state: 'saved', at: AT_2015 }, AT_2015) ===
    'Salvo automaticamente às 20:15',
);
check(
  'erro avisa e diz que o dado está seguro no navegador',
  saveStatusText(true, { state: 'error', at: null }, AT_2015).includes('salvos neste navegador'),
);
check(
  'sem login mostra "Salvo neste navegador às HH:MM"',
  saveStatusText(false, { state: 'idle', at: null }, AT_2015) ===
    'Salvo neste navegador às 20:15',
);
check(
  'sem login e sem hora mostra só "Salvo neste navegador"',
  saveStatusText(false, { state: 'idle', at: null }, undefined) === 'Salvo neste navegador',
);

// --- análise desatualizada ---
check(
  'currículo editado depois da análise = desatualizada',
  isAnalysisStale('2026-12-09T20:16:00.000Z', '2026-12-09T20:15:00.000Z') === true,
);
check(
  'currículo igual ao da análise = atual',
  isAnalysisStale('2026-12-09T20:15:00.000Z', '2026-12-09T20:15:00.000Z') === false,
);
check(
  'análise de sessão anterior (sem marca) não é acusada',
  isAnalysisStale('2026-12-09T20:16:00.000Z', null) === false,
);

// --- fluxo ao vivo existe no código (sem cópia local do editor) ---
check(
  'editor atualiza o estado a cada tecla (onChange -> onUpdateResume)',
  resumePage.includes('onChange={(e) =>\n                onUpdateResume((prev) => ({'),
);
check(
  'prévia recebe o conteúdo ao vivo da página (content={content})',
  resumePage.includes('<ResumePreview') && resumePage.includes('content={content}'),
);
check(
  'prévia não é memoizada (sem React.memo / useMemo que congele o conteúdo)',
  !resumePreview.includes('React.memo') && !resumePreview.includes('useMemo'),
);
check(
  'setResume atualiza o estado imediatamente (sem debounce no set)',
  useAppState.includes('const setResume = useCallback') &&
    useAppState.includes('setState((prev) => ({'),
);
check(
  'salvamento debounced só envia ao servidor, não sobrescreve o estado local',
  app.includes('void saveServerUserData(auth.token as string, {') &&
    !/saveServerUserData[\s\S]{0,400}setState\(/.test(app),
);

// --- correção: abrir o editor mostra a prévia ---
check(
  '"Montar manualmente" abre o editor e mostra a prévia',
  resumePage.includes("setShowManualEdit(true);\n              // Mostra o papel do currículo ao lado do editor") ||
    (resumePage.includes("setShowManualEdit(true);") &&
      resumePage.includes("setRightTab('preview')")),
);
check(
  'toggle do editor manual mostra a prévia ao abrir',
  resumePage.includes("if (!showManualEdit) setRightTab('preview');"),
);
check(
  'status do salvamento é renderizado no editor manual',
  resumePage.includes('saveStatusText(loggedIn, saveStatus, resume.updatedAt)'),
);
check(
  'status "Salvando…" tem ícone de carregamento',
  resumePage.includes("saveStatus.state === 'saving'"),
);
check(
  'status de erro do salvamento é mostrado',
  resumePage.includes("saveStatus.state === 'error'"),
);
check(
  'App passa o status do salvamento para a página do currículo',
  app.includes('saveStatus={serverSave}') && app.includes("loggedIn={auth.status === 'logged-in'}"),
);
check(
  'App marca "Salvando…" ao editar e "Salvo" ao confirmar',
  app.includes("setServerSave((prev) => ({ state: 'saving', at: prev.at }))") &&
    app.includes("setServerSave({ state: 'saved', at: new Date().toISOString() })"),
);
check(
  'App marca erro quando o salvamento no servidor falha',
  app.includes("setServerSave((prev) => ({ state: 'error', at: prev.at }))"),
);

// --- correção: análise desatualizada avisa ---
check(
  'página calcula se a análise está desatualizada',
  resumePage.includes('const analysisStale = isAnalysisStale(resume.updatedAt, analyzedAt);'),
);
check(
  'aviso de análise desatualizada oferece recalcular',
  resumePage.includes('Calcular nota de novo'),
);
check(
  'cálculo da análise marca de qual versão do currículo ela é',
  resumePage.includes('analyzingResumeAtRef.current = resume.updatedAt;'),
);

// --- botão "Aplicar": atualiza na hora, sem esperar o automático ---
check(
  'botão "Aplicar" existe no topo do editor (junto ao status)',
  resumePage.includes('id="btn-aplicar-curriculo"') &&
    />\s*Aplicar\s*</.test(resumePage),
);
check(
  'botão "Aplicar" também existe ao final do editor',
  resumePage.includes('id="btn-aplicar-curriculo-fim"') &&
    resumePage.includes('Aplicar alterações no currículo'),
);
check(
  'Aplicar remonta o papel com os valores atuais (nonce na prévia)',
  resumePage.includes('applyNonce={previewNonce}') &&
    resumePreview.includes('applyNonce') &&
    resumePreview.includes('<div key={applyNonce} className="contents">'),
);
check(
  'Aplicar mostra a prévia e traz o papel para a vista',
  resumePage.includes("setRightTab('preview');") &&
    resumePage.includes("getElementById('resume-preview-paper')") &&
    resumePage.includes('scrollIntoView'),
);
check(
  'Aplicar mostra confirmação "Aplicado às HH:MM" no lugar do status',
  resumePage.includes('Aplicado às ${formatSaveTime(appliedAt)}'),
);
check(
  'confirmação some na próxima edição (volta o status automático)',
  resumePage.includes('if (appliedAt && resume.updatedAt > appliedAt) setAppliedAt(null);'),
);
check(
  'Aplicar descarrega o salvamento local na hora (flushLocalSave)',
  useAppState.includes('const flushLocalSave = useCallback') &&
    useAppState.includes('localStorage.setItem(stateKey(storageKey), JSON.stringify(stateRef.current))'),
);
check(
  'Aplicar dispara o salvamento imediato no servidor (saveNow)',
  app.includes('const saveNow = useCallback') &&
    app.includes('onApply={saveNow}') &&
    resumePage.includes('onApply: () => void;') &&
    resumePage.includes('onApply();'),
);
check(
  'saveNow cancela o debounce pendente antes de salvar',
  app.includes('if (saveTimerRef.current) {') &&
    app.includes('clearTimeout(saveTimerRef.current);'),
);
check(
  'saveNow usa o mesmo guarda do exemplo (nunca persiste o exemplo)',
  app.includes('isSampleResume(snap.resume) ? EMPTY_RESUME : snap.resume'),
);
check(
  'salvamento automático continua (debounce de 1,5 s intacto)',
  app.includes('}, 1500);') && app.includes('saveTimerRef.current = setTimeout'),
);
check(
  'Aplicar vale também para formato e tamanho (vão pelo mesmo estado)',
  resumePage.includes("onChange={(format) => setTextFormat('objective', format)}") &&
    resumePage.includes("onChange={(length) => setTextLength('objective', length)}") &&
    resumePage.includes('setPreviewNonce((n) => n + 1);'),
);

// --- barra fixa "Baixar PDF" não cobre o botão "Aplicar" nem o papel ---
check(
  'prévia reserva espaço inferior em todos os tamanhos (papel não fica sob a barra)',
  resumePreview.includes('<div className="space-y-4 pb-36">') &&
    !resumePreview.includes('pb-36 lg:pb-0'),
);
check(
  'página Currículo reserva espaço inferior em todos os tamanhos ("Aplicar" do fim não fica sob a barra)',
  resumePage.includes('<div className="space-y-6 pb-36">') &&
    !resumePage.includes('pb-12 lg:pb-0'),
);
check(
  'barra de download continua fixa e visível (único Baixar PDF, sem voltar vários botões)',
  resumePreview.includes('fixed inset-x-3 bottom-4 z-40') &&
    resumePreview.includes('id="btn-baixar-pdf"') &&
    (resumePreview.match(/id="btn-baixar-pdf"/g) || []).length === 1 &&
    (resumePreview.match(/Baixar PDF/g) || []).length === 1,
);
check(
  'o respiro cobre a barra até no celular estreito (144 px > ~95 px da barra com subtítulo em 2 linhas)',
  resumePreview.includes('pb-36') &&
    resumePage.includes('pb-36') &&
    !/lg:pb-0|sm:pb-0/.test(resumePreview.match(/<div className="space-y-4[^"]*"/)?.[0] || '') &&
    !/lg:pb-0|sm:pb-0/.test(resumePage.match(/<div className="space-y-6[^"]*"/)?.[0] || ''),
);

// --- o bloqueio do currículo de exemplo continua intacto ---
check(
  'salvamento continua sem persistir o currículo de exemplo',
  app.includes('isSampleResume(state.resume) ? EMPTY_RESUME : state.resume'),
);
check(
  'carregamento inicial continua tratando exemplo como vazio — e migra o exemplo legado em vez de descartar o conteúdo de demonstração',
  useAppState.includes('isSampleResume(effectiveResume)') &&
    useAppState.includes('isLegacySampleResume(parsedResume)') &&
    useAppState.includes('migrateLegacySampleResume(parsedResume)'),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
