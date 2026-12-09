/**
 * Prévia ao vivo do editor manual + status do salvamento.
 *
 * Causa do bug: a prévia (o papel do currículo) já era ao vivo no fluxo
 * de dados — editar chama onUpdateResume -> setResume -> ResumePreview
 * re-renderiza com o conteúdo novo — mas ela ficava escondida atrás da
 * aba "Nota & Dicas ATS" (aba padrão), e a análise mostrada ali é um
 * retrato calculado uma vez, que nunca se atualiza ao editar. O usuário
 * editava e nada do que estava na tela mudava.
 *
 * Correção testada aqui:
 * - abrir o editor manual mostra a prévia ao lado (troca para a aba
 *   "Prévia do PDF");
 * - status do salvamento visível perto do editor (Salvando… / Salvo
 *   automaticamente às HH:MM / erro honesto);
 * - análise desatualizada avisa e oferece recalcular;
 * - sem botão "Aplicar": a atualização ao vivo é viável, então não há
 *   botão — a prévia muda a cada tecla.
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

// --- sem botão "Aplicar": a atualização ao vivo é viável ---
check(
  'não há botão "Aplicar" no editor (a prévia é ao vivo)',
  !/>Aplicar</.test(resumePage),
);

// --- o bloqueio do currículo de exemplo continua intacto ---
check(
  'salvamento continua sem persistir o currículo de exemplo',
  app.includes('isSampleResume(state.resume) ? EMPTY_RESUME : state.resume'),
);
check(
  'carregamento inicial continua tratando exemplo como vazio',
  useAppState.includes('isSampleResume(parsedResume)'),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
