import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LeftArrow, RightArrow } from '../../../assets/IconList';
import { TN_IconButton } from '../../TNDesignSystem';
import { loadPdf, renderPdfPage } from './assetPdf';
import styles from './AssetsManager.module.css';

function PdfPage({ pdf, page, label }) {
    const { t } = useTranslation();
    const canvas = useRef(null);
    const [status, setStatus] = useState('loading');

    useEffect(() => {
        let active = true;
        let render;
        const draw = async () => {
            try {
                const source = await pdf.getPage(page);
                if (!active) return;
                render = renderPdfPage(source, canvas.current, 2000);
                await render.promise;
                if (active) setStatus('ready');
            } catch {
                if (active) setStatus('failed');
            }
        };
        void draw();
        return () => {
            active = false;
            render?.cancel();
        };
    }, [pdf, page]);

    return <div className={styles.pdfPage} tabIndex={0} aria-label={label}>
        {status === 'loading' && <p role="status">{t('common.loading')}</p>}
        {status === 'failed' && <p role="alert">{t('assetsManager.previewFailed')}</p>}
        <canvas ref={canvas} hidden={status !== 'ready'} role="img" aria-label={label} />
    </div>;
}

export default function PdfPreview({ buffer, name }) {
    const { t } = useTranslation();
    const [pdf, setPdf] = useState(null);
    const [page, setPage] = useState(1);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        const loading = loadPdf(buffer);
        void loading.promise.then(
            document => { if (active) setPdf(document); },
            () => { if (active) setFailed(true); },
        );
        return () => {
            active = false;
            void loading.destroy().catch(console.error);
        };
    }, [buffer]);

    if (failed) return <p role="alert">{t('assetsManager.previewFailed')}</p>;
    if (!pdf) return <p role="status">{t('common.loading')}</p>;
    const position = t('assetsManager.previewPage', { page, total: pdf.numPages });
    return <div className={styles.pdfPreview}>
        <div className={styles.pdfControls}>
            <TN_IconButton size="small" icon={<LeftArrow size={18} />} disabled={page <= 1}
                aria-label={t('assetsManager.previousPage')} onClick={() => setPage(current => Math.max(1, current - 1))} />
            <span role="status">{position}</span>
            <TN_IconButton size="small" icon={<RightArrow size={18} />} disabled={page >= pdf.numPages}
                aria-label={t('assetsManager.nextPage')} onClick={() => setPage(current => Math.min(pdf.numPages, current + 1))} />
        </div>
        <PdfPage key={page} pdf={pdf} page={page} label={`${name} · ${position}`} />
    </div>;
}
