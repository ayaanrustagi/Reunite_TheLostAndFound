/**
 * @file embed-capture.js
 * @description Checks that REUNITE still works when another site carries it.
 *
 *     node test/embed-capture.js
 *
 * The school publishes on Google Sites, which can only carry the app as a
 * cross-origin iframe it builds itself. Two browser rules bite there, and the
 * only honest way to test them is from a genuinely different origin -- so this
 * serves the app and the host page on two ports and drives the real thing.
 *
 * The rule that costs the most is Permissions Policy: `camera` defaults to
 * 'self', so a cross-origin child is refused getUserMedia unless its parent
 * writes allow="camera" on the frame, which Google's does not. camera.html
 * works around it by capturing in a popup, which is its own top-level context
 * rather than a child frame. The check below asserts both halves of that --
 * the frame really is denied, and the popup really is not -- because a test
 * that only asserted the popup works would still pass if the whole constraint
 * evaporated and the workaround became dead weight.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const APP_PORT = Number(process.env.EMBED_APP_PORT || 4711);
const HOST_PORT = Number(process.env.EMBED_HOST_PORT || 4712);
const APP = `http://127.0.0.1:${APP_PORT}`;
const HOST = `http://127.0.0.1:${HOST_PORT}`;
const ROOT = path.join(__dirname, '..');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
                '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const results = [];
function check(name, pass, detail) {
    results.push({ name, pass });
    console.log(`  ${pass ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}

/** Static server rooted at dir. No caching: a stale file here reads as a pass. */
function serve(dir, port, transform) {
    const server = http.createServer((req, res) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
        const file = path.join(dir, rel);
        if (!file.startsWith(dir)) { res.writeHead(403).end(); return; }
        fs.readFile(file, (err, buf) => {
            if (err) { res.writeHead(404).end('not found'); return; }
            const body = transform ? Buffer.from(transform(buf.toString('utf8'))) : buf;
            res.writeHead(200, {
                'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
                'Cache-Control': 'no-store',
            });
            res.end(body);
        });
    });
    return new Promise(r => server.listen(port, '127.0.0.1', () => r(server)));
}

