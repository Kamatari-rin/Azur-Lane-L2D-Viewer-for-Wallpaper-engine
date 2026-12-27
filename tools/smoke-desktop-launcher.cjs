const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');
const { regressionScenarios, viewMetrics } = require('./smoke-regression-scenarios.cjs');

const root = path.resolve(__dirname, '..');
const executable = path.join('desktop', 'bin', 'app', 'NagamiViewer.exe');
const fixture = { schemaVersion: 1, revision: randomUUID().replaceAll('-', ''), legacyImportBlocked: true,
    preferences: { favoriteSkins: '["napoli_dreamy_night"]', viewerDefaultSkin_10117: '131171',
        spineAnimationEnabled_105170: 'true', voiceVolume: '0.2' } };
const transformKey = 'skinTransform_aljp_10117_131171_static';
const exists = async pid => {
    try { process.kill(pid, 0); return true; } catch (error) {
        if (error.code !== 'ESRCH') throw error;
        return false;
    }
};

async function until(check, description, timeout = 15000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = await check();
        if (result) return result;
        await delay(50);
    }
    throw new Error('Timed out waiting for ' + description);
}

async function listen() {
    const server = net.createServer(socket => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
}

async function installAt(directory) {
    await fs.mkdir(directory);
    for (const folder of ['assets', 'lib', 'css', 'js']) {
        await fs.symlink(path.join(root, folder), path.join(directory, folder), 'junction');
    }
    await fs.cp(path.join(root, 'desktop/bin/app'), path.join(directory, 'desktop/bin/app'), { recursive: true });
    await fs.mkdir(path.join(directory, 'src/viewer'), { recursive: true });
    for (const file of ['index.html', 'run_local.py', 'user_profile.py', 'get_skin.py', 'src/viewer/profile-keys.json']) {
        await fs.copyFile(path.join(root, file), path.join(directory, file));
    }
}

async function main() {
    assert.equal(process.platform, 'win32', 'Run the desktop smoke in an interactive Windows session');
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'alr111-'));
    const profileDir = path.join(temp, 'Профиль синтетический');
    const profilePath = path.join(profileDir, 'profile.json');
    const relocated = path.join(temp, 'Перенос Viewer');
    const incomplete = path.join(temp, 'Incomplete installation');
    const hosts = new Set();
    const errors = [];
    const helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(__dirname, 'desktop-smoke-window.ps1')], { windowsHide: true });
    helper.stderr.pipe(process.stderr);
    const replies = createInterface({ input: helper.stdout })[Symbol.asyncIterator]();
    const ready = await replies.next();
    assert.equal(ready.value, '{}');
    async function native(host, action, data = {}) {
        helper.stdin.write(JSON.stringify({ process: host.pid, action, ...data }) + '\n');
        const reply = JSON.parse((await replies.next()).value);
        assert.equal(reply.error, undefined);
        return reply;
    }
    const prefs = async () => JSON.parse(await fs.readFile(profilePath, 'utf8')).preferences;
    const dock = async () => JSON.parse((await prefs()).dockState);
    let foreign;
    async function start(installation = root, args = [], overrides = {}, attach = true) {
        const probe = await listen();
        const port = probe.address().port;
        await new Promise(resolve => probe.close(resolve));
        const child = spawn(path.join(installation, executable), ['--profile-dir', profileDir, ...args], {
            cwd: os.tmpdir(),
            env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port, ...overrides },
        });
        const host = { pid: child.pid, child, done: once(child, 'exit') };
        hosts.add(host);
        if (!attach) return host;
        const endpoint = 'http://127.0.0.1:' + port;
        await until(async () => {
            if (child.exitCode !== null) throw new Error('Viewer exited during startup: ' + child.exitCode);
            try { return (await fetch(endpoint + '/json/version')).ok; } catch { return false; }
        }, 'WebView2 CDP');
        host.browser = await chromium.connectOverCDP(endpoint);
        host.debugEndpoint = endpoint;
        host.page = host.browser.contexts()[0].pages()[0];
        host.page.on('pageerror', error => errors.push(error.message));
        await host.page.waitForFunction(() => document.getElementById('dockMatchCount')?.textContent.endsWith('/ 916'));
        host.backend = (await native(host, 'backend')).pid;
        assert.equal(typeof host.backend, 'number');
        host.url = new URL(host.page.url()).origin;
        return host;
    }
    async function exited(host, code = 0) {
        await until(() => host.child.exitCode !== null || host.child.signalCode !== null, 'launcher exit', 22000);
        if (code !== null) assert.equal((await host.done)[0], code);
        if (host.backend) await until(async () => !await exists(host.backend), 'owned backend exit');
        await host.browser?.close().catch(() => {});
        if (host.debugEndpoint) await until(async () => {
            try { await fetch(host.debugEndpoint + '/json/version'); return false; } catch { return true; }
        }, 'owned WebView2 debug listener exit');
        hosts.delete(host);
    }
    async function close(host) {
        assert.equal((await native(host, 'close')).ok, true);
        await exited(host);
    }
    const fullscreen = host => until(async () => {
        const geometry = await native(host, 'inspect');
        return !geometry.maximized && geometry.width === geometry.monitorWidth && geometry.height === geometry.monitorHeight && geometry;
    }, 'borderless full screen');
    async function select(page, shipId, skinId) {
        assert.equal(await page.evaluate(args => window.viewerInstance.selectUnifiedSkin(...args), [shipId, skinId]), true);
        await page.locator('#adjustModel').waitFor();
    }
    async function slowWrites(page) {
        await page.route('**/api/viewer-profile', async route => {
            if (route.request().postDataJSON().operation === 'save') await delay(300);
            await route.continue().catch(() => {});
        });
    }
    try {
        await fs.mkdir(profileDir);
        await fs.writeFile(profilePath, JSON.stringify(fixture));
        await installAt(relocated);
        foreign = await listen();
        let hits = 0;
        foreign.on('connection', () => hits++);
        const otherOrigin = 'http://127.0.0.1:' + foreign.address().port;

        const first = await start();
        let page = first.page;
        assert.equal(await page.evaluate(() => !!window.chrome?.webview && window.nagamiDesktop), true);
        await page.evaluate(async url => { try { await fetch(url); } catch {} }, otherOrigin);
        assert.equal(hits, 0);
        console.log('Native window:', await native(first, 'inspect'), await viewMetrics(page));
        await native(first, 'minimize');
        assert.equal((await native(first, 'inspect')).minimized, true);
        const duplicate = await start(relocated, [], {}, false);
        await exited(duplicate);
        await until(async () => !(await native(first, 'inspect')).minimized, 'existing window activation');
        assert.equal((await native(first, 'backend')).pid, first.backend);

        assert.equal((await native(first, 'resize', { width: 1377, height: 877 })).ok, true);
        console.log('Native resized window:', await native(first, 'inspect'), await viewMetrics(page));
        await slowWrites(page);
        await page.fill('#dockSearch', 'Napoli');
        await close(first);
        assert.equal((await dock()).text, 'Napoli');

        const second = await start(relocated);
        page = second.page;
        assert.notEqual(second.url, first.url);
        assert.equal(await page.inputValue('#dockSearch'), 'Napoli');
        await until(async () => Math.abs((await native(second, 'inspect')).width - 1377) <= 2, 'restored normal window size');
        await slowWrites(page);
        await page.fill('#dockSearch', '');
        await page.locator('#dockView').evaluate(view => { view.scrollTop = 3200; });
        await native(second, 'maximize');
        await close(second);
        assert.equal((await dock()).text, '');
        assert.ok((await dock()).anchor?.shipId);
        assert.equal(JSON.parse((await prefs()).desktopWindow).state, 'maximized');

        const third = await start(relocated);
        page = third.page;
        await until(async () => (await native(third, 'inspect')).maximized, 'restored maximization');
        await page.waitForFunction(() => document.getElementById('dockView').scrollTop > 1000);
        await page.keyboard.press('F11');
        const full = await fullscreen(third);
        await page.waitForFunction(() => Math.abs(innerWidth - screen.width) <= 1 &&
            Math.abs(innerHeight - screen.height) <= 1);
        console.log('Native full screen:', full, await viewMetrics(page));
        if (process.env.ALR112_SMOKE === '1') await regressionScenarios(page);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 2560, height: 1440, screenWidth: 2560, screenHeight: 1440, deviceScaleFactor: 1.5, mobile: false,
        });
        const [width, height, dpr] = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        assert.deepEqual([width, height], [2560, 1440]);
        assert.ok(Math.abs(dpr - 1.5) < 0.00001);
        console.log('WebView2 control viewport:', await viewMetrics(page));
        await select(page, '10117', '131171');
        await page.locator('#staticViewerPainting').evaluate(img => img.decode());
        await select(page, '10517', '105170');
        assert.equal(await page.evaluate(() => window.viewerInstance.spinePainting.canvas.width), 3840);
        await select(page, '50301', '503012');
        for (const form of ['live2d', 'spine', 'static']) {
            await page.selectOption('#dualFormModeSelect', form);
            await page.locator('#adjustModel').waitFor();
            if (form === 'live2d') await page.waitForFunction(() => !!window.viewerInstance.nagamiController);
            if (form === 'static') await page.locator('#staticViewerPainting').evaluate(img => img.decode());
        }
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await page.keyboard.press('Escape');
        await until(async () => (await native(third, 'inspect')).maximized, 'full-screen exit');
        await select(page, '69902', '699022');
        await page.waitForFunction(() => !!window.viewerInstance.nagamiController);
        const hit = await page.evaluate(() => {
            const viewer = window.viewerInstance;
            const controller = viewer.nagamiController;
            window.smokeTouch = [];
            const start = viewer.startAnimation.bind(viewer);
            viewer.startAnimation = (action, ...args) => {
                if (action.startsWith('touch_')) window.smokeTouch.push(action);
                return start(action, ...args);
            };
            const bounds = controller.drawableBounds('TouchHead');
            for (const ratio of [0.5, 0.25, 0.75]) {
                const point = [bounds.x + bounds.width * ratio, bounds.y + bounds.height / 2];
                if (document.elementFromPoint(...point)?.closest('.Canvas') &&
                    controller.hitTouchPart(...point) === 'TouchHead') return point;
            }
            throw new Error('Napoli head is outside the visible touch mesh: ' + JSON.stringify(bounds));
        });
        await page.mouse.click(...hit);
        await page.waitForFunction(() => window.smokeTouch.includes('touch_head'), null, { timeout: 5000 });
        await page.click('[data-tab="tab-quotes"]');
        await page.locator('#localVoiceGrid [data-voice="cv-69902/touch_head_2"]').click();
        await page.waitForFunction(() => window.viewerInstance.currentAudio?.currentTime > 0, null, { timeout: 10000 });
        await page.click('#openCharModalBtn');
        await slowWrites(page);
        await page.locator('.skin-card:has(input[value="nabulesi_3"]) .skin-fav-btn').click();
        await close(third);
        assert.deepEqual(JSON.parse((await prefs()).favoriteSkins), ['napoli_dreamy_night', 'nabulesi_3']);

        const fourth = await start(relocated);
        page = fourth.page;
        await page.keyboard.press('F11');
        await fullscreen(fourth);
        await select(page, '10117', '131171');
        await page.click('#adjustModel');
        await page.fill('#modelTransformX', '40');
        await page.keyboard.press('Escape');
        await page.locator('#modelTransformEditor').waitFor({ state: 'hidden' });
        await fullscreen(fourth);
        await page.click('#adjustModel');
        await page.fill('#modelTransformX', '12');
        await slowWrites(page);
        await page.click('#modelTransformSave');
        await close(fourth);
        assert.equal(JSON.parse((await prefs())[transformKey]).x, 0.12);
        assert.equal(JSON.parse((await prefs()).desktopWindow).state, 'fullscreen');

        const fifth = await start(relocated);
        page = fifth.page;
        await fullscreen(fifth);
        await select(page, '10117', '131171');
        await page.click('#adjustModel');
        assert.equal(await page.inputValue('#modelTransformX'), '12');
        await page.click('#dockBackBtn');
        const failWrites = route => route.request().postDataJSON().operation === 'save'
            ? route.fulfill({ status: 503 }) : route.continue();
        await page.route('**/api/viewer-profile', failWrites);
        await page.fill('#dockSearch', 'Spine');
        assert.equal((await native(fifth, 'close')).ok, true);
        await until(async () => (await native(fifth, 'dialog')).text?.includes('profile could not confirm'), 'save failure dialog');
        assert.equal(await exists(fifth.backend), true);
        assert.equal((await native(fifth, 'dismiss')).ok, true);
        await page.unroute('**/api/viewer-profile', failWrites);
        await close(fifth);
        assert.equal((await dock()).text, 'Spine');

        const crashed = await start();
        crashed.child.kill();
        await exited(crashed, null);
        const recovered = await start(relocated);
        assert.equal(await recovered.page.inputValue('#dockSearch'), 'Spine');
        if (process.env.ALR112_SMOKE === '1') {
            const modelResource = '**/assets/nabulesi_3/nabulesi_3.model3.json';
            let loading = false;
            let release;
            const held = new Promise(resolve => { release = resolve; });
            await recovered.page.route(modelResource, async route => {
                loading = true;
                await held;
                await route.abort().catch(() => {});
            });
            try {
                await slowWrites(recovered.page);
                await recovered.page.fill('#dockSearch', '699022');
                await recovered.page.locator('#dockGrid .dock-card[data-ship-id="69902"]').click();
                const napoli = recovered.page.locator('.viewer-skin-choice[data-skin-id="699022"]');
                if (await napoli.getAttribute('aria-current') !== 'true') await napoli.click();
                await until(() => loading, 'pending Live2D model request');
                await close(recovered);
                assert.equal((await dock()).text, '699022');
                console.log('Closed with a pending Live2D model request and stopped its backend');
            } finally {
                release();
            }
        } else {
            await close(recovered);
        }
        assert.equal((await fetch(otherOrigin)).ok, true);

        for (const failure of [
            { args: ['--python', path.join(temp, 'not-installed.exe')], text: 'Python 3.10' },
            { args: ['--profile-dir', relocated], text: 'local server could not start' },
            { args: [], env: { WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: path.join(temp, 'missing-webview') }, text: 'WebView2 Runtime' },
            { installation: incomplete, args: [], text: 'Viewer files are missing' },
        ]) {
            if (failure.installation === incomplete) {
                await fs.cp(path.join(root, 'desktop/bin/app'), path.join(incomplete, 'desktop/bin/app'), { recursive: true });
            }
            const broken = await start(failure.installation ?? relocated, failure.args, failure.env, false);
            await until(async () => (await native(broken, 'dialog')).text?.includes(failure.text), failure.text + ' error');
            assert.equal((await native(broken, 'dismiss')).ok, true);
            await exited(broken, 1);
        }
        assert.deepEqual(errors, []);
        console.log('Windows launcher smoke passed: instance, recovery, offline boundary, renders and audio, DPI, relocation, close flush and errors.');
    } finally {
        for (const host of hosts) {
            host.child.kill();
            await host.browser?.close().catch(() => {});
        }
        helper.stdin.end();
        foreign?.close();
        await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
