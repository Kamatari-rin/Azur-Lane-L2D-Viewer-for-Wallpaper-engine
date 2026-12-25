import { Viewer } from './viewer.js';
import { reloadAnimation, selectBG } from './foundation.js';

declare global {
    interface Window {
        app: unknown;
        viewerInstance: Viewer;
        selectBG: (id: string) => void;
        reloadAnimation: () => void;
    }
}

export function startViewer(): Viewer {
    window.selectBG = selectBG;
    window.reloadAnimation = reloadAnimation;
    window.Viewer = Viewer;
    const viewer = new Viewer();
    window.viewerInstance = viewer;

    if (Array.isArray((window as any).viewerRuntimeData?.backgroundData) &&
        (window as any).viewerRuntimeData.backgroundData.length > 0) {
        selectBG(localStorage.getItem('selectedBg') || (window as any).viewerRuntimeData.backgroundData[0]);
    }
    return viewer;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startViewer, { once: true });
} else {
    startViewer();
}
