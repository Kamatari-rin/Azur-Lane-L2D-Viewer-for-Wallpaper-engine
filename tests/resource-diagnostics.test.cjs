const test = require('node:test');
const assert = require('node:assert/strict');
const { RuntimeResourceDiagnostics } = require('../dist/viewer/viewer/resource-diagnostics.js');

test('runtime resource errors are structured, deduplicated, bounded and exclude absolute paths', () => {
    const recorder = new RuntimeResourceDiagnostics();
    const context = { shipId: '7', skinId: '70', mode: 'static' };
    recorder.record(context, { action: 'voice-playback', resourcePath: 'file:///private/profile/assets/voice.ogg', stage: 'decode', errorCode: 4 });
    recorder.record(context, { action: 'voice-playback', resourcePath: './assets/voice.ogg', stage: 'decode', errorCode: 4 });
    assert.equal(recorder.export().length, 1);
    assert.equal(recorder.export()[0].resourcePath, 'assets/voice.ogg');
    assert.equal(JSON.stringify(recorder.export()).includes('/private/profile'), false);
    for (let index = 0; index < 120; index++) recorder.record(context, { action: `failure-${index}`, resourcePath: `assets/${index}.png`, stage: 'load', errorCode: '404' });
    assert.equal(recorder.export().length, 100);
    assert.equal(recorder.export()[0].shipId, '7');
    assert.ok(recorder.export()[0].timestamp);
});

test('runtime recorder exports the supplied originating resource context as JSON data', () => {
    const recorder = new RuntimeResourceDiagnostics();
    recorder.record({ shipId: 'card-ship', skinId: 'card-skin', mode: 'dock' }, {
        action: 'dock-portrait', resourcePath: 'file:///private/assets/portraits/card.png', stage: 'image-load', errorCode: 'image-error',
    });
    const payload = JSON.parse(JSON.stringify({ schemaVersion: 1, resourceRuntimeErrors: recorder.export() }));
    assert.equal(payload.schemaVersion, 1);
    assert.deepEqual(payload.resourceRuntimeErrors[0], {
        shipId: 'card-ship', skinId: 'card-skin', mode: 'dock', action: 'dock-portrait', resourcePath: 'assets/portraits/card.png',
        stage: 'image-load', errorCode: 'image-error', timestamp: payload.resourceRuntimeErrors[0].timestamp,
    });
});
