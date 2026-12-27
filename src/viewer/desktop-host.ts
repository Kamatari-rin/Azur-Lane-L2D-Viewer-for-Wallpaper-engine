import { flush, hasFileProfile, preferences } from './preferences.js';

type DesktopWindow = { version: 1; width: number; height: number; state: 'normal' | 'maximized' | 'fullscreen' };
type HostWindow = Window & { nagamiDesktop?: boolean; chrome?: { webview?: DesktopChannel } };
interface DesktopChannel {
    addEventListener(type: 'message', handler: (event: MessageEvent) => void): void;
    postMessage(message: object): void;
}

export function parseDesktopWindow(value: unknown): DesktopWindow | null {
    if (!value || typeof value !== 'object') return null;
    const layout = value as DesktopWindow;
    return Object.keys(layout).length === 4 && layout.version === 1 &&
        Number.isInteger(layout.width) && layout.width >= 320 && layout.width <= 8192 &&
        Number.isInteger(layout.height) && layout.height >= 240 && layout.height <= 8192 &&
        ['normal', 'maximized', 'fullscreen'].includes(layout.state) ? layout : null;
}

export function bindDesktopHost() {
    const host = window as HostWindow;
    const channel = host.nagamiDesktop && host.chrome?.webview;
    if (!channel) return undefined;
    let saveDock: (() => void) | undefined;
    channel.addEventListener('message', async ({ data }) => {
        if (data?.type !== 'close' || typeof data.requestId !== 'string' || !/^[0-9a-f]{32}$/.test(data.requestId)) return;
        const layout = parseDesktopWindow(data.window);
        let saved = false;
        try {
            saveDock?.();
            if (layout && hasFileProfile() && saveDock) preferences.setItem('desktopWindow', JSON.stringify(layout));
            saved = await flush();
        } catch { /* The host keeps the window open when the save is unconfirmed. */ }
        finally {
            channel.postMessage({ type: 'closed', requestId: data.requestId, saved });
        }
    });
    return (saveDockState: () => void) => {
        saveDock = saveDockState;
        // Viewer controls receive Escape first, including Adjust Model's Cancel.
        document.addEventListener('keydown', event => {
            if (event.defaultPrevented || event.repeat) return;
            if (event.key === 'F11') {
                event.preventDefault();
                channel.postMessage({ type: 'toggleFullscreen' });
            } else if (event.key === 'Escape' && !document.querySelector('dialog[open], #charModal.open')) {
                channel.postMessage({ type: 'leaveFullscreen' });
            }
        });
        let layout = null;
        try { layout = parseDesktopWindow(JSON.parse(preferences.getItem('desktopWindow') ?? 'null')); }
        catch { /* Start with the normal window bounds. */ }
        channel.postMessage({ type: 'ready', window: layout });
    };
}
