import './ContentZoom.css';

// The black workspace is the viewport; everything inside is one zoomable page.
export default function ContentZoom({ children }) {
    return <div className="content-zoom">
        <div className="content-zoom__surface" data-content-zoom>{children}</div>
    </div>;
}
