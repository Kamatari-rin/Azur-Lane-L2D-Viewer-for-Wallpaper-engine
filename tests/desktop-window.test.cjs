const assert = require('node:assert/strict');
const test = require('node:test');

test('Desktop window layout validates dimensions and state', async () => {
    const { parseDesktopWindow } = await import('../dist/viewer/viewer/desktop-host.js');
    const layout = { version: 1, width: 1150, height: 750, state: 'fullscreen' };
    assert.deepEqual(parseDesktopWindow(layout), layout);
    for (const invalid of [null, [], {}, { ...layout, version: 2 }, { ...layout, state: 'minimized' },
        { ...layout, width: 319 }, { ...layout, height: 8193 }, { ...layout, width: 900.5 },
        { ...layout, height: Infinity }, { ...layout, width: '1150' }, { ...layout, extra: true }]) {
        assert.equal(parseDesktopWindow(invalid), null);
    }
});
