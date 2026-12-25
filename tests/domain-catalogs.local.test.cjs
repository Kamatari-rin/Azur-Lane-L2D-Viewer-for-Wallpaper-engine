const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const {
    adaptDockCatalog,
    adaptSpineCatalog,
    adaptStaticSkinCatalog,
    createShipSkinRepository,
} = require('../dist/domain/index.js');

test('optional local catalogs adapt read-only when assets are available', t => {
    const paths = [
        'assets/static-skin-catalog.json',
        'assets/dock-catalog.json',
        'assets/spine-catalog.json',
    ];
    if (!paths.every(fs.existsSync)) {
        t.skip('local ignored assets/ catalogs are unavailable');
        return;
    }

    const before = paths.map(path => fs.readFileSync(path));
    const staticCatalog = JSON.parse(before[0].toString('utf8'));
    const dockCatalog = JSON.parse(before[1].toString('utf8'));
    const spineCatalog = JSON.parse(before[2].toString('utf8'));
    const staticShips = adaptStaticSkinCatalog({ ...staticCatalog, futureField: true });
    const dockRows = adaptDockCatalog(dockCatalog.map(row => ({ ...row, futureField: true })));
    const spineRows = adaptSpineCatalog(spineCatalog);
    const repository = createShipSkinRepository({ staticShips, dockSkins: dockRows, spineMappings: spineRows });

    assert.equal(staticShips.length, staticCatalog.ships.length);
    assert.equal(dockRows.length, dockCatalog.length);
    assert.equal(dockRows[0].resources[0].sourceIds.folder, dockCatalog[0].folder);
    assert.ok(spineRows.length >= spineCatalog.models.length);
    assert.ok(spineRows.some(row => row.prefab !== row.sourcePrefab));
    assert.ok(repository.ships.length >= staticCatalog.ships.length);
    assert.ok(repository.ships.every(ship => Object.isFrozen(ship.skins)));
    assert.deepEqual(before, paths.map(path => fs.readFileSync(path)));
});
