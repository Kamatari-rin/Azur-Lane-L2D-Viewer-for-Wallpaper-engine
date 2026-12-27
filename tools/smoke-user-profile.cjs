const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function launch(directory) {
    const child = spawn(process.env.PYTHON || 'python', [
        '-u', 'run_local.py', '--no-open', '--profile-dir', directory,
    ]);
    const url = await new Promise((resolve, reject) => {
        let output = '';
        const timer = setTimeout(() => { child.kill(); reject(new Error('Launcher timed out')); }, 15000);
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', code => { clearTimeout(timer); reject(new Error('Launcher exit ' + code + ': ' + output)); });
        child.stdout.on('data', data => {
            output += data.toString();
            const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
            if (match) { clearTimeout(timer); resolve(match[0]); }
        });
    });
    return { child, url };
}

async function stop(launcher) {
    if (!launcher || launcher.child.exitCode !== null || launcher.child.signalCode !== null) return;
    await new Promise(resolve => {
        launcher.child.once('exit', resolve);
        launcher.child.kill();
    });
}

async function main() {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'viewer-profile-smoke-'));
    const read = async () => JSON.parse(await fs.readFile(path.join(directory, 'profile.json'), 'utf8'));
    let browser, launcher;
    const errors = [];
    async function open(url, prepare) {
        const page = await browser.newPage();
        page.on('pageerror', error => errors.push(error.message));
        if (prepare) await prepare(page);
        await page.goto(url);
        await ready(page);
        return page;
    }
    const ready = page => page.waitForFunction(() => window.viewerInstance?.unifiedSkinsForShip &&
        document.getElementById('dockMatchCount')?.textContent?.endsWith('/ 916'));
    const statusIncludes = (page, message) => page.waitForFunction(text =>
        document.getElementById('profileStatus').textContent.includes(text), message);
    const saved = page => page.waitForFunction(() =>
        document.getElementById('profileStatus').textContent === 'Local profile · saved');

    try {
        browser = await chromium.launch({ channel: 'msedge' });
        launcher = await launch(directory);
        const first = await open(launcher.url, async page => {
            await page.addInitScript(() => localStorage.setItem('voiceVolume', '0'));
            page.once('dialog', async dialog => {
                assert.match(dialog.message(), /Import 1 missing settings from this browser origin/);
                await dialog.accept();
            });
        });
        assert.equal((await read()).preferences.voiceVolume, '0');
        assert.equal(await first.evaluate(() => localStorage.getItem('voiceVolume')), '0');
        const stale = await open(launcher.url);
        await first.click('[data-dock-density="large"]');
        await saved(first);
        await stale.click('[data-dock-density="medium"]');
        await stale.waitForFunction(() => document.getElementById('profileStatus').textContent.includes('changed elsewhere'));
        assert.equal((await read()).preferences.dockDensity, 'large');

        await first.evaluate(() => window.viewerInstance.setDockPortraitSkin('20210', null));
        await saved(first);
        const legacy = {
            schemaVersion: 1,
            preferences: {
                voiceVolume: '0',
                dockDensity: 'compact',
                viewerDefaultSkin_900457: '900457',
                viewerDefaultSkin_777777: '7777771',
                dockPortrait_900457: '900457',
                dockPortrait_20210: '202102',
                spineAnimationEnabled_900457: 'false',
                dualFormMode_50301_503012: 'spine',
                manualQaReports: '[{"id":"synthetic","description":"Example"}]',
            },
        };
        first.on('dialog', dialog => dialog.accept());
        const importLegacy = async page => {
            const reloaded = page.waitForEvent('domcontentloaded');
            await page.locator('#profileImportFile').setInputFiles({
                name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
            });
            await reloaded;
            await page.waitForFunction(() => window.viewerInstance && document.getElementById('profileStatus')
                .textContent.startsWith('Import complete'));
        };
        await importLegacy(first);
        await first.evaluate(() => window.viewerInstance.dockPortraitResolution('20210'));
        await saved(first);
        const imported = await read();
        assert.equal(imported.preferences.dockPortrait_20210, null);
        assert.equal(imported.preferences.viewerDefaultSkin_20210, null);
        assert.equal(imported.preferences.spineAnimationEnabled_202102, 'false');
        assert.equal(imported.preferences.dockDensity, 'large');
        await importLegacy(first);
        assert.equal((await read()).revision, imported.revision);
        await first.close();
        await stale.close();
        const previousUrl = launcher.url;
        await stop(launcher);
        launcher = await launch(directory);
        assert.notEqual(launcher.url, previousUrl);
        const restarted = await open(launcher.url);
        assert.equal(await restarted.getAttribute('#dockView', 'data-density'), 'large');
        assert.deepEqual(await restarted.evaluate(() => [
            window.viewerInstance.voiceVolume,
            window.viewerInstance.dualFormModeForSkin('50301', '503012'),
            window.viewerInstance.qaReports()[0].id,
            localStorage.getItem('dockDensity'),
        ]), [0, 'spine', 'synthetic', null]);
        const catalogChange = await restarted.evaluate(() => {
            const viewer = window.viewerInstance;
            return [viewer.preferredSkin('777777', [])?.skinId ?? null,
                viewer.preferredSkin('777777', [{ skinId: '7777771' }])?.skinId];
        });
        assert.deepEqual(catalogChange, [null, '7777771']);
        assert.equal((await read()).preferences.viewerDefaultSkin_777777, '7777771');
        assert.equal((await read()).revision, imported.revision);
        const endpoint = '**/api/viewer-profile';
        const paused = await browser.newPage();
        paused.on('pageerror', error => errors.push(error.message));
        await paused.route(endpoint, route => route.fulfill({ status: 503 }));
        await paused.goto(launcher.url);
        await paused.locator('#profileUnavailable[open]').waitFor();
        assert.equal(await paused.evaluate(() => !!window.viewerInstance), false);
        await paused.keyboard.press('Escape');
        await paused.locator('#profileUnavailable[open]').waitFor();
        await paused.unroute(endpoint);
        await paused.click('#profileOpenRetry');
        await ready(paused);
        assert.equal(await paused.getAttribute('#dockView', 'data-density'), 'large');
        await paused.close();

        const dropReply = async page => {
            let committed;
            const routeHandler = async route => {
                const payload = route.request().postDataJSON();
                if (!committed && payload.operation !== 'open') {
                    const response = await route.fetch();
                    assert.equal(response.status(), 200);
                    committed = (await response.json()).profile.revision;
                    await route.abort('failed');
                } else await route.continue();
            };
            await page.route(endpoint, routeHandler);
            return async () => {
                await statusIncludes(page, 'Save not confirmed');
                await page.unroute(endpoint, routeHandler);
                assert.ok(committed);
                return committed;
            };
        };
        let lost = await dropReply(restarted);
        await restarted.click('[data-dock-density="compact"]');
        const committed = await lost();
        await restarted.locator('#profileRetry').evaluate(button => button.click());
        await saved(restarted);
        assert.equal((await read()).revision, committed);
        assert.equal((await read()).preferences.dockDensity, 'compact');

        lost = await dropReply(restarted);
        await restarted.click('[data-dock-density="medium"]');
        await lost();
        const other = await open(launcher.url);
        await other.click('[data-dock-density="large"]');
        await saved(other);
        const competingRevision = (await read()).revision;
        await restarted.locator('#profileRetry').evaluate(button => button.click());
        await statusIncludes(restarted, 'Profile changed elsewhere');
        assert.equal((await read()).revision, competingRevision);
        assert.equal((await read()).preferences.dockDensity, 'large');
        await restarted.close();

        await other.evaluate(() => localStorage.setItem('voiceVolume', '0.6'));
        other.on('dialog', async dialog => {
            assert.doesNotMatch(dialog.message(), /from this browser origin/);
            await dialog.accept();
        });
        const resetReload = other.waitForEvent('domcontentloaded');
        await other.locator('#resetAllSettings').evaluate(button => button.click());
        await resetReload;
        await ready(other);
        const reset = await read();
        assert.equal(reset.legacyImportBlocked, true);
        await importLegacy(other);
        assert.equal((await read()).revision, reset.revision);
        assert.deepEqual((await read()).preferences, {});
        assert.equal(await other.evaluate(() => localStorage.getItem('voiceVolume')), '0.6');
        await other.click('[data-dock-density="large"]');
        await saved(other);
        await other.click('[data-dock-density="medium"]');
        await saved(other);
        await other.close();

        await fs.writeFile(path.join(directory, 'profile.json'), 'simulated partial write');
        const recovered = await open(launcher.url);
        await statusIncludes(recovered, 'recovered from the previous revision');
        const repaired = await read();
        assert.equal(repaired.legacyImportBlocked, true);
        assert.equal(repaired.preferences.dockDensity, 'large');
        assert.ok((await fs.readdir(directory)).some(name => name.startsWith('profile.damaged-')));
        assert.deepEqual(errors, []);
        console.log('Edge profile smoke passed: same-origin offer, blocked startup, response replay, conflicts, reset and recovery.');
    } finally {
        if (browser) await browser.close();
        await stop(launcher);
        await fs.rm(directory, { recursive: true, force: true });
    }
}
module.exports = { launch, stop };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
