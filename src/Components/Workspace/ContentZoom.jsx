import { useEffect, useRef } from 'react';
import { mountContentZoom } from '../../InputEvent/contentZoom.js';
import './ContentZoom.css';

// The black workspace is the viewport; everything inside is one zoomable page.
export default function ContentZoom({ children }) {
    const surfaceRef = useRef(null);
    useEffect(() => mountContentZoom(surfaceRef.current), []);
    return <div className="content-zoom">
        <div ref={surfaceRef} className="content-zoom__surface" data-content-zoom>{children}</div>
    </div>;
}
