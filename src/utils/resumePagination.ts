/**
 * Paginação do currículo em páginas A4 — respeita a estrutura.
 *
 * O papel da prévia é uma folha contínua (210 mm de largura, altura
 * livre) e o PDF é a imagem dela fatiada a cada 297 mm. Sem nenhuma
 * noção de estrutura, o corte caía no meio de uma entrada: no print
 * do Guilherme, "Análise e Desenvolvimento de Sistemas (Em andamento)"
 * ficou na página 1 e "Universidade de Mogi das Cruzes" — parte da
 * MESMA formação — caiu para a página 2.
 *
 * A regra aqui: nenhuma entrada (experiência, formação, certificação,
 * bloco de habilidades/idiomas) pode ser partida ao meio entre
 * páginas, e o título de uma seção nunca fica órfão no fim de uma
 * página sem o seu conteúdo. Quando um bloco não cabe no resto da
 * página, ele inteiro desce para a próxima.
 *
 * Como funciona (duas camadas, mesmo limite nos dois lugares):
 * 1. Na prévia, `paginateResumePaper` empurra os blocos com
 *    `margin-top` até o limite da página seguinte — a prévia passa a
 *    mostrar as páginas como elas sairão, e o PDF herda o mesmo
 *    layout porque rasteriza o próprio papel.
 * 2. No download, `measureResumeBlockRanges` mede os mesmos blocos
 *    no clone do papel e o fatiador (`computePageSlices`, com
 *    keep-out) nunca corta dentro deles — rede de segurança para
 *    blocos maiores que uma página ou qualquer resíduo da camada 1.
 *
 * Blocos atômicos são marcados no JSX com `data-resume-block`
 * (cada entrada de experiência/formação/certificação e cada bloco de
 * habilidades/idiomas/objetivo/resumo). Os títulos de seção não
 * precisam de marcador: todo `<h3>` do papel é título de seção, e o
 * título é juntado ao primeiro bloco depois dele.
 */
import {
  A4_HEIGHT_MM,
  PX_PER_MM,
  RENDER_SCALE,
} from './resumePdfPages';

/** Altura de uma página A4 em px CSS (96 dpi) — a mesma que o fatiador do PDF usa. */
export const PAGE_HEIGHT_CSS_PX = A4_HEIGHT_MM * PX_PER_MM;

/**
 * Quanto de um bloco pode passar do limite da página sem valer como
 * "partido": 2 px CSS (~0,7 mm) — um filete invisível (borda ou
 * respiro do bloco). Sem essa tolerância, um bloco que termina meio
 * pixel depois do limite seria empurrado inteiro para a próxima
 * página, deixando quase uma página em branco.
 */
export const BLOCK_SPLIT_TOLERANCE_CSS_PX = 2;

/** Faixa vertical de um bloco atômico, em px (CSS no papel, canvas no PDF). */
export interface ResumeBlockRange {
  start: number;
  end: number;
}

interface MeasuredItem {
  /** Elemento que recebe o margin-top quando o bloco precisa descer. */
  pushEl: HTMLElement;
  /** Elemento cuja base fecha o bloco (o próprio bloco, ou o primeiro
   * bloco depois do título, no item de título). */
  bottomEl: HTMLElement;
  /** Topo do bloco na medição inicial (só para ordenar). */
  top: number;
  /** Base do bloco na medição inicial (só para ordenar). */
  bottom: number;
}

function paperRectAndScale(paper: HTMLElement): {
  rect: DOMRect;
  scale: number;
} {
  const rect = paper.getBoundingClientRect();
  const w = paper.offsetWidth;
  const scale = w > 0 && rect.width > 0 ? rect.width / w : 1;
  return { rect, scale };
}

function topBottom(
  el: HTMLElement,
  paperRect: DOMRect,
  scale: number,
): { top: number; bottom: number } {
  const r = el.getBoundingClientRect();
  return {
    top: (r.top - paperRect.top) / scale,
    bottom: (r.bottom - paperRect.top) / scale,
  };
}

