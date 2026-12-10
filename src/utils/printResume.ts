/**
 * Baixa o currículo como PDF imprimindo o próprio papel da prévia
 * (#printable-document) — o PDF é o mesmo HTML da tela, não um segundo
 * desenho feito à mão. Por isso prévia e PDF são idênticos em todos os
 * 22 modelos: mesmo layout, mesmo cabeçalho, mesmas cores, mesma ordem
 * e mesmo formato.
 *
 * Como funciona: o papel é copiado para um iframe invisível, junto com
 * o CSS do app, e a impressão desse iframe (janela "Salvar como PDF")
 * gera o arquivo. O iframe tem tamanho A4 de verdade, então a paginação
 * é natural (currículo longo vira página 2) e nada é cortado.
 *
 * O nome do arquivo vem do título do documento do iframe — o navegador
 * usa ele como sugestão ao salvar como PDF.
 */
export async function printResumePaper(
  paper: HTMLElement,
  fileTitle: string,
): Promise<void> {
  // CSS do app (Tailwind compilado + estilos inline) para o iframe
  // renderizar o papel exatamente como na tela.
  let css = '';
  const links = Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  );
  for (const link of links) {
    try {
      const res = await fetch(link.href);
      if (res.ok) css += (await res.text()) + '\n';
    } catch {
      // Sem rede para o CSS: tenta os <style> embutidos abaixo.
    }
  }
  document.querySelectorAll('style').forEach((tag) => {
    css += (tag.textContent || '') + '\n';
  });
  if (!css.trim()) {
    throw new Error(
      'Não foi possível carregar o estilo do currículo para imprimir. Tente de novo.',
    );
  }

  const safeTitle = (fileTitle || 'curriculo')
    .replace(/[^\wÀ-ÿ\- ]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  // Fora da tela, mas com viewport A4 real (nunca display:none, que
  // impede a impressão em alguns navegadores).
  iframe.style.cssText =
    'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;';
  document.body.appendChild(iframe);

  const cleanup = () => {
    if (iframe.isConnected) iframe.remove();
  };

  try {
    const idoc = iframe.contentDocument;
    const iwin = iframe.contentWindow;
    if (!idoc || !iwin) {
      throw new Error('Não foi possível abrir a impressão. Tente de novo.');
    }
    idoc.open();
    idoc.write(
      '<!doctype html><html><head><meta charset="utf-8"><title>' +
        safeTitle +
        '</title><style>' +
        css +
        '</style><style>' +
        '@page{size:A4;margin:0}' +
        'html,body{margin:0!important;padding:0!important;background:#fff!important}' +
        '#printable-document{width:210mm!important;min-height:297mm!important;margin:0!important;border-radius:0!important;box-shadow:none!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
        '</style></head><body>' +
        paper.outerHTML +
        '</body></html>',
    );
    idoc.close();

    // Espera a renderização assentar antes de abrir a impressão.
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    const onAfterPrint = () => {
      iwin.removeEventListener('afterprint', onAfterPrint);
      cleanup();
    };
    iwin.addEventListener('afterprint', onAfterPrint);
    // Segurança: se o afterprint não disparar, remove o iframe depois.
    window.setTimeout(cleanup, 120000);
    iwin.focus();
    iwin.print();
  } catch (err) {
    cleanup();
    throw err;
  }
}
