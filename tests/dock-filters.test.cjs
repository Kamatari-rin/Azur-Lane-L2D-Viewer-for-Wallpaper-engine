const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const audit = require('../tools/dock-local-models.cjs');
const { createDockQuery } = require('../dist/domain/dock-search.js');
const facts = require('../src/viewer/dock-facets.json');

const entries = [
    { shipId: '23', jp: 'カ', en: 'B', rarity: 5, faction: 2, hull: 3, category: 'Research', count: 4 },
    { shipId: '4', jp: 'ア', en: 'A', rarity: 5, faction: 1, hull: 3, category: 'META', count: 2 },
    { shipId: '8', jp: 'イ', rarity: 6, faction: 2, hull: 1, category: 'Research', count: 1 },
    { shipId: '1', jp: 'ウ', category: 'Special', count: 1 },
].map(r => ({
    ...r, names: [r.jp, r.en], skinIds: [r.shipId + '0'], favorite: r.shipId === '23',
    preferred: false, types: ['Dynamic', 'Live2D'], local: ['Dynamic'],
}));
const query = createDockQuery(entries);
function ids(sort = 'default', descending = false, choices = {}, text = '') {
    const filters = new Map(Object.entries(choices).map(([k, v]) => [k, new Set(v)]));
    const { ordered, matches } = query({ sort, descending, filters, text });
    return ordered.map(x => x.row.shipId).filter(id => matches.has(id));
}
test('OR within each facet, AND with other facets and exact skin search', () => {
    const choices = { rarity: ['PR', 'DR'], category: ['Research'], types: ['Live2D'], local: ['Dynamic'] };
    assert.deepEqual(ids('id', false, choices), ['8', '23']);
    assert.deepEqual(ids('id', false, { ...choices, hull: ['3'] }, '２３０'), ['23']);
    assert.deepEqual(ids('id', false, { ...choices, local: ['Live2D'] }), []);
    assert.deepEqual(ids('id', false, { favorite: ['Yes'] }), ['23']);
    assert.deepEqual(ids('id', false, { faction: ['Unknown'] }), ['1']);
    assert.deepEqual(ids(), ['23', '4', '8', '1']);
});
test('research rarities are exclusive and META remains a category', () => {
    for (const [value, expected] of [['SSR', ['4']], ['PR', ['23']], ['DR', ['8']], ['UR', []], ['Unknown', ['1']]]) {
        assert.deepEqual(ids('default', false, { rarity: [value] }), expected);
    }
    assert.deepEqual(ids('default', false, { category: ['META'], rarity: ['SSR'] }), ['4']);
});
test('ties retain catalog order in either direction and unknowns stay last', () => {
    assert.deepEqual(ids('rarity', true), ['8', '23', '4', '1']);
    assert.deepEqual(ids('rarity'), ['23', '4', '8', '1']);
    assert.deepEqual(ids('en', true), ['23', '4', '8', '1']);
    assert.deepEqual(ids('en'), ['4', '23', '8', '1']);
    assert.deepEqual(ids('jp'), ['4', '8', '1', '23']);
    assert.deepEqual(ids('count'), ['8', '1', '4', '23']);
    assert.deepEqual(ids('faction'), ['4', '23', '8', '1']);
    assert.deepEqual(ids('hull'), ['8', '23', '4', '1']);
    assert.deepEqual(ids('default', true), ['1', '8', '4', '23']);
});
test('all handbook categories and distinct research/META tiers are accounted for', () => {
    const rows = Object.values(facts);
    const count = (category, rarity) => rows.filter(r => r.category === category && (!rarity || r.rarity === rarity)).length;
    assert.equal(rows.length, 916);
    assert.equal(count('Ordinary'), 704);
    assert.equal(count('Collaboration'), 93);
    assert.equal(count('Research', 5), 32);
    assert.equal(count('Research', 6), 15);
    assert.equal(count('META', 4), 32);
    assert.equal(count('META', 5), 37);
    assert.equal(count('Special'), 3);
    assert.equal(rows.filter(r => r.faction && r.hull && r.rarity).length, 913);
    assert.equal(rows.filter(r => r.pair).length, 7);
    assert.equal(facts['39906'].pair, undefined);
});
test('file audit rejects missing Cubism and Spine resources despite catalog mappings', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-models-'));
    const write = (name, data) => fs.writeFileSync(path.join(root, 'assets', name), typeof data === 'string' ? data : JSON.stringify(data));
    try {
        fs.mkdirSync(path.join(root, 'assets', 'a'), { recursive: true });
        write('dock-catalog.json', [{ folder: 'a' }, { folder: 'b', mode: 'spine' }]);
        write('spine-catalog.json', { models: [{ folder: 'b', layers: [{ skeleton: 's', atlas: 't' }] }] });
        write('a/a.model3.json', { FileReferences: { Moc: 'm', Textures: ['tex'] } });
        write('a/m', 'm');
        fs.mkdirSync(path.join(root, 'assets', 'b'));
        write('b/s', 's');
        write('b/t', 'atlas.png\nsize: 1,1');
        assert.deepEqual(audit(root), { a: false, b: false });
        write('a/tex', 'texture');
        write('b/atlas.png', 'texture');
        assert.deepEqual(audit(root), { a: true, b: true });
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});
