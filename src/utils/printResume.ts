/**
 * DESATIVADO — o download do currículo não usa mais a impressão.
 *
 * Antes, "Baixar PDF" imprimia o próprio papel da prévia e abria a
 * janela de impressão do navegador ("Salvar como PDF"). O usuário
 * pediu download direto: agora o PDF é baixado por
 * src/utils/downloadResumePdf.ts, que rasteriza o mesmo papel A4 da
 * prévia (html2canvas + jsPDF) e salva direto em Downloads.
 *
 * Este arquivo fica aqui só porque o push por snapshot não apaga
 * arquivos do repositório. Nada mais importa ele — não reative.
 */
export {};
