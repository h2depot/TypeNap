import { useId, useLayoutEffect, useRef, useState } from 'react';
import { observeAppBackground } from './observeAppBackground';
import { viewportShape } from '../Browser/viewportShape';
import { shellFramePath } from './shellFrame';
import './AppBackground.css';

// Paint only the stationary frame. Content surfaces paint with their owners.
export function AppFrameBackground({ imageUrl }) {
    const ref = useRef(null);
    const id = useId().replaceAll(':', '');
    const [geometry, setGeometry] = useState(null);
    useLayoutEffect(() => {
        const shell = ref.current.closest('[data-native-shell]');
        let previous = '';
        const update = () => {
            const box = shell.getBoundingClientRect();
            if (!box.width || !box.height) return;
            const viewport = [...shell.querySelectorAll('[data-shell-viewport]')]
                .find(node => node.getClientRects().length);
            const shape = viewport && viewportShape(viewport, { x: box.left, y: box.top });
            const next = { width: box.width, height: box.height, viewport: shape || null };
            const key = JSON.stringify(next);
            if (key !== previous) { previous = key; setGeometry(next); }
        };
        return observeAppBackground(shell, update);
    }, []);
    const { width = window.innerWidth, height = window.innerHeight, viewport = null } = geometry || {};
    const framePath = shellFramePath(width, height, viewport);
    return <svg ref={ref} className="app-frame-background" aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
        <defs>
            <filter id={`${id}-blur`} x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
                <feGaussianBlur stdDeviation="16" edgeMode="duplicate" />
            </filter>
            <pattern id={`${id}-paint`} patternUnits="userSpaceOnUse" width={width || 1} height={height || 1}>
                <rect width={width} height={height} className="app-frame-background__base" />
                {imageUrl && <>
                    <image href={imageUrl} width={width} height={height} preserveAspectRatio="xMidYMid slice" filter={`url(#${id}-blur)`} />
                    <rect width={width} height={height} className="app-frame-background__glass" />
                </>}
            </pattern>
        </defs>
        <path d={framePath} fill={`url(#${id}-paint)`} />
        {imageUrl && <path d={framePath} className="app-frame-background__shade" />}
    </svg>;
}

// A surface becomes opaque in the same paint as its page, including when the
// last tab is replaced by the empty workspace.
export function AppSurface({ className = '' }) {
    return <div aria-hidden="true" className={`app-surface ${className}`} />;
}
