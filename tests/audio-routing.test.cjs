const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function makeViewer(playResult = Promise.resolve(), fetchImpl = async () => ({ ok: false, status: 404 })) {
    const status = { hidden: true, textContent: '' };
    const audioInstances = [];
    class AudioMock {
        constructor(source) {
            this.src = source;
            this.volume = 1;
            this.duration = 1;
            this.currentTime = 0;
            this.listeners = new Map();
            this.error = null;
            audioInstances.push(this);
        }
        addEventListener(name, handler) { this.listeners.set(name, handler); }
        pause() {}
        play() { return playResult; }
    }
    const context = {
        window: { addEventListener() {} },
        document: { getElementById: id => id === 'viewerQuoteStatus' ? status : null, querySelector: () => null, querySelectorAll: () => [] },
        localStorage: { getItem: () => null, setItem() {} },
        Audio: AudioMock,
        fetch: fetchImpl,
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/viewer-runtime.js'), 'utf8');
    const viewer = vm.runInNewContext(source + '\nObject.create(window.Viewer.prototype)', context);
    Object.assign(viewer, {
        currentCharFolder: 'selected-installed-skin',
        voiceVolume: 0.7,
        voiceIndex: { main_1: 'main_1' },
        renderSubtitle() {},
        clearQuotePlayback() {},
    });
    return { viewer, audioInstances, status };
}

test('voice action resolves the selected package folder to its local OGG URL', () => {
    const { viewer, audioInstances } = makeViewer();
    viewer.playActionVoice('main_1');
    assert.equal(audioInstances.length, 1);
    assert.equal(audioInstances[0].src, './assets/selected-installed-skin/sounds/main_1.ogg');
    assert.equal(audioInstances[0].volume, 0.7);
});

test('audio play rejection is surfaced and clears the active audio session', async () => {
    const { viewer, audioInstances, status } = makeViewer(Promise.reject(new Error('blocked')));
    viewer.playActionVoice('main_1');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(audioInstances.length, 1);
    assert.equal(viewer.currentAudio, null);
    assert.equal(status.hidden, false);
    assert.match(status.textContent, /could not be played/);
});

test('delayed voice rejection keeps the Skin identity captured when playback started', async () => {
    let rejectPlayback;
    const pending = new Promise((resolve, reject) => { rejectPlayback = reject; });
    const { viewer } = makeViewer(pending);
    viewer.currentViewerShipId = 'ship-a';
    viewer.currentUnifiedSkinId = 'skin-a';
    viewer.playActionVoice('main_1');
    viewer.currentViewerShipId = 'ship-b';
    viewer.currentUnifiedSkinId = 'skin-b';
    rejectPlayback(new Error('decode failed'));
    await new Promise(resolve => setImmediate(resolve));
    const [failure] = viewer.resourceRuntimeDiagnostics.export();
    assert.equal(failure.shipId, 'ship-a');
    assert.equal(failure.skinId, 'skin-a');
    assert.equal(failure.action, 'voice-playback');
});

test('missing package voice-index falls back to the selected Skin static OGG cue', async () => {
    const { viewer, audioInstances } = makeViewer();
    const requests = [];
    const context = { window: { addEventListener() {} }, PIXI: { utils: {} }, document: { getElementById: () => null, querySelector: () => null }, Audio: class {}, fetch: async url => {
        requests.push(url);
        return { ok: false, status: 404 };
    } };
    const runtime = require('node:fs').readFileSync(require.resolve('../js/viewer-runtime.js'), 'utf8');
    const loadingViewer = require('node:vm').runInNewContext(runtime + '\nObject.create(window.Viewer.prototype)', context);
    loadingViewer.currentViewerShipId = '40407';
    loadingViewer.currentUnifiedSkinId = '404071';
    loadingViewer.voiceSession = {};
    const index = await loadingViewer.loadActionVoiceIndex('admiral_zenker_fun_with_interrogations', {
        shipId: '40407', skinId: '404071', mode: 'dynamic',
    });
    assert.equal(Object.keys(index).length, 0);
    assert.equal(requests[0], './assets/admiral_zenker_fun_with_interrogations/voice-index.json');
    assert.deepEqual(Array.from(loadingViewer.resourceRuntimeDiagnostics.export(), item => [item.shipId, item.skinId, item.errorCode]), [['40407', '404071', 'http-404']]);

    viewer.staticSkinCatalog = [{ shipId: '40407', skins: [
        { skinId: '404070', isDefault: true, voices: [{ key: 'detail', cue: 'cv-40407/detail', audioPath: 'assets/static-skins/audio/cv-40407/detail.ogg', available: true }] },
        { skinId: '404071', voices: [{ key: 'detail', text: 'Skin-specific detail line', own: true, cue: 'cv-40407/detail_1', audioPath: 'assets/static-skins/audio/cv-40407/detail_1.ogg', available: true }] },
    ] }];
    viewer.currentViewerShipId = '40407';
    viewer.currentUnifiedSkinId = '404071';
    viewer.currentCharFolder = 'admiral_zenker_fun_with_interrogations';
    viewer.voiceIndex = {};
    let route;
    viewer.playAudioSource = (...args) => { route = args; };
    viewer.playActionVoice('detail');
    assert.equal(route[0], './assets/static-skins/audio/cv-40407/detail_1.ogg');
    assert.equal(route[3], 'Skin-specific detail line');
    assert.deepEqual(JSON.parse(JSON.stringify(route[4])), { shipId: '40407', skinId: '404071', mode: 'static-voice' });
});

test('missing package voice-index preserves inherited shared static voice routing', () => {
    const { viewer } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '100', skins: [
        { skinId: '1000', isDefault: true, voices: [{ key: 'main_1', cue: 'cv-100/main_1', audioPath: 'assets/static-skins/audio/cv-100/main_1.ogg', available: true }] },
        { skinId: '1001', voices: [{ key: 'main_1', available: false }] },
    ] }];
    viewer.currentViewerShipId = '100';
    viewer.currentUnifiedSkinId = '1001';
    viewer.voiceIndex = {};
    let route;
    viewer.playAudioSource = (...args) => { route = args; };
    viewer.playActionVoice('main_1');
    assert.equal(route[0], './assets/static-skins/audio/cv-100/main_1.ogg');
    assert.deepEqual(JSON.parse(JSON.stringify(route[4])), { shipId: '100', skinId: '1000', mode: 'static-voice' });
});

test('Static fallback accepts a locally recovered WAV cue', () => {
    const { viewer } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: 'ship', skins: [{ skinId: 'skin', voices: [
        { key: 'detail', cue: 'cv-test/detail', audioPath: 'assets/static-skins/audio/cv-test/detail.wav', available: true },
    ] }] }];
    viewer.currentViewerShipId = 'ship';
    viewer.currentUnifiedSkinId = 'skin';
    viewer.voiceIndex = {};
    let route;
    viewer.playAudioSource = (...args) => { route = args; };
    viewer.playActionVoice('detail');
    assert.equal(route[0], './assets/static-skins/audio/cv-test/detail.wav');
});
