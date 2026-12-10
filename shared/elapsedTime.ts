/**
 * Tempo decorrido das operações de IA — o usuário precisa ver que o
 * site está trabalhando, não travado.
 *
 * Cada etapa de IA (ler o currículo importado, adaptar, melhorar uma
 * seção, escrever a carta, montar o treino) pode levar cerca de 2
 * minutos quando o Google está lento. Antes, a tela mostrava só o
 * rótulo da etapa ("Lendo...", "Adaptando o conteúdo para a vaga…")
 * sem nenhuma indicação de tempo — e o usuário podia achar que
 * travou e fechar a página. Por isso o tempo decorrido aparece junto
 * ao rótulo, com um aviso honesto de que pode demorar até 2 minutos.
 * O tempo prometido nunca é exato: o cronômetro mostra o decorrido,
 * não uma previsão.
 */

/** Aviso curto mostrado junto às operações de IA enquanto elas rodam. */
export const AI_SLOW_HINT =
  'A IA pode levar até 2 minutos quando o Google está lento — não feche a página.';

/**
 * Formata segundos decorridos para exibição ("45 s", "1 min 05 s",
 * "2 min 10 s"). Valores negativos viram 0.
 */
export function formatElapsedSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  const rest = s % 60;
  return `${minutes} min ${String(rest).padStart(2, '0')} s`;
}
