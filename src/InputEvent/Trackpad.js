import { useEffect } from "react";
import { handleContentWheel } from './contentZoom';

export default function Trackpad() {
    useEffect(() => {
        window.addEventListener("wheel", handleContentWheel, { passive: false, capture: true });

        return () => {
            window.removeEventListener("wheel", handleContentWheel, { capture: true });
        };
    }, []);

    return null;
}
