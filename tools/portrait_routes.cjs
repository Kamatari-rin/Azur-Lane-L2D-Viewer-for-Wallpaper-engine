// Exercise Viewer selection for a fresh profile and each possible preference, without touching browser storage.
const fs = require('node:fs');
const { installCatalogMethods } = require('../dist/viewer/viewer/catalog.js');
const { createRuntimeRepository } = require('../dist/viewer/viewer/domain-repository.js');

const { catalog, dock, spine } = JSON.parse(fs.readFileSync(0, 'utf8'));
const { repository, inputDiagnostics } = createRuntimeRepository(catalog, dock, spine);
if (inputDiagnostics.length) throw Error(inputDiagnostics.join('\n'));
class Probe {}
installCatalogMethods(Probe);
const viewer = Object.assign(new Probe(), {
    domainRepository: repository, staticSkinCatalog: catalog.ships, dockCatalog: dock,
    unifiedSkinCache: new Map(),
});
let preference = null;
global.localStorage = { getItem: key => key.startsWith('dockPortrait_') ? preference : null };
const rows = [];
for (const ship of repository.ships) {
    const shipId = String(ship.id);
    preference = null;
    const base = viewer.dockPortraitResolution(shipId);
    const skins = viewer.unifiedSkinsForShip(shipId);
    for (const skin of ship.skins) {
        const skinId = String(skin.skinId);
        preference = skinId;
        const selected = viewer.dockPortraitResolution(shipId);
        const row = skins.find(s => s.skinId === selected.skinId);
        rows.push({ shipId, skinId, mode: row?.mode, defaultId: base.skinId,
            projectedId: selected.skinId, paths: selected.paths });
    }
}
process.stdout.write(JSON.stringify(rows));
