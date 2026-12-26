// Run the actual Viewer selector without a browser, playback or report writes.
const fs = require('node:fs');
const { auditVoiceRouting, inspectFile } = require('./voice-routing-audit.cjs');
const domain = require('../dist/domain/index.js');

function inspect({ root, ships, dock, models, actions }) {
    const { installAudioMethods } = require('../dist/viewer/viewer/audio.js');
    class Probe {}
    installAudioMethods(Probe);
    global.document = { getElementById: () => null };
    const catalog = { ships };
    const repository = domain.createShipSkinRepository({
        staticShips: domain.adaptStaticSkinCatalog(catalog),
        dockSkins: domain.adaptDockCatalog(dock),
        spineMappings: domain.adaptSpineCatalog({ models }),
    });
    const report = auditVoiceRouting(repository, catalog, dock, root);
    return report.skins.filter(row => Object.hasOwn(actions, row.skinId)).map(row => {
        const probe = Object.assign(new Probe(), {
            currentViewerShipId: row.shipId, currentUnifiedSkinId: row.skinId,
            currentCharFolder: row.package.folder, staticSkinCatalog: ships,
            voiceIndex: Object.fromEntries(row.package.actions.map(item => [item.action, item.cue])),
            voiceVolume: 1, stopCurrentAudio() {}, clearQuotePlayback() {},
        });
        const keys = new Set([...actions[row.skinId], ...row.package.actions.map(item => item.action),
            ...row.staticFallback.actions.map(item => item.action)]);
        row.effective = {};
        for (const action of [...keys].sort()) {
            let route = null;
            probe.playAudioSource = (url, card, failure, text, context) => {
                const path = url.slice(2);
                const sourceSkinId = context?.skinId || row.skinId;
                route = { path, sourceSkinId, inherited: sourceSkinId !== row.skinId,
                    source: context ? 'static' : 'package', file: inspectFile(root, path).status };
            };
            probe.playActionVoice(action, {});
            row.effective[action] = route;
        }
        return row;
    });
}

const rows = inspect(JSON.parse(fs.readFileSync(0, 'utf8')));
process.stdout.write(JSON.stringify(rows));
