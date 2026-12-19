import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { discoverBrowser } from '../src/core/browser-runtime.mjs';
import { LiveView } from '../src/core/live-view.mjs';

// No server or DNS. Route all traffic to a deterministic local HTML document
// inside a disposable Chromium context with no access to real profiles.
const fixture = String.raw`<!doctype html><meta charset="utf-8">
<style>
  body { margin:0; height:3000px }
  button,input { position:fixed; width:240px; height:60px; left:50px; top:50px }
  input { top:150px }
  #dot { position:fixed; top:300px; width:30px; height:30px; background:#f00 }
</style>
<button>Test</button><input><div id="dot"></div>
<script>
  window.events = [];
  for (const type of ['mousedown','mouseup','click','wheel','keydown','input']) {
    addEventListener(type, e => events.push([e.type,e.clientX,e.clientY,e.isTrusted,e.key]));
  }
</script>`;
const { executablePath } = await discoverBrowser({ executablePath: process.env.STUDIO_TEST_BROWSER });
const stale = { code: 'STALE_FRAME' };
const click = { type: 'click', x: .2, y: .125 };
const url = 'https://fixture.test/page?never-disclose=private';
const viewport = { width: 800, height: 600 };

async function fresh(view, page, label = 'p1') {
  for (let i = 0; i < 10; i++) {
    const frame = await view.frame(page, label);
    if (!frame.unchanged) return frame;
    await pause(20);
  }
  assert.fail('No current frame');
}

