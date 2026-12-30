import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import styles from './AssetsManager.module.css';

const MAX_PREVIEW_BYTES = 64 * 1024 * 1024;
let thumbnailQueue = Promise.resolve();

function queueThumbnail(name, kind, signal, onPageCount) {
    // Limit simultaneous reads and document decoders when several cards appear at once.
    const result = thumbnailQueue.then(async () => {
        signal.throwIfAborted();
        const buffer = await invoke('read_asset_preview', { name });
        signal.throwIfAborted();
        if (kind === 'pdf') {
            const { renderPdfThumbnail } = await import('./assetPdf');
            return { blob: await renderPdfThumbnail(buffer, signal, onPageCount) };
        }
        const { readDocxThumbnail } = await import('./docxThumbnail');
        return readDocxThumbnail(buffer, signal, onPageCount);
    });
    thumbnailQueue = result.then(() => {}, () => {});
    return result;
}

export default function DocumentThumbnail({ name, size, kind, width, height, fallback, children }) {
    const cover = useRef(null);
    const [preview, setPreview] = useState(null);
    const [pageCount, setPageCount] = useState(null);

    useEffect(() => {
        if (size > MAX_PREVIEW_BYTES) return;
        const element = cover.current;
        const controller = new AbortController();
        let objectUrl;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            observer.disconnect();
            void queueThumbnail(name, kind, controller.signal, setPageCount).then(({ blob, html }) => {
                if (controller.signal.aborted) return;
                if (blob) {
                    objectUrl = URL.createObjectURL(blob);
                    setPreview({ url: objectUrl });
                } else if (html) {
                    setPreview({ html });
                }
            }).catch(() => {});
        }, { root: element.closest('[data-content-zoom]'), rootMargin: '160px 0px' });
        observer.observe(element);
        return () => {
            observer.disconnect();
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [name, size, kind]);

    const zoom = Math.max(0.01, Math.min((width - 20) / 816, (height - 20) / 1056));
    const thumbnail = <div ref={cover} className={preview ? styles.documentCover : styles.fileCover} aria-hidden="true">
        {preview?.url ? <img src={preview.url} alt="" decoding="async" onError={() => setPreview(null)} />
            : preview?.html ? <div className={styles.docxPage} style={{ zoom }} dangerouslySetInnerHTML={{ __html: preview.html }} />
            : fallback}
    </div>;
    return children(thumbnail, pageCount);
}
