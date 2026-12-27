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
    async function open(url) {
        const page = await browser.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(url);
        await page.waitForFunction(() => window.viewerInstance?.unifiedSkinsForShip &&
            document.getElementById('dockMatchCount')?.textContent?.endsWith('/ 916'));
        return page;
    }
    const saved = page => page.waitForFunction(() =>
        document.getElementById('profileStatus').textContent === 'Local profile · saved');

    try {
        browser = await chromium.launch({ channel: 'msedge' });
        launcher = await launch(directory);
        const first = await open(launcher.url);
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
        const importLegacy = async () => {
            const reloaded = first.waitForEvent('domcontentloaded');
            await first.locator('#profileImportFile').setInputFiles({
                name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
            });
            await reloaded;
            await first.waitForFunction(() => window.viewerInstance && document.getElementById('profileStatus')
                .textContent.startsWith('Import complete'));
        };
        await importLegacy();
        await first.evaluate(() => window.viewerInstance.dockPortraitResolution('20210'));
        await saved(first);
        const imported = await read();
        assert.equal(imported.preferences.dockPortrait_20210, null);
        assert.equal(imported.preferences.viewerDefaultSkin_20210, null);
        assert.equal(imported.preferences.spineAnimationEnabled_202102, 'false');
        assert.equal(imported.preferences.dockDensity, 'large');
        await importLegacy();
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
        assert.deepEqual(errors, []);
        console.log('Edge profile smoke passed: import, tombstones, conflict, fresh context and launcher port.');
    } finally {
        if (browser) await browser.close();
        await stop(launcher);
        await fs.rm(directory, { recursive: true, force: true });
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
