const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch, stop } = require('./smoke-user-profile.cjs');

const keys = {
    static: 'skinTransform_aljp_10117_131171_static',
    second: 'skinTransform_aljp_10117_101172_static',
    live: 'skinTransform_aljp_69902_699022_live2d',
    spine: 'skinTransform_aljp_10517_105170_spine',
    dualLive: 'skinTransform_aljp_50301_503011_live2d',
    dualSpine: 'skinTransform_aljp_50301_503011_spine',
    dualStatic: 'skinTransform_aljp_50301_503011_static',
};
const ready = page => page.waitForFunction(() => window.viewerInstance?.unifiedSkinsForShip &&
    document.getElementById('dockMatchCount').textContent.endsWith('/ 916'));
async function select(page, ship, skin) {
    assert.equal(await page.evaluate(([ship, skin]) => window.viewerInstance.selectUnifiedSkin(ship, skin), [ship, skin]), true);
}
async function edit(page, expected) {
    await page.click('#adjustModel', { timeout: 30000 });
    const values = await Promise.all(['X', 'Y', 'Scale'].map(field => page.inputValue('#modelTransform' + field)));
    if (expected) assert.deepEqual(values.map(Number), expected);
}
async function fill(page, values) {
    for (const [index, field] of ['X', 'Y', 'Scale'].entries()) {
        await page.fill('#modelTransform' + field, String(values[index]));
    }
}
const live = page => page.evaluate(() => {
    const viewer = window.viewerInstance;
    const model = viewer.model;
    const base = viewer.baseModelTransform();
    return { x: model.x, y: model.y, scale: model.scale.x, base, width: innerWidth, height: innerHeight };
});
const spine = page => page.evaluate(() => {
    const { camera } = window.viewerInstance.spinePainting.renderer;
    return { x: camera.position.x, y: camera.position.y, zoom: camera.zoom,
        width: camera.viewportWidth, height: camera.viewportHeight };
});
const staticMatrix = page => page.evaluate(() => {
    const matrix = new DOMMatrix(getComputedStyle(document.getElementById('staticViewerPainting')).transform);
    return [matrix.e, matrix.f, matrix.a];
});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} ≈ ${expected}`);
const assertLive = (scene, x, y, scale) => {
    close(scene.x, scene.base.x + x * scene.width);
    close(scene.y, scene.base.y + y * scene.height);
    close(scene.scale, scene.base.scale * scale);
};
const saved = page => page.waitForFunction(() => document.getElementById('profileStatus').textContent === 'Local profile · saved');
const assertStatic = async (page, x, y, scale) => {
    const actual = await staticMatrix(page);
    [x, y, scale * 1.08].forEach((value, i) => close(actual[i], value));
};
const findHead = page => page.evaluate(() => {
    const controller = window.viewerInstance.nagamiController;
    const bounds = controller.drawableBounds('TouchHead');
    for (const x of [0.5, 0.25, 0.75]) for (const y of [0.5, 0.25, 0.75]) {
        const point = [bounds.x + bounds.width * x, bounds.y + bounds.height * y];
        const target = document.elementFromPoint(...point);
        if (target && !target.closest('#sidebar, #skinRail') && controller.hitTouchPart(...point) === 'TouchHead') return point;
    }
    throw new Error('No visible transformed TouchHead point: ' + JSON.stringify(bounds));
});

async function main() {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'alr110-transform-smoke-'));
    const profilePath = path.join(directory, 'profile.json');
    const profile = async () => JSON.parse(await fs.readFile(profilePath, 'utf8'));
    const wide = { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 };
    const errors = [];
    let browser, launcher;
    try {
        await fs.writeFile(profilePath, JSON.stringify({
            schemaVersion: 1, revision: randomUUID().replaceAll('-', ''), legacyImportBlocked: false,
            preferences: { voiceVolume: '0', favoriteSkins: '["napoli_dreamy_night"]',
                viewerDefaultSkin_10117: '131171', spineAnimationEnabled_105170: 'true',
                modelSizePct_nabulesi_3: '90', modelOffsetX_nabulesi_3: '12', modelOffsetY_nabulesi_3: '-8',
                modelX: '42', modelY: '-13' },
        }));
        launcher = await launch(directory);
        const oldPort = launcher.url;
        browser = await chromium.launch({ channel: 'msedge', args: ['--allow-file-access-from-files'] });
        const page = await browser.newPage(wide);
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(launcher.url);
        await ready(page);
        await page.fill('#dockSearch', '10117');
        await page.click('#dockGrid .dock-card[data-ship-id="10117"]');
        await page.locator('#staticViewerPainting').evaluate(img => img.decode());
        await assertStatic(page, 0, 0, 1);
        await edit(page, [0, 0, 100]);
        await page.mouse.move(900, 600);
        await page.mouse.down();
        await page.mouse.move(1156, 744, { steps: 4 });
        await page.mouse.up();
        await page.mouse.wheel(0, -100);
        await page.waitForFunction(() => Number(document.getElementById('modelTransformScale').value) > 100);
        await assertStatic(page, 256, 144, Number(await page.inputValue('#modelTransformScale')) / 100);
        await page.click('#modelTransformCancel');
        await assertStatic(page, 0, 0, 1);
        assert.equal((await profile()).preferences[keys.static], undefined);

        await edit(page);
        await fill(page, [12, -15, 125]);
        await page.fill('#modelTransformScale', '-2');
        assert.equal(await page.locator('#modelTransformSave').isDisabled(), true);
        await assertStatic(page, 307.2, -216, 1.25);
        await page.fill('#modelTransformScale', '125');
        await page.click('#modelTransformSave');
        await saved(page);
        await page.setViewportSize({ width: 1200, height: 800 });
        await assertStatic(page, 144, -120, 1.25);
        await edit(page, [12, -15, 125]);
        await page.click('#modelTransformCenter');
        await assertStatic(page, 0, 0, 1.25);
        await page.click('#modelTransformReset');
        await assertStatic(page, 0, 0, 1);
        await page.keyboard.press('Escape');
        await assertStatic(page, 144, -120, 1.25);
        await edit(page);
        await fill(page, [200, 200, 500]);
        await select(page, '10117', '101172');
        await edit(page, [0, 0, 100]);
        await fill(page, [-10, 5, 85]);
        await page.click('#modelTransformSave');
        await saved(page);
        await edit(page);
        await fill(page, [30, 50, 200]);
        await page.click('#dockBackBtn');
        assert.equal(await page.inputValue('#dockSearch'), '10117');
        await select(page, '10117', '101172');
        await edit(page, [-10, 5, 85]);
        await page.click('#modelTransformCancel');

        await page.setViewportSize(wide.viewport);
        await select(page, '69902', '699022');
        await page.waitForFunction(() => window.viewerInstance?.nagamiController && window.viewerInstance.model);
        const baseline = await live(page);
        assert.equal(baseline.base.pct, 90);
        await edit(page, [0, 0, 100]);
        await fill(page, [8, 5, 85]);
        assertLive(await live(page), 0.08, 0.05, 0.85);
        await page.click('#modelTransformCenter');
        const centered = await live(page);
        close(centered.x, centered.width / 2);
        close(centered.y, centered.height / 2);
        await fill(page, [8, 5, 85]);
        // Use the real Cubism hit test to find an interior point of the transformed drawable.
        await page.evaluate(() => {
            const viewer = window.viewerInstance;
            window.touchRequests = [];
            const start = viewer.startAnimation.bind(viewer);
            viewer.startAnimation = function (action, ...args) {
                if (/^touch_/i.test(action)) window.touchRequests.push(action);
                return start(action, ...args);
            };
        });
        await page.mouse.click(...await findHead(page));
        assert.deepEqual(await page.evaluate(() => window.touchRequests), []);
        await page.click('#modelTransformSave');
        await saved(page);
        await page.mouse.click(...await findHead(page));
        assert.deepEqual(await page.evaluate(() => window.touchRequests), ['touch_head']);
        await page.setViewportSize({ width: 1350, height: 850 });
        assertLive(await live(page), 0.08, 0.05, 0.85);

        await select(page, '900351', '900351');
        await edit(page, [0, 0, 100]);
        const initialCamera = await spine(page);
        assert.equal(initialCamera.width, 2025);
        await fill(page, [-13, 14, 110]);
        const adjustedCamera = await spine(page);
        close(adjustedCamera.zoom, initialCamera.zoom / 1.1);
        close(adjustedCamera.x, initialCamera.x + 0.13 * initialCamera.width * adjustedCamera.zoom);
        close(adjustedCamera.y, initialCamera.y + 0.14 * initialCamera.height * adjustedCamera.zoom);
        await page.click('#modelTransformSave');
        await saved(page);

        await select(page, '50301', '503012');
        await page.selectOption('#dualFormModeSelect', 'live2d');
        await edit(page, [0, 0, 100]);
        await fill(page, [5, 6, 70]);
        await page.click('#modelTransformSave');
        await saved(page);
        await edit(page);
        await fill(page, [90, 90, 400]);
        await page.selectOption('#dualFormModeSelect', 'spine');
        await edit(page, [0, 0, 100]);
        await fill(page, [-5, -6, 115]);
        await page.click('#modelTransformSave');
        await saved(page);
        await page.selectOption('#dualFormModeSelect', 'static');
        await edit(page, [0, 0, 100]);
        await fill(page, [7, 4, 105]);
        await page.click('#modelTransformSave');
        await saved(page);
        await page.selectOption('#dualFormModeSelect', 'live2d');
        await edit(page, [5, 6, 70]);
        await page.click('#modelTransformCancel');
        await page.reload();
        await ready(page);
        assert.equal(await page.inputValue('#dockSearch'), '10117');
        await page.close();
        await stop(launcher);

        launcher = await launch(directory);
        assert.notEqual(launcher.url, oldPort);
        const restarted = await browser.newPage({ viewport: { width: 1540, height: 900 }, deviceScaleFactor: 2 });
        restarted.on('pageerror', error => errors.push(error.message));
        await restarted.goto(launcher.url);
        await ready(restarted);
        await select(restarted, '10117', '131171');
        await edit(restarted, [12, -15, 125]);
        await restarted.click('#modelTransformReset');
        await restarted.click('#modelTransformSave');
        await saved(restarted);
        await assertStatic(restarted, 0, 0, 1);
        await select(restarted, '10117', '101172');
        await edit(restarted, [-10, 5, 85]);
        await restarted.click('#modelTransformCancel');
        await select(restarted, '10517', '105170');
        await edit(restarted, [-13, 14, 110]);
        assert.equal((await spine(restarted)).width, 3080);
        await restarted.click('#modelTransformCancel');
        await select(restarted, '69902', '699022');
        await edit(restarted, [8, 5, 85]);
        assertLive(await live(restarted), 0.08, 0.05, 0.85);
        await select(restarted, '50301', '503012');
        await edit(restarted, [5, 6, 70]);
        await restarted.selectOption('#dualFormModeSelect', 'spine');
        await edit(restarted, [-5, -6, 115]);
        await fill(restarted, [100, 100, 100]);
        await restarted.locator('.spine-painting-canvas').dispatchEvent('webglcontextlost', { cancelable: true });
        await edit(restarted, [7, 4, 105]);
        await restarted.click('#modelTransformCancel');
        await restarted.selectOption('#dualFormModeSelect', 'static');
        await restarted.selectOption('#dualFormModeSelect', 'spine');
        await edit(restarted, [-5, -6, 115]);
        await restarted.click('#modelTransformCancel');
        const values = (await profile()).preferences;
        assert.equal(values[keys.static], null);
        for (const name of ['second', 'live', 'spine', 'dualLive', 'dualSpine', 'dualStatic']) assert.ok(values[keys[name]], name);
        assert.equal(values.favoriteSkins, '["napoli_dreamy_night"]');
        assert.equal(values.viewerDefaultSkin_10117, '131171');
        assert.equal(values.modelX, '42');
        assert.equal(values.modelY, '-13');
        assert.equal(values.modelSizePct_nabulesi_3, '90');

        const file = await browser.newPage({ viewport: { width: 960, height: 720 } });
        file.on('pageerror', error => errors.push(error.message));
        await file.goto(pathToFileURL(path.resolve('index.html')).href);
        await ready(file);
        await select(file, '10117', '131171');
        await edit(file, [0, 0, 100]);
        await fill(file, [20, 10, 150]);
        await file.click('#modelTransformSave');
        await file.reload();
        await ready(file);
        await select(file, '10117', '131171');
        await edit(file, [20, 10, 150]);
        await file.click('#modelTransformCancel');
        await assertStatic(file, 192, 72, 1.5);
        await file.evaluate(key => localStorage.setItem(key, '{"version":1,"x":1e400,"y":0,"scale":-2}'), keys.static);
        await select(file, '10117', '131171');
        await assertStatic(file, 0, 0, 1);
        assert.deepEqual(errors, []);
        console.log('Transform smoke passed for Static, Live2D Touch, Spine, DualForm, resize, DPR, profile restart and file URLs.');
    } finally {
        await browser?.close();
        await stop(launcher);
        await fs.rm(directory, { recursive: true, force: true });
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
