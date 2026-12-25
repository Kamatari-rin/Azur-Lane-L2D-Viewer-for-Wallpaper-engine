const test = require('node:test');
const assert = require('node:assert/strict');
const { recoveredVoiceFixture } = require('../tools/smoke-viewer-browser.cjs');

test('browser smoke runs recovered WAV checks when the validated local fixture exists', () => {
    const result = recoveredVoiceFixture({ voices: [{ key: 'detail', available: true, status: 'mumu', audioPath: 'assets/static-skins/audio/cv-test/detail.wav' }] });
    assert.deepEqual(result, { status: 'RUN', path: 'assets/static-skins/audio/cv-test/detail.wav' });
});

test('browser smoke explicitly skips recovered WAV checks when fixture is absent', () => {
    assert.equal(recoveredVoiceFixture({ voices: [] }).status, 'SKIP');
    assert.equal(recoveredVoiceFixture({ voices: [{ key: 'detail', available: true, status: 'cached', audioPath: 'assets/static-skins/audio/cv-test/detail.ogg' }] }).status, 'SKIP');
});
