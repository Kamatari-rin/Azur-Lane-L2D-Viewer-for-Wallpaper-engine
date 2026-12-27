import keys from './profile-keys.json' with { type: 'json' };

type Values = Record<string, string | null>;
type Profile = { schemaVersion: 1; revision: string; preferences: Values; legacyImportBlocked: boolean };
type ProfileResponse = { token?: string; profile: Profile; recovered?: boolean; skipped?: number };

type Write = { operation: 'save' | 'import' | 'reset'; revision: string; preferences: Values; requestId: string };
const exactKeys = new Set(keys.exact);
const scopedKeys = new Set(keys.scoped);
const transformKey = new RegExp('^' + keys.skinTransformKeyPattern + '(?![\\s\\S])');
export function knownPreferenceKey(key: string) {
    if (exactKeys.has(key)) return true;
    if (transformKey.test(key)) return true;
    const split = key.indexOf('_');
    const suffix = key.slice(split + 1);
    return split > 0 && scopedKeys.has(key.slice(0, split)) && suffix.length > 0 &&
        suffix.length <= keys.suffixMaxLength && !/[^A-Za-z0-9_-]/.test(suffix);
}
const volatile = new Map<string, string>();
let profile: Profile | undefined;
let token: string | undefined;
let changed = new Map<string, string | null>();
let pending: Write | undefined;
let timer: ReturnType<typeof setTimeout>;
let inFlight: Promise<boolean> | undefined;
let initializing = false;
let reloadAfterWrite = false;
let status = '';

function report(message: string, issue = false) {
    status = message;
    const label = document.getElementById('profileStatus');
    if (label) label.textContent = message;
    const dockLabel = document.getElementById('dockProfileStatus');
    if (dockLabel) {
        dockLabel.textContent = issue ? message : '';
        dockLabel.hidden = !issue;
    }
}

export const preferences = {
    getItem(key: string): string | null {
        if (profile) return profile.preferences[key] ?? null;
        try { return localStorage.getItem(key); } catch { return volatile.get(key) ?? null; }
    },
    hasEntry(key: string): boolean {
        return profile ? Object.hasOwn(profile.preferences, key) : this.getItem(key) !== null;
    },
    setItem(key: string, value: string | number) {
        this.write(key, String(value));
    },
    removeItem(key: string) {
        this.write(key, null);
    },
    write(key: string, value: string | null) {
        if (!knownPreferenceKey(key)) throw new Error('Unknown Viewer setting');
        if (profile) {
            if (this.hasEntry(key) && profile.preferences[key] === value) return;
            profile.preferences[key] = value;
            changed.set(key, value);
            report('Local profile · saving…');
            clearTimeout(timer);
            timer = setTimeout(() => { void flush(); }, 120);
        } else {
            try {
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
            } catch {
                if (value === null) volatile.delete(key);
                else volatile.set(key, value);
                report('Browser storage is unavailable. Changes last for this page.', true);
            }
        }
    },
};

class InvalidWrite extends Error {}

async function request(write?: Write): Promise<ProfileResponse | undefined> {
    const body = write ?? { operation: 'open' };
    const encoded = JSON.stringify(body);
    const response = await fetch('/api/viewer-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Viewer-Profile': write ? token! : 'open' },
        body: encoded,
        keepalive: new Blob([encoded]).size < 60_000,
        signal: AbortSignal.timeout(6000),
    });
    if (!write && [404, 405, 501].includes(response.status)) return;
    if (response.status === 409) throw new Error('Profile changed elsewhere. Export unsaved settings, then reload to read the latest profile.');
    if (response.status === 400) throw new InvalidWrite('Invalid profile data. Review the settings before retrying.');
    if (!response.ok) throw new Error('Profile unavailable. Use Retry Saving when access returns.');
    const result = await response.json().catch(() => {
        throw new Error('Profile reply incomplete. Use Retry Saving to verify the result.');
    });
    if (!result.profile || result.profile.schemaVersion !== 1 || (!write && !result.token)) {
        throw new Error('Invalid profile reply. Use Retry Saving to verify the result.');
    }
    return result;
}

function makeWrite(operation: Write['operation'], values: Values): Write {
    return { operation, preferences: values, revision: profile!.revision,
        requestId: crypto.randomUUID().replaceAll('-', '') };
}

function draftValues(): Values {
    return { ...(pending?.operation === 'reset' ? {} : pending?.preferences), ...Object.fromEntries(changed) };
}

export function flush(): Promise<boolean> {
    clearTimeout(timer);
    if (!profile || !changed.size && !pending && !inFlight) return Promise.resolve(true);
    if (inFlight) return inFlight;
    inFlight = (async () => {
        while (pending || changed.size) {
            if (!pending) {
                pending = makeWrite('save', Object.fromEntries(changed));
                changed.clear();
            }
            const write = pending;
            try {
                const result = await request(write);
                profile = result!.profile;
                pending = undefined;
                Object.assign(profile.preferences, Object.fromEntries(changed));
                if (write.operation === 'import') {
                    sessionStorageMessage('Import complete. Protected or invalid fields skipped: ' + result!.skipped + '.');
                }
                reloadAfterWrite ||= write.operation !== 'save' && !initializing;
            } catch (error) {
                if (error instanceof InvalidWrite) {
                    if (write.operation === 'save') changed = new Map(Object.entries(draftValues()));
                    pending = undefined;
                }
                report(error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError'
                    ? error.message : 'Save not confirmed. Use Retry Saving to verify or finish the same request.', true);
                return false;
            }
        }
        report('Local profile · saved');
        if (reloadAfterWrite) location.reload();
        return true;
    })().finally(() => { inFlight = undefined; });
    return inFlight;
}

