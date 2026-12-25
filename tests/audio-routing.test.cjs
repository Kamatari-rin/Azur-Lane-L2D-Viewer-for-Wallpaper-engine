const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function makeViewer(playResult = Promise.resolve()) {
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
