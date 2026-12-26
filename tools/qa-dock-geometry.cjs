const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ids = ['10103', '10102', '21304', '40407', '10517', '19903', '69902', '970101', '970404'];
const densities = ['compact', 'medium', 'large'];
const output = path.resolve(process.argv[2] || 'reports/alr104');
fs.mkdirSync(output, { recursive: true });

// Measure original PNGs in the browser. Rectangles use exclusive right/bottom edges.
async function measure(info) {
    for (const card of info) {
        const image = new Image();
        image.src = card.source;
        await image.decode();
        const canvas = document.createElement('canvas');
        const w = canvas.width = image.naturalWidth;
        const h = canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        const alpha = (x, y) => pixels[4 * (y * w + x) + 3];
        function bbox(threshold) {
            let l = w, r = 0, t = h, b = 0;
            for (let y = 0; y < h; ++y) {
                for (let x = 0; x < w; ++x) {
                    if (alpha(x, y) < threshold) continue;
                    l = Math.min(l, x);
                    r = Math.max(r, x + 1);
                    t = Math.min(t, y);
                    b = Math.max(b, y + 1);
                }
            }
            return [l, t, r, b];
        }
        function scan(length, sample) {
            const edge = Array.from({ length }, (_, i) => i).filter(i => sample(i) >= 128);
            return [edge[0], edge.at(-1) + 1, edge.filter(i => i < length / 2).at(-1) + 1,
                edge.find(i => i >= length / 2)];
        }
        const [l, r, il, ir] = scan(w, x => alpha(x, Math.floor(h / 2)));
        const [t, b, it, ib] = scan(h, y => alpha(Math.floor(w / 2), y));
        card.png = { w, h, alpha: bbox(1), solid: bbox(128), body: [l, t, r, b], window: [il, it, ir, ib] };
        const [x, y, width, height] = card.layers['dock-layer-frame'];
        const unit = width / w;
        card.before = [card.width * (r - l) / w, card.height * (b - t) / h];
        card.after = [width - (l + w - r) * unit, height - (t + h - b) * unit];
        card.origin = [x + l * unit, y + t * unit];
    }
    return info;
}

