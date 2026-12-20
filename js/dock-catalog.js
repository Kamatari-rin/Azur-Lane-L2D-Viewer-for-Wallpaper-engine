(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DockCatalog = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function groupByShip(catalog) {
        const groups = new Map();
        for (const item of Array.isArray(catalog) ? catalog : []) {
            if (!item || item.shipId === undefined || item.shipId === null || String(item.shipId) === '' ||
                typeof item.folder !== 'string' || !item.folder ||
                typeof item.displayName !== 'string' || !item.displayName) continue;
            const id = String(item.shipId);
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push(item);
        }
        return groups;
    }

    function skinsForShip(catalog, shipId) {
        return (groupByShip(catalog).get(String(shipId)) || []).slice();
    }

    function getPreference(storage, key, fallback, allowedFolders) {
        const value = storage.getItem(key);
        return allowedFolders.includes(value) ? value : fallback;
    }

    function setPreference(storage, key, folder) {
        storage.setItem(key, folder);
        return folder;
    }

    function portraitCandidates(folder) {
        return ['png', 'webp', 'jpg', 'jpeg'].map(extension => 'assets/' + folder + '/icon.' + extension);
    }

    return { groupByShip, skinsForShip, getPreference, setPreference, portraitCandidates };
});
