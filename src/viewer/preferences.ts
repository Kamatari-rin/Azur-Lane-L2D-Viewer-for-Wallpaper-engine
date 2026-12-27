type Values = Record<string, string | null>;
type Profile = { schemaVersion: 1; revision: string; preferences: Values; legacyImportBlocked: boolean };
type ProfileResponse = { token?: string; profile: Profile; recovered?: boolean; skipped?: number };

const knownKey = /^(?:(?:qaModeEnabled|oathMode|showSubtitles|viewerSkinRailCollapsed|voiceVolume|backgroundSize|backgroundX|backgroundY|modelX|modelY|selectedCharacter|selectedBg|favoriteSkins|manualQaReports|dockDensity)|(?:viewerDefaultSkin|dockPortrait|migratedShip|spineAnimationEnabled|dualFormMode|modelSizePct|modelOffsetX|modelOffsetY)_[A-Za-z0-9_-]{1,240})$/;
const volatile = new Map<string, string>();
let profile: Profile | undefined;
let token: string | undefined;
let unavailable = false;
let changed = new Map<string, string | null>();
let timer: ReturnType<typeof setTimeout>;
let inFlight: Promise<boolean> | undefined;
let maintenance = false;
let status = '';

function report(message: string) {
    status = message;
    const label = document.getElementById('profileStatus');
    if (label) label.textContent = message;
}

export const preferences = {
    getItem(key: string): string | null {
        if (profile) return profile.preferences[key] ?? null;
        if (unavailable) return volatile.get(key) ?? null;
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
        if (!knownKey.test(key)) throw new Error('Unknown Viewer setting');
        if (profile) {
            if (this.hasEntry(key) && profile.preferences[key] === value) return;
            profile.preferences[key] = value;
            changed.set(key, value);
            report('Local profile · saving…');
            clearTimeout(timer);
            timer = setTimeout(() => { void flush(); }, 120);
        } else if (unavailable) {
            if (value === null) volatile.delete(key);
            else volatile.set(key, value);
        } else {
            try {
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
            } catch {
                if (value === null) volatile.delete(key);
                else volatile.set(key, value);
                report('Browser storage is unavailable. Changes last for this page.');
            }
        }
    },
};

async function request(operation: string, values: Values | undefined = undefined): Promise<ProfileResponse | undefined> {
    const body = operation === 'open' ? { operation } : { operation, revision: profile?.revision, preferences: values };
    const encoded = JSON.stringify(body);
    const response = await fetch('/api/viewer-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Viewer-Profile': operation === 'open' ? 'open' : token! },
        body: encoded,
        keepalive: new Blob([encoded]).size < 60_000,
        signal: AbortSignal.timeout(6000),
    });
    if (operation === 'open' && [404, 405, 501].includes(response.status)) return;
    if (response.status === 409) throw new Error('Profile changed elsewhere. Export unsaved settings or reload before editing again.');
    if (!response.ok) throw new Error('Profile request failed. Check the directory and backup, then retry.');
    return response.json();
}

function flush(): Promise<boolean> {
    clearTimeout(timer);
    if (!profile || !changed.size && !inFlight) return Promise.resolve(true);
    if (inFlight) return inFlight;
    if (maintenance) return Promise.resolve(false);
    inFlight = (async () => {
        while (changed.size) {
            const batch = changed;
            changed = new Map();
            try {
                const result = await request('save', Object.fromEntries(batch));
                profile = result!.profile;
                Object.assign(profile.preferences, Object.fromEntries(changed));
            } catch (error) {
                changed = new Map([...batch, ...changed]);
                report(error instanceof Error ? error.message : 'Settings were not saved.');
                return false;
            }
        }
        report('Local profile · saved');
        return true;
    })().finally(() => { inFlight = undefined; });
    return inFlight;
}

async function applyAndReload(operation: 'import' | 'reset', values: Values) {
    if (maintenance || !await flush() || maintenance) return;
    maintenance = true;
    let result: ProfileResponse;
    try {
        result = (await request(operation, values))!;
        profile = result.profile;
        Object.assign(profile.preferences, Object.fromEntries(changed));
    } finally {
        maintenance = false;
    }
    if (await flush()) {
        if (operation === 'import') sessionStorageMessage('Import complete. Protected or invalid fields skipped: ' + result.skipped + '.');
        location.reload();
    }
}

function readLegacy(): Values {
    const entries: Values = {};
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && knownKey.test(key)) entries[key] = localStorage.getItem(key);
    }
    return entries;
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
    click('profileExport', async () => {
        if (!profile) throw new Error('Open the Viewer through run-local.bat to export a file profile.');
        const saved = await flush();
        download(saved ? 'viewer-profile.json' : 'viewer-unsaved-preferences.json', saved ? profile : {
            schemaVersion: 1, preferences: Object.fromEntries(changed),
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
        } else if (unavailable) {
            throw new Error('Profile unavailable. Restore access before resetting settings.');
        } else {
            for (const key of Object.keys(readLegacy())) preferences.removeItem(key);
        }
        location.reload();
    });
    window.addEventListener('pagehide', () => { void flush(); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flush();
    });
}

function sessionStorageMessage(value: string) {
    try { sessionStorage.setItem('viewerProfileMessage', value); } catch { /* Optional display after reload. */ }
}

export async function initializePreferences() {
    status = 'Browser settings · this origin only';
    if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
        try {
            const result = await request('open');
            if (result) {
                if (!result.profile || result.profile.schemaVersion !== 1 || !result.token) {
                    throw new Error('Invalid profile reply');
                }
                profile = result.profile;
                token = result.token;
                status = result.recovered ? 'Local profile recovered from the previous revision.' : 'Local file profile';
                const message = sessionStorage.getItem('viewerProfileMessage');
                if (message) {
                    status = message;
                    sessionStorage.removeItem('viewerProfileMessage');
                }
            }
        } catch {
            if (!profile) {
                unavailable = true;
                status = 'Local profile unavailable. Changes on this page are temporary.';
            }
        }
    }
    bindControls();
}