(async () => {
    const appServer = await serve(ROOT, APP_PORT);
    const hostServer = await serve(path.join(__dirname, 'embed-fixture'), HOST_PORT,
        s => s.replace(/APP_ORIGIN/g, APP));

    const browser = await chromium.launch({
        args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    });

    console.log(`\nEmbed checks: app on ${APP}, host page on ${HOST}\n`);

    /* ---- carried in a normal cross-origin frame ---- */
    const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 950 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(HOST + '/host.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3500);

    const frame = page.frames().find(f => f.url().startsWith(APP));
    check('app runs in a cross-origin frame', !!frame);
    check('app detects that it is embedded', await frame.evaluate(() => window.REUNITE_EMBEDDED === true));
    check('scroll hero is stood down inside the frame',
        await frame.evaluate(() => document.getElementById('sh-wrapper').style.height === '100vh'));

    const denied = await frame.evaluate(async () => {
        try { await navigator.mediaDevices.getUserMedia({ video: true }); return 'allowed'; }
        catch (e) { return e.name; }
    });
    check('the frame is refused the camera, which is the whole problem',
        denied !== 'allowed', denied);

    const pending = frame.evaluate(() => { window.openReportCamera(); });
    const popup = await page.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
    await pending;
    check('camera button opens the capture window', !!popup, popup && new URL(popup.url()).pathname);

    if (popup) {
        await popup.waitForLoadState('domcontentloaded');
        await popup.waitForTimeout(1500);
        check('capture window is top-level on the app origin',
            new URL(popup.url()).origin === APP);
        check('capture window gets the camera the frame could not',
            await popup.evaluate(() => !!document.getElementById('video').srcObject));

        await popup.click('#shutter');
        await popup.waitForTimeout(400);
        await popup.click('#use');
        await page.waitForTimeout(800);

        const landed = await frame.evaluate(() => {
            const fi = document.getElementById('reportItemPhoto');
            const pv = document.getElementById('rwPhotoPreview');
            return { n: fi.files.length, bytes: fi.files[0] ? fi.files[0].size : 0,
                     preview: !!(pv && pv.src && pv.src.startsWith('data:image')) };
        });
        check('photo arrives in the form as a real file',
            landed.n === 1 && landed.bytes > 1000, landed.bytes + ' bytes');
        check('preview shows the captured photo', landed.preview);
        check('capture window closes itself', popup.isClosed());
    }
    check('no uncaught errors in the embedded app', errors.length === 0,
        errors.join(' | ').slice(0, 120));
    await ctx.close();

    /* ---- carried in a sandboxed frame, where popups are blocked ---- */
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 950 } });
    const page2 = await ctx2.newPage();
    const errors2 = [];
    page2.on('pageerror', e => errors2.push(e.message));
    await page2.goto(HOST + '/host-sandboxed.html', { waitUntil: 'domcontentloaded' });
    await page2.waitForTimeout(3500);
    const frame2 = page2.frames().find(f => f.url().startsWith(APP));

    const fallback = await frame2.evaluate(() => new Promise(res => {
        document.getElementById('reportItemPhoto')
            .addEventListener('click', () => res('picker'), { once: true });
        try { window.openReportCamera(); } catch (e) { res('threw: ' + e.message); }
        setTimeout(() => res('nothing'), 2500);
    }));
    const popup2 = await page2.waitForEvent('popup', { timeout: 1500 }).catch(() => null);
    check('sandboxed embed cannot open the capture window', !popup2);
    check('sandboxed embed falls back to the file picker', fallback === 'picker', fallback);
    check('no uncaught errors in the sandboxed embed', errors2.length === 0,
        errors2.join(' | ').slice(0, 120));
    await ctx2.close();

    /* ---- not embedded: the in-page overlay must be untouched ---- */
    const ctx3 = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 950 } });
    const page3 = await ctx3.newPage();
    const errors3 = [];
    page3.on('pageerror', e => errors3.push(e.message));
    await page3.goto(APP + '/index.html', { waitUntil: 'domcontentloaded' });
    await page3.waitForTimeout(3500);

    check('direct visit is not in embedded mode',
        await page3.evaluate(() => window.REUNITE_EMBEDDED !== true));
    check('direct visit keeps the full scroll hero',
        await page3.evaluate(() => document.getElementById('sh-wrapper').style.height === '440vh'));

    const popup3 = await Promise.race([
        page3.waitForEvent('popup', { timeout: 2500 }).catch(() => null),
        page3.evaluate(() => window.openReportCamera()).then(() => null),
    ]);
    check('direct visit uses the in-page overlay, not a popup', !popup3);
    await page3.waitForTimeout(1500);
    check('overlay opens with a live stream',
        await page3.evaluate(() => !!document.getElementById('camera-video').srcObject));

    await page3.evaluate(() => document.getElementById('camera-shutter-btn').click());
    await page3.waitForTimeout(600);
    await page3.evaluate(() => document.getElementById('camera-use-btn').click());
    await page3.waitForTimeout(600);
    const direct = await page3.evaluate(() => {
        const fi = document.getElementById('reportItemPhoto');
        return { n: fi.files.length, bytes: fi.files[0] ? fi.files[0].size : 0 };
    });
    check('overlay capture reaches the form',
        direct.n === 1 && direct.bytes > 1000, direct.bytes + ' bytes');
    check('no uncaught errors on the direct visit', errors3.length === 0,
        errors3.join(' | ').slice(0, 120));

    await browser.close();
    appServer.close();
    hostServer.close();

    const failed = results.filter(r => !r.pass);
    console.log(failed.length ? `\n${failed.length} check(s) failed.\n` : '\nAll embed checks passed.\n');
    process.exit(failed.length ? 1 : 0);
})().catch(err => {
    console.error('Embed run failed:', err.message);
    process.exit(1);
});
