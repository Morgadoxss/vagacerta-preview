/**
 * Coordenação entre a busca manual (com filtro/cargo) e a atualização
 * automática da lista de vagas (a cada 60 s e ao voltar para a aba).
 *
 * Bug corrigido em 2026-12-15 ("coloco um filtro, busco vaga, fica
 * carregando infinitamente"): as duas disputavam o mesmo contador de
 * sequência. Se a atualização automática disparava durante a busca
 * manual, a resposta da busca manual era descartada como "antiga" e o
 * `finally` dela não desligava o estado de carregando — a tela ficava
 * girando para sempre, mesmo com o resultado já tendo chegado.
 *
 * Regras daqui:
 * - Só a resposta da busca mais recente vale (`isCurrent`).
 * - A atualização automática NUNCA começa durante uma busca manual
 *   (`beginRefresh` devolve `null`): ela espera o próximo ciclo.
 * - Quem desliga o "carregando" é a busca manual mais recente, ao
 *   terminar de qualquer jeito — sucesso, erro ou descarte
 *   (`finishManual` devolve `true` só para ela).
 */
export class SearchSequenceGate {
  private seq = 0;
  private latestManualSeq = 0;
  private manualInFlight = false;

  /** Começa uma busca manual; devolve o número dela na sequência. */
  beginManual(): number {
    this.seq += 1;
    this.latestManualSeq = this.seq;
    this.manualInFlight = true;
    return this.seq;
  }

  /**
   * Começa uma atualização automática; devolve o número dela, ou
   * `null` se uma busca manual está em andamento (não rouba a vez).
   */
  beginRefresh(): number | null {
    if (this.manualInFlight) return null;
    this.seq += 1;
    return this.seq;
  }

  /** A resposta desta busca ainda é a mais recente? */
  isCurrent(seq: number): boolean {
    return seq === this.seq;
  }

  /**
   * A busca manual `seq` terminou (sucesso, erro ou descarte).
   * Devolve `true` quando ela é a manual mais recente — ou seja,
   * quando o estado de carregando deve desligar agora. Se uma busca
   * manual mais nova já começou, devolve `false` e quem desliga é ela.
   */
  finishManual(seq: number): boolean {
    if (seq !== this.latestManualSeq) return false;
    this.manualInFlight = false;
    return true;
  }

  /** Há uma busca manual em andamento? */
  isManualInFlight(): boolean {
    return this.manualInFlight;
  }
}