async function main() {
    const browser = await chromium.launch({
        executablePath: process.env.EDGE_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        args: ['--allow-file-access-from-files'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 });
        await page.goto(pathToFileURL(path.resolve('index.html')).href, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(ids => ids.every(id => document.querySelector('#dockGrid [data-ship-id="' + id + '"]')), ids);
        for (const density of densities) {
            await page.click('[data-dock-density="' + density + '"]');
            await page.mouse.move(0, 0);
            const cards = await page.evaluate(async ids => {
                const grid = document.querySelector('#dockGrid');
                const width = grid.firstElementChild.getBoundingClientRect().width;
                const row = document.createElement('div');
                row.id = 'qa-row';
                row.style.cssText = 'display:grid;justify-content:center;padding:24px;pointer-events:none';
                row.style.gridTemplateColumns = 'repeat(9,' + width + 'px)';
                row.style.gap = getComputedStyle(grid).columnGap;
                for (const id of ids) {
                    const card = grid.querySelector('[data-ship-id="' + id + '"]').cloneNode(true);
                    card.querySelectorAll('img').forEach(img => img.loading = 'eager');
                    row.append(card);
                }
                grid.before(row);
                await Promise.all([...row.querySelectorAll('img[src]')].map(img => img.decode()));
                await document.fonts.ready;
                return [...row.querySelectorAll('.dock-card-visual')].map(el => {
                    const rect = el.getBoundingClientRect();
                    const bounds = node => {
                        const r = node.getBoundingClientRect();
                        return [r.left - rect.left, r.top - rect.top, r.width, r.height];
                    };
                    const frame = el.querySelector('.dock-layer-frame');
                    return {
                        type: el.dataset.frame, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
                        source: frame.src || getComputedStyle(frame).borderImageSource.slice(5, -2),
                        layers: Object.fromEntries([...el.children].map(node => [node.className, bounds(node)])),
                    };
                });
            }, ids);
            const info = await page.evaluate(measure, cards);
            assert.equal(new Set(info.map(x => x.type)).size, 9);
            for (const card of info) {
                assert.ok(Math.abs(card.after[0] - card.width * .94) < .05, card.type);
                assert.ok(Math.abs(card.after[1] - card.height * .95) < .05, card.type);
                assert.ok(Math.abs(card.origin[0] - card.width * .03) < .05, card.type);
                assert.ok(Math.abs(card.origin[1] - card.height * .03) < .05, card.type);
            }
            assert.equal(new Set(info.map(x => x.y)).size, 1);
            assert.ok(info[0].x > 0 && info.at(-1).x + info.at(-1).width < 2560);
            const row = page.locator('#qa-row');
            await row.screenshot({ path: path.join(output, density + '.png') });
            // Check actual painted edges separately from the CSS box calculations.
            const isolate = await page.addStyleTag({ content: `
                html, body, #dockView { background: transparent !important; }
                body > :not(#dockView) { display: none !important; }
                #dockView * { visibility: hidden !important; transition: none !important; }
                #qa-row .dock-layer-frame { visibility: visible !important; }
            ` });
            const png = await page.screenshot({ omitBackground: true });
            await isolate.evaluate(el => el.remove());
            const painted = await page.evaluate(async ({ info, src }) => {
                const image = new Image();
                image.src = src;
                await image.decode();
                const c = document.createElement('canvas');
                c.width = image.naturalWidth;
                c.height = image.naturalHeight;
                const ctx = c.getContext('2d');
                ctx.drawImage(image, 0, 0);
                const d = devicePixelRatio;
                return info.map(({ x, y, width, height }) => {
                    function edges(x0, y0, w, h) {
                        const pixels = ctx.getImageData(Math.round(x0*d), Math.round(y0*d),
                            Math.max(1, Math.round(w*d)), Math.max(1, Math.round(h*d))).data;
                        const indices = [];
                        for (let i = 3; i < pixels.length; i += 4) {
                            if (pixels[i] >= 128) indices.push((i - 3) / 4);
                        }
                        return [indices[0], indices.at(-1) + 1];
                    }
                    const [left, right] = edges(x, y + height / 2, width, 0);
                    const [top, bottom] = edges(x + width / 2, y, 0, height);
                    return [left, top, right, bottom].map(n => n / d);
                });
            }, { info, src: 'data:image/png;base64,' + png.toString('base64') });
            for (const [i, card] of info.entries()) {
                card.painted = painted[i];
                const expected = [card.width*.03, card.height*.03, card.width*.97, card.height*.98];
                assert.ok(card.painted.every((n, j) => Math.abs(n - expected[j]) <= 2 / 1.5),
                    card.type + ' painted edges: ' + card.painted.join(', '));
            }
            fs.writeFileSync(path.join(output, density + '.json'), JSON.stringify(info, null, 2));
            console.log(density, info[0].width, info[0].height);
            // Recreate the former full-box rendering with exactly the same portraits and theme.
            await row.evaluate(async (row, info) => {
                await Promise.all([...row.querySelectorAll('.dock-layer-frame')].map(async (layer, i) => {
                    const image = new Image();
                    image.src = info[i].source;
                    await image.decode();
                    image.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:fill;z-index:3';
                    layer.replaceWith(image);
                }));
            }, info);
            await row.screenshot({ path: path.join(output, density + '-before.png') });
            await row.evaluate(el => el.remove());
        }
        fs.writeFileSync(path.join(output, 'index.html'), `<!doctype html>
<meta charset="utf-8"><title>ALR-104 | Dock</title>
<style>
body { margin: 2rem auto; max-width: 2400px; background: #0f1117; color: #eef; font: 16px system-ui; }
h1, h2, p { margin-left: 2%; }
img { display: block; width: 100%; }
a { color: #8dd; }
</style>
<h1>ALR-104 | Dock &middot; 2560&times;1440 &middot; DPR 1.5</h1>
<p>Normal &middot; Rare &middot; Elite &middot; Super Rare &middot; UR &middot; PR &middot; DR &middot; META Elite &middot; META Super Rare</p>
${densities.map(d => `<h2>${d} &middot; <a href="${d}.json">JSON</a></h2>
<p>Before</p><a href="${d}-before.png"><img alt="Before" src="${d}-before.png"></a>
<p>After</p><a href="${d}.png"><img alt="After" src="${d}.png"></a>`).join('')}`);
    } finally {
        await browser.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
