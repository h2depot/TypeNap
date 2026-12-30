import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export function loadPdf(buffer) {
    const directory = new URL('./pdfjs/', document.baseURI);
    return getDocument({
        data: new Uint8Array(buffer.slice(0)),
        cMapUrl: new URL('cmaps/', directory).href,
        standardFontDataUrl: new URL('standard_fonts/', directory).href,
        wasmUrl: new URL('wasm/', directory).href,
        useWorkerFetch: false,
        useWasm: false,
        enableXfa: false,
    });
}

export function renderPdfPage(page, canvas, maxSide) {
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: maxSide / Math.max(original.width, original.height) });
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    return page.render({ canvas, viewport });
}

export async function renderPdfThumbnail(buffer, signal, onPageCount) {
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    const loading = loadPdf(buffer);
    let render;
    let cleanup;
    const dispose = () => {
        render?.cancel();
        cleanup ??= loading.destroy().catch(console.error);
    };
    signal.addEventListener('abort', dispose, { once: true });
    try {
        const pdf = await loading.promise;
        signal.throwIfAborted();
        onPageCount(pdf.numPages);
        const firstPage = await pdf.getPage(1);
        signal.throwIfAborted();
        render = renderPdfPage(firstPage, canvas, 600);
        await render.promise;
        return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.88));
    } finally {
        signal.removeEventListener('abort', dispose);
        dispose();
        await cleanup;
    }
}
