const assert = require('node:assert/strict');
const test = require('node:test');

test('Dock state defaults safely for old, malformed and future browser values', async () => {
    const { readDockState } = await import('../dist/viewer/viewer/dock-state.js');
    for (const raw of [null, 'bad', '[]', '{"version":2,"text":"ignored"}']) {
        const state = readDockState(raw, new Map());
        assert.deepEqual(state, {
            text: '', filters: new Map(), unavailable: new Map(), sort: 'default',
            descending: false, panelOpen: false, anchor: null,
        });
    }
});

test('restore only available facet options, keep stale choices and normalize unknown sort', async () => {
    const { readDockState } = await import('../dist/viewer/viewer/dock-state.js');
    const raw = JSON.stringify({
        version: 1, text: 'META', filters: { rarity: ['SR', 'SR', 'Removed', 0], other: ['Possible'] },
        sort: 'retired', descending: true, panelOpen: true, anchor: { shipId: '900457', offset: -14 },
    });
    const state = readDockState(raw, new Map([['rarity', new Set(['SR', 'SSR'])]]));
    assert.deepEqual(state.filters, new Map([['rarity', new Set(['SR'])]]));
    assert.deepEqual(state.unavailable, new Map([['rarity', new Set(['Removed'])], ['other', new Set(['Possible'])]]));
    assert.equal(state.sort, 'default');
    assert.equal(state.descending, false);
    assert.equal(state.panelOpen, true);
    assert.deepEqual(state.anchor, { shipId: '900457', offset: -14 });
    const available = readDockState(raw, new Map([['rarity', new Set(['Removed', 'SR'])]]));
    assert.deepEqual([...available.filters.get('rarity')], ['SR', 'Removed']);
});

test('Dock state bounds text and rejects invalid anchor coordinates', async () => {
    const { readDockState, dockSearchLimit } = await import('../dist/viewer/viewer/dock-state.js');
    const state = readDockState(JSON.stringify({
        version: 1, text: 'a\0'.repeat(1000), sort: 'id', descending: true,
        panelOpen: 'true', anchor: { shipId: '../portrait', offset: 1e9 },
    }), new Map());
    assert.equal(state.text, 'a'.repeat(dockSearchLimit));
    assert.equal(state.sort, 'id');
    assert.equal(state.descending, true);
    assert.equal(state.panelOpen, false);
    assert.equal(state.anchor, null);
});