export function hasFileProfile() {
    return profile !== undefined;
}

async function applyAndReload(operation: 'import' | 'reset', values: Values) {
    if (pending && pending.operation !== 'save') return;
    if (!await flush() || pending || changed.size) return;
    pending = makeWrite(operation, values);
    await flush();
}

function readLegacy(): Values {
    const entries: Values = {};
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && knownPreferenceKey(key)) {
            const value = localStorage.getItem(key);
            if (value !== null) entries[key] = value;
        }
    }
    return entries;
}

function legacyCandidates(): Values {
    if (!profile || profile.legacyImportBlocked) return {};
    try {
        return Object.fromEntries(Object.entries(readLegacy()).filter(([key]) => !preferences.hasEntry(key)));
    } catch {
        return {};
    }
}

async function offerBrowserImport() {
    const values = legacyCandidates();
    const count = Object.keys(values).length;
    if (count && confirm('Import ' + count + ' missing settings from this browser origin? The source will be kept.')) {
        await applyAndReload('import', values);
    }
}

function download(name: string, data: object) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.download = name;
    anchor.href = url;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindControls() {
    report(status);
    const click = (id: string, handler: () => void | Promise<void>) =>
        document.getElementById(id)?.addEventListener('click', () => {
            Promise.resolve().then(handler).catch(error => report(error.message || 'Profile command failed.'));
        });

    click('profileExportLegacy', () => download('viewer-legacy.json', {
        schemaVersion: 1, source: location.protocol === 'file:' ? 'file' : location.origin, preferences: readLegacy(),
    }));
    click('profileImportBrowser', async () => {
        if (!Object.keys(legacyCandidates()).length) {
            report('No eligible browser settings at this origin.');
            return;
        }
        await offerBrowserImport();
    });
    click('profileExport', async () => {
        if (!profile) throw new Error('Open the Viewer through run-local.bat to export a file profile.');
        const saved = await flush();
        download(saved ? 'viewer-profile.json' : 'viewer-unsaved-preferences.json', saved ? profile : {
            schemaVersion: 1, preferences: draftValues(),
        });
    });
    click('profileRetry', async () => { await flush(); });
    click('profileImport', () => document.getElementById('profileImportFile')?.click());
    const input = document.getElementById('profileImportFile') as HTMLInputElement | null;
    input?.addEventListener('change', async () => {
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        try {
            if (!profile) throw new Error('Start the Python launcher to import a profile.');
            if (file.size > 2 * 1024 * 1024) throw new Error('Profile import exceeds 2 MiB.');
            const data = JSON.parse(await file.text());
            if (data?.schemaVersion !== 1 || !data.preferences || typeof data.preferences !== 'object' ||
                Array.isArray(data.preferences)) throw new Error('Invalid settings export.');
            const values = data.preferences as Values;
            const skipped = Object.entries(values).filter(([key, value]) => profile!.legacyImportBlocked ||
                preferences.hasEntry(key) && preferences.getItem(key) !== value).length;
            if (!confirm('Import missing settings from this file? Protected or conflicting fields: ' + skipped)) return;
            await applyAndReload('import', values);
        } catch (error) {
            report(error instanceof Error ? error.message : 'Profile import failed.');
        }
    });
    click('centerModelAndBg', async () => {
        for (const key of ['modelX', 'modelY', 'backgroundX', 'backgroundY']) preferences.removeItem(key);
        if (await flush()) location.reload();
    });
    click('resetAllSettings', async () => {
        if (profile) {
            if (!confirm('Reset all Viewer settings in the file profile? A backup will be kept.')) return;
            await applyAndReload('reset', {});
            return;
        } else {
            for (const key of Object.keys(readLegacy())) preferences.removeItem(key);
        }
        location.reload();
    });
    window.addEventListener('pagehide', () => { void flush(); });
    window.addEventListener('beforeunload', event => {
        if (pending || changed.size) {
            event.preventDefault();
            event.returnValue = '';
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flush();
    });
}

function sessionStorageMessage(value: string) {
    try { sessionStorage.setItem('viewerProfileMessage', value); } catch { /* Optional display after reload. */ }
}

export async function initializePreferences(requireFileProfile = false) {
    status = 'Browser settings · this origin only';
    if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
        const dialog = document.getElementById('profileUnavailable') as HTMLDialogElement;
        const retry = document.getElementById('profileOpenRetry') as HTMLButtonElement;
        dialog.addEventListener('cancel', event => event.preventDefault());
        for (;;) {
            try {
                const result = await request();
                if ((requireFileProfile || dialog.open) && !result) throw new Error('Local profile endpoint unavailable');
                if (result) {
                    profile = result.profile;
                    token = result.token;
                    status = result.recovered ? 'Local profile recovered from the previous revision.' : 'Local file profile';
                }
                if (dialog.open) dialog.close();
                break;
            } catch {
                if (!dialog.open) dialog.showModal();
                retry.disabled = false;
                await new Promise<void>(resolve => retry.addEventListener('click', () => resolve(), { once: true }));
                retry.disabled = true;
            }
        }
        if (profile) {
            initializing = true;
            try {
                if (Object.keys(legacyCandidates()).length && !sessionStorage.getItem('viewerBrowserImportOffered')) {
                    sessionStorage.setItem('viewerBrowserImportOffered', '1');
                    await offerBrowserImport();
                }
                const message = sessionStorage.getItem('viewerProfileMessage');
                if (message && !pending) {
                    status = message;
                    sessionStorage.removeItem('viewerProfileMessage');
                }
            } catch { /* The explicit import command remains available without sessionStorage. */ }
            finally { initializing = false; }
        }
    }
    bindControls();
}