/**
 * Itens atômicos do papel, na ordem do documento: cada
 * `[data-resume-block]` e cada título de seção (`<h3>`) juntado ao
 * primeiro bloco depois dele. Um título dentro de um bloco (ex.: a
 * caixa de habilidades, que já é atômica) não vira item próprio.
 */
function collectItems(paper: HTMLElement): MeasuredItem[] {
  const { rect: paperRect, scale } = paperRectAndScale(paper);
  const ordered = [...paper.querySelectorAll<HTMLElement>('[data-resume-block], h3')];
  const items: MeasuredItem[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const el = ordered[i];
    if (el.hasAttribute('data-resume-block')) {
      const { top, bottom } = topBottom(el, paperRect, scale);
      items.push({ pushEl: el, bottomEl: el, top, bottom });
      continue;
    }
    // h3 = título de seção. Sem bloco depois dele, não há o que juntar.
    // Bloco que CONTÉM o título não conta (a caixa já é atômica).
    if (el.closest('[data-resume-block]')) continue;
    const nextBlock = ordered
      .slice(i + 1)
      .find((b) => b.hasAttribute('data-resume-block') && !b.contains(el));
    if (!nextBlock) continue;
    // O elemento que desce é a linha do título (pai do h3) quando ela
    // é só a linha do título (baixa e sem blocos dentro) — assim a
    // barrinha colorida desce junto com o título. Senão, o próprio h3.
    let pushEl: HTMLElement = el;
    const parent = el.parentElement;
    if (
      parent &&
      parent !== paper &&
      parent.offsetHeight < 48 &&
      !parent.querySelector('[data-resume-block]')
    ) {
      pushEl = parent;
    }
    const head = topBottom(pushEl, paperRect, scale);
    const first = topBottom(nextBlock, paperRect, scale);
    items.push({ pushEl, bottomEl: nextBlock, top: head.top, bottom: first.bottom });
  }
  items.sort((a, b) => a.top - b.top);
  return items;
}

/** Junta faixas que se sobrepõem (ex.: título + primeiro bloco). */
function mergeRanges(ranges: ResumeBlockRange[]): ResumeBlockRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: ResumeBlockRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * Faixas atômicas do papel, em px CSS relativos ao topo do papel —
 * para o fatiador do PDF (converter para px do canvas com
 * `rangesToCanvasPx`). Inclui as junções título + primeiro bloco.
 */
export function measureResumeBlockRanges(paper: HTMLElement): ResumeBlockRange[] {
  return mergeRanges(
    collectItems(paper).map((it) => ({ start: it.top, end: it.bottom })),
  );
}

/** Converte faixas de px CSS do papel para px do canvas (escala de renderização). */
export function rangesToCanvasPx(ranges: ResumeBlockRange[]): ResumeBlockRange[] {
  return ranges.map((r) => ({
    start: r.start * RENDER_SCALE,
    end: r.end * RENDER_SCALE,
  }));
}

/**
 * Empurra os blocos que cruzam a quebra de página (297 mm) para a
 * próxima página inteira, via `margin-top` (somado à margem que o
 * elemento já tem — ex.: `space-y` — nunca substituindo).
 *
 * Idempotente: limpa os empurrões da passada anterior e recalcula do
 * zero; chamar de novo com o mesmo conteúdo aplica os mesmos valores.
 * Devolve uma assinatura dos empurrões aplicados (para quem chama
 * saber se alguma coisa mudou).
 *
 * Não empurra blocos maiores que uma página (não caberiam inteiros
 * em página nenhuma — o fatiador corta esses no branco, em último
 * caso). Converge em no máximo um empurrão por item: um empurrão só
 * move itens depois dele no fluxo, então itens já corrigidos não
 * voltam a cruzar.
 */