test('live view on real Chromium', {
  timeout: 90000, skip: executablePath ? false : 'Set STUDIO_TEST_BROWSER to Chrome or Edge.',
}, async t => {
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  async function setup(t, options, dpr = 1) {
    const view = new LiveView(options);
    const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, serviceWorkers: 'block' });
    t.after(async () => { await view.release(); await context.close(); });
    await context.route('**/*', route => route.fulfill({ body: fixture, contentType: 'text/html' }));
    const page = await context.newPage();
    await page.goto(url);
    return { page, context, view };
  }

  await t.test('latest-only screencast keeps acknowledging while the sidebar is slower than the page', async t => {
    const { page, view } = await setup(t);
    const first = await fresh(view, page);
    assert.equal(first.mode, 'stream');
    assert.equal(first.label, 'p1');
    assert.equal(first.host, 'fixture.test');
    assert.ok(!JSON.stringify({ ...first, image: null }).includes('private'));
    assert.deepEqual([first.width, first.height], [800, 600]);
    assert.equal(Buffer.from(first.image, 'base64').readUInt16BE(), 0xffd8);
    assert.ok(first.seq > 0 && first.documentKey);
    await page.evaluate(() => {
      let x = 0;
      function animate() {
        document.querySelector('#dot').style.transform = 'translateX(' + (++x % 70) * 10 + 'px)';
        requestAnimationFrame(animate);
      }
      animate();
    });
    // Stall the reader across several paints, then sample with one request in flight.
    await pause(160);
    const images = new Set();
    const start = performance.now();
    let last = first.seq;
    while (performance.now() - start < 1100) {
      const result = await view.frame(page, 'p1', last);
      if (!result.unchanged) {
        assert.equal(result.mode, 'stream');
        assert.equal(result.documentKey, first.documentKey);
        assert.ok(result.seq > last);
        last = result.seq;
        images.add(result.image);
      }
      await pause(16);
    }
    const elapsed = (performance.now() - start) / 1000;
    t.diagnostic('Local 800×600 CDP + LiveView, distinct JPEGs/s: ' + (images.size / elapsed).toFixed(1) + ' (excludes DSH RPC and paint)');
    assert.ok(images.size > 3, 'CDP stalls after two unacknowledged frames');
    await assert.rejects(view.interact(page, 'p1', first.seq, click), stale);
  });

  await t.test('Retina CSS coordinates, trusted input, Chinese paste, selection, navigation keys and wheel', async t => {
    const { page, view } = await setup(t, {}, 2);
    const send = async event => {
      const { seq } = await fresh(view, page);
      assert.deepEqual(await view.interact(page, 'p1', seq, event), { ok: true });
      await assert.rejects(view.interact(page, 'p1', seq, event), stale);
    };
    await send(click);
    assert.deepEqual(await page.evaluate(() => events.filter(([type]) => type === 'click')), [['click', 160, 75, true, undefined]]);
    await send({ type: 'click', x: .2, y: .3 });
    await send({ type: 'text', text: '  粘贴中文 🚄  ' });
    assert.equal(await page.locator('input').inputValue(), '  粘贴中文 🚄  ');
    await send({ type: 'key', key: 'ControlOrMeta+A' });
    await send({ type: 'text', text: '明天' });
    await send({ type: 'key', key: 'Backspace' });
    assert.equal(await page.locator('input').inputValue(), '明');
    await send({ type: 'key', key: 'Shift+Tab' });
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BUTTON');
    await send({ type: 'hover', x: .46, y: .6 });
    await send({ type: 'drag', x: .6, y: .6, toX: .75, toY: .8 });
    assert.deepEqual(await page.evaluate(() => events.filter(([type]) => type === 'mouseup').at(-1).slice(0, 4)), ['mouseup', 600, 480, true]);
    await send({ type: 'wheel', x: .5, y: .5, deltaX: 0, deltaY: 420 });
    await page.waitForFunction(() => scrollY > 0);
    assert.ok(await page.evaluate(() => events.every(event => event[3])));
    await send(click);
    assert.deepEqual(await page.evaluate(() => events.filter(([type]) => type === 'click').at(-1).slice(1, 3)), [160, 75]);
  });

  await t.test('no dispatch after scroll, resize, scale, reload, clear or tab change', async t => {
    const { page, context, view } = await setup(t);
    const original = await fresh(view, page);
    const originalStream = view.state.session;
    view.clear();
    assert.equal(view.state.session, originalStream);
    await assert.rejects(view.interact(page, 'p1', original.seq, click), stale);
    for (const change of [
      () => page.evaluate(() => scrollTo(0, 250)),
      () => page.setViewportSize({ width: 820, height: 610 }),
      () => page.reload(),
    ]) {
      const frame = await fresh(view, page);
      await change();
      await assert.rejects(view.interact(page, 'p1', frame.seq, click), stale);
    }
    const reloaded = await fresh(view, page);
    assert.notEqual(reloaded.documentKey, original.documentKey);
    const zoom = await context.newCDPSession(page);
    await zoom.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.5 });
    await assert.rejects(view.interact(page, 'p1', reloaded.seq, click), stale);
    await assert.rejects(view.frame(page, 'p1'), { code: 'VIEW_UNAVAILABLE' });
    await zoom.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await zoom.detach();
    const frame = await fresh(view, page);
    const second = await context.newPage();
    await second.goto(url);
    await assert.rejects(view.interact(second, 'p2', frame.seq, click), stale);
    const next = await fresh(view, second, 'p2');
    assert.notEqual(next.documentKey, frame.documentKey);
    assert.ok(next.seq > frame.seq);
    await assert.rejects(view.interact(page, 'p1', frame.seq, click), stale);
    await assert.rejects(originalStream.send('Page.getLayoutMetrics'));
    assert.equal(await second.evaluate(() => events.length), 0);
    await second.close();
    await assert.rejects(view.frame(second, 'p2'), { code: 'TAB_UNAVAILABLE' });
    assert.equal(view.state, undefined);
  });

  await t.test('blocked addresses, invalid gestures, expiry, idle teardown and reconnect', async t => {
    const { page, view } = await setup(t, { viewIdleMs: 320, frameMaxAgeMs: 90 });
    const first = await fresh(view, page);
    for (const invalid of [
      { type: 'click', x: 1, y: 0 }, { type: 'click', x: -1, y: 0 }, { type: 'click', x: NaN, y: 0 },
      { type: 'key', key: 'Control+L' }, { type: 'text', text: 'x'.repeat(4097) },
      { type: 'wheel', x: 0, y: 0, deltaX: 0, deltaY: 9999 }, { type: 'evaluate', expression: 'document.cookie' },
    ]) await assert.rejects(view.interact(page, 'p1', first.seq, invalid), { code: 'INVALID_INPUT' });
    await pause(110);
    await assert.rejects(view.interact(page, 'p1', first.seq, click), stale);
    await pause(330);
    assert.equal(view.state, undefined);
    assert.equal(view.frames.length, 0);
    const next = await fresh(view, page);
    assert.ok(next.seq > first.seq);
    assert.equal(await page.evaluate(() => events.length), 0);
    await page.goto('http://127.0.0.1/blocked');
    await assert.rejects(view.frame(page, 'p1'), { code: 'URL_BLOCKED' });
    assert.equal(view.state, undefined);
    await view.release();
    await view.release();
  });

  await t.test('clear discards in-flight reads and input, quick reopen detaches the old stream', async t => {
    const { page, view } = await setup(t);
    const first = await fresh(view, page);
    const oldSession = view.state.session;
    const evaluate = page.evaluate.bind(page);
    async function block(operation) {
      const started = Promise.withResolvers();
      const finished = Promise.withResolvers();
      page.evaluate = async (...args) => {
        started.resolve();
        await finished.promise;
        return evaluate(...args);
      };
      const pending = operation();
      await started.promise;
      view.clear();
      finished.resolve();
      page.evaluate = evaluate;
      return pending;
    }
    await assert.rejects(block(() => view.interact(page, 'p1', first.seq, click)), stale);
    assert.equal(await page.evaluate(() => events.length), 0);
    assert.deepEqual(await block(() => view.frame(page, 'p1')), { unchanged: true });
    const closing = view.release();
    const next = await fresh(view, page);
    await closing;
    assert.notEqual(first.documentKey, next.documentKey);
    assert.notEqual(oldSession, view.state.session);
    await assert.rejects(oldSession.send('Page.getLayoutMetrics'));
  });

  await t.test('single-image fallback stays on the same Page and never retries an uncertain click', async t => {
    const { page, view, context } = await setup(t);
    context.newCDPSession = async () => { throw new Error('No streaming support'); };
    const frame = await fresh(view, page);
    assert.equal(frame.mode, 'capture');
    const realClick = page.mouse.click.bind(page.mouse);
    page.mouse.click = async (...args) => {
      await realClick(...args);
      throw new Error('private details');
    };
    await assert.rejects(view.interact(page, 'p1', frame.seq, click), { code: 'ACTION_OUTCOME_UNKNOWN' });
    await assert.rejects(view.interact(page, 'p1', frame.seq, click), stale);
    assert.equal(await page.evaluate(() => events.filter(([type]) => type === 'click').length), 1);
  });
});
