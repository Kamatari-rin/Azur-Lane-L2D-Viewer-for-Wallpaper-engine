const test = require('node:test');
const assert = require('node:assert/strict');
const { createDockSearch, normalizeDockText } = require('../dist/domain/dock-search.js');
const metadata = require('../src/viewer/dock-search-data.json');

const search = createDockSearch([
    { shipId: '10517', names: ['ニュージャージー', 'New Jersey'], skinIds: ['105170', '105174'] },
    { shipId: '50301', names: ['建武', 'Chien Wu'], skinIds: ['503011', '503012'] },
    { shipId: '990001', names: ['小悪魔inバスタブ', undefined], skinIds: ['9900011'] },
]);

test('Dock names support partial matching, kana width, case, and whitespace', () => {
    assert.equal(normalizeDockText('  Ｎew　 JER\tsey '), 'newjersey');
    for (const q of ['ﾆｭｰｼﾞｬ', 'ニュー ジャー', 'wjer', 'ＪＥＲＳＥＹ']) assert.deepEqual(search(q), ['10517']);
    assert.deepEqual(search('INバス'), ['990001']);
    assert.deepEqual(search('undefined'), []);
    assert.deepEqual(search('　 '), ['10517', '50301', '990001']);
});

test('Ship and source Skin IDs are exact after normalization, including both DualForm sides', () => {
    for (const q of ['50301', '５０３０１１', '503012']) assert.deepEqual(search(q), ['50301']);
    for (const q of ['5030', '050301', '5030110', '900330', '900001', '.*']) assert.deepEqual(search(q), []);
    assert.deepEqual(search('105174'), ['10517']);
});

test('matching multiple fields returns each ship once, in Dock order', () => {
    const find = createDockSearch(['9', '2'].map(shipId => ({
        shipId, names: ['same', 'SAME'], skinIds: ['20', '20'],
    })));
    assert.deepEqual(find('same'), ['9', '2']);
    assert.deepEqual(find('20'), ['9', '2']);
});

test('offline metadata resolves every supplied EN name and JP skin without template guesses', () => {
    const find = createDockSearch(Object.entries(metadata).map(([shipId, row]) => ({
        shipId, names: [row.en], skinIds: row.skins,
    })));
    for (const [id, row] of Object.entries(metadata)) {
        if (row.en) assert.ok(find(row.en).includes(id), id);
        for (const key of row.skins) assert.ok(find(key).includes(id), key);
    }
    assert.deepEqual(find('102139'), ['10213']);
    assert.deepEqual(find('101121'), []); // Full Dock template ID, no such JP skin.
    assert.equal(metadata['1030001'].en, '');
});
