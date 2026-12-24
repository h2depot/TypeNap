import { useId, useLayoutEffect, useRef, useState } from 'react';
import { observeAppBackground } from './observeAppBackground';
import { viewportShape } from '../Browser/viewportShape';
import { shellFramePath } from './shellFrame';
import './AppBackground.css';

// Paint the stationary frame and DOM-owned background rectangles directly.
// Native slots stay transparent; no mask ever cuts the React content tree.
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
            const surfaces = shape ? [...shell.querySelectorAll('[data-app-background]')]
                .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
                .map(node => {
                    const rect = node.getBoundingClientRect();
                    const left = Math.max(shape.x, rect.left - box.left);
                    const top = Math.max(shape.y, rect.top - box.top);
                    const right = Math.min(shape.x + shape.width, rect.right - box.left);
                    const bottom = Math.min(shape.y + shape.height, rect.bottom - box.top);
                    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
                }).filter(rect => rect.width && rect.height) : [];
            const next = { width: box.width, height: box.height, viewport: shape || null, surfaces };
            const key = JSON.stringify(next);
            if (key !== previous) { previous = key; setGeometry(next); }
        };
        return observeAppBackground(shell, update);
    }, []);
    const { width = window.innerWidth, height = window.innerHeight, viewport = null, surfaces = [] } = geometry || {};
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
            <pattern id={`${id}-content`} patternUnits="userSpaceOnUse" width={width || 1} height={height || 1}>
                <rect width={width} height={height} fill={`url(#${id}-paint)`} />
                <rect width={width} height={height} className="app-frame-background__content" />
            </pattern>
        </defs>
        {surfaces.map((rect, index) => <rect key={index} {...rect} fill={`url(#${id}-content)`} />)}
        <path d={framePath} fill={`url(#${id}-paint)`} />
        {imageUrl && <path d={framePath} className="app-frame-background__shade" />}
    </svg>;
}

// DOM pages, the toolbar and fixed views declare the rectangles they own.
// Paint their backdrops underneath the frame, outside the DOM's rounded clip,
// so neither the image alignment nor corner coverage depends on content zoom.
export function AppSurface({ className = '' }) {
    return <div data-app-background aria-hidden="true" className={`app-surface ${className}`} />;
}
