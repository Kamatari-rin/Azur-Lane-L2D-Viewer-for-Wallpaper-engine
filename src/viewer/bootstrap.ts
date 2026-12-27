import { initializePreferences, preferences } from './preferences.js';
import { Viewer } from './viewer.js';
import { reloadAnimation, selectBG } from './foundation.js';
import { bindDesktopHost } from './desktop-host.js';

declare global {
    interface Window {
        app: unknown;
        viewerInstance: Viewer;
        selectBG: (id: string) => void;
        reloadAnimation: () => void;
        Viewer: typeof Viewer;
    }
}

export function startViewer(): Viewer {
    window.selectBG = selectBG;
    window.reloadAnimation = reloadAnimation;
    const viewer = new Viewer();
    window.viewerInstance = viewer;

    if (Array.isArray((window as any).viewerRuntimeData?.backgroundData) &&
        (window as any).viewerRuntimeData.backgroundData.length > 0) {
        selectBG(preferences.getItem('selectedBg') || (window as any).viewerRuntimeData.backgroundData[0]);
    }
    return viewer;
}

window.selectBG = selectBG;
window.reloadAnimation = reloadAnimation;
window.Viewer = Viewer;

if (typeof document !== 'undefined') {
    const boot = async () => {
        const desktopReady = bindDesktopHost();
        await initializePreferences(Boolean(desktopReady));
        const viewer = startViewer();
        desktopReady?.(() => viewer.saveDockState());
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else if (document.readyState === 'interactive' || document.readyState === 'complete') {
        void boot();
    }
}
