const fs = require('node:fs');
const path = require('node:path');

// Local evidence only. Never bundle one installation's file availability.
function auditModels(root = process.cwd()) {
    const assets = path.join(root, 'assets');
    const read = name => JSON.parse(fs.readFileSync(path.join(assets, name), 'utf8'));
    if (!fs.existsSync(path.join(assets, 'dock-catalog.json'))) return;
    const models = new Map((fs.existsSync(path.join(assets, 'spine-catalog.json'))
        ? read('spine-catalog.json').models : []).map(model => [model.folder, model]));
    const results = {};
    const catalog = read('dock-catalog.json');
    const bindings = catalog.map(({ shipId, skinId, folder, mode }) =>
        [shipId, skinId, folder, mode, models.get(folder)?.layers]);
    for (const { folder, mode } of catalog) {
        const dir = path.resolve(assets, folder);
        const file = name => {
            const full = path.resolve(dir, name);
            if (!dir.startsWith(assets + path.sep) || !full.startsWith(dir + path.sep)) throw Error('Invalid path');
            return full;
        };
        const exists = name => {
            const stat = fs.statSync(file(name), { throwIfNoEntry: false });
            return stat?.isFile() && stat.size > 0;
        };
        try {
            if (mode === 'spine') {
                const layers = models.get(folder)?.layers ?? [];
                results[folder] = layers.length > 0 && layers.every(layer => {
                    if (!exists(layer.skeleton)) return false;
                    const atlases = layer.atlases?.length ? layer.atlases : [layer.atlas];
                    return atlases.every(atlas => {
                        const text = fs.readFileSync(file(atlas), 'utf8');
                        const pages = text.split(/\r?\n/).map(line => line.trim()).filter(line => /\.(png|webp|jpg)$/i.test(line));
                        return pages.length > 0 && pages.every(page => exists(path.join(path.dirname(atlas), page)));
                    });
                });
            } else {
                const refs = JSON.parse(fs.readFileSync(file(folder + '.model3.json'), 'utf8')).FileReferences;
                const required = [refs.Moc, ...refs.Textures];
                if (refs.Physics) required.push(refs.Physics);
                for (const motion of Object.values(refs.Motions ?? {}).flat()) required.push(motion.File);
                results[folder] = refs.Textures.length > 0 && required.every(exists);
            }
        } catch {
            results[folder] = false;
        }
    }
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.writeFileSync(path.join(root, 'reports/dock-local-models.json'), JSON.stringify({ version: 1, generatedAt: Date.now(), bindings, results }));
    return results;
}
module.exports = auditModels;
if (require.main === module) auditModels();