export function paginateResumePaper(paper: HTMLElement): string {
  paper.querySelectorAll('[data-page-push]').forEach((node) => {
    const el = node as HTMLElement;
    el.style.marginTop = '';
    el.removeAttribute('data-page-push');
  });

  const pageH = PAGE_HEIGHT_CSS_PX;
  const tol = BLOCK_SPLIT_TOLERANCE_CSS_PX;
  const items = collectItems(paper);
  const { rect: paperRect, scale } = paperRectAndScale(paper);
  const applied: Array<[number, number]> = [];

  // O bloco cruza a quebra quando sua base (menos a tolerância)
  // passa do limite da página onde ele começa. Base exatamente no
  // limite (ou até a tolerância depois dele) cabe na página.
  const straddles = (top: number, bottom: number): boolean => {
    if (bottom - top >= pageH - 1) return false;
    return bottom - tol > (Math.floor(top / pageH) + 1) * pageH;
  };

  for (let iter = 0; iter < items.length + 2; iter++) {
    // Re-mede todos os itens: o empurrão anterior moveu os seguintes.
    let badIdx = -1;
    let badTop = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const top = topBottom(it.pushEl, paperRect, scale).top;
      const bottom = topBottom(it.bottomEl, paperRect, scale).bottom;
      if (straddles(top, bottom)) {
        badIdx = i;
        badTop = top;
        break;
      }
    }
    if (badIdx < 0) break;
    const bad = items[badIdx];
    const pageStart = Math.floor(badTop / pageH) * pageH;
    const push = pageStart + pageH - badTop;
    if (push <= 0) break;
    const computed = parseFloat(getComputedStyle(bad.pushEl).marginTop) || 0;
    bad.pushEl.style.marginTop = `${computed + push}px`;
    const prev = parseFloat(bad.pushEl.getAttribute('data-page-push') || '0') || 0;
    bad.pushEl.setAttribute('data-page-push', String(prev + push));
    applied.push([badIdx, Math.round(push * 100) / 100]);
  }

  return JSON.stringify(applied);
}

/**
 * Cálculo puro dos empurrões (para teste em Node, sem DOM): dada a
 * lista de blocos em ordem de documento (topo/base antes de qualquer
 * empurrão), devolve o `margin-top` a aplicar em cada um para nenhum
 * cruzar a quebra de página. Assume um único fluxo (empurrar um
 * bloco move todos os seguintes) — o caso da coluna única; em duas
 * colunas a passada do DOM re-mede a cada passo e converge do mesmo
 * jeito, com a mesma regra de cruzamento.
 */
export function computeBlockPushes(
  blocks: Array<{ top: number; bottom: number }>,
  pageHeightPx: number = PAGE_HEIGHT_CSS_PX,
  tolerancePx: number = BLOCK_SPLIT_TOLERANCE_CSS_PX,
): number[] {
  const tops = blocks.map((b) => b.top);
  const bottoms = blocks.map((b) => b.bottom);
  const pushes = new Array<number>(blocks.length).fill(0);
  const straddles = (top: number, bottom: number): boolean => {
    if (bottom - top >= pageHeightPx - 1) return false;
    return (
      bottom - tolerancePx > (Math.floor(top / pageHeightPx) + 1) * pageHeightPx
    );
  };
  for (let iter = 0; iter < blocks.length + 2; iter++) {
    let bad = -1;
    for (let i = 0; i < blocks.length; i++) {
      if (straddles(tops[i], bottoms[i])) {
        bad = i;
        break;
      }
    }
    if (bad < 0) break;
    const pageStart = Math.floor(tops[bad] / pageHeightPx) * pageHeightPx;
    const push = pageStart + pageHeightPx - tops[bad];
    if (push <= 0) break;
    pushes[bad] += push;
    for (let i = bad; i < blocks.length; i++) {
      tops[i] += push;
      bottoms[i] += push;
    }
  }
  return pushes;
}
