import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { discoverBrowser } from '../src/core/browser-runtime.mjs';
import { createWorkbench } from '../src/core/index.mjs';
import { scopeForSession } from '../src/host/scope.mjs';
import { registerStudioTools } from '../src/host/tools.mjs';
import { createFixtureSite } from './fixtures/site.mjs';

const { executablePath } = await discoverBrowser({ executablePath: process.env.STUDIO_TEST_BROWSER });
const session = {
  id: 'tools-isolation',
  header: { cwd: '/test/studio' },
  requestHeader: () => ({ config: { provider: 'local-test', model: 'fixture-vision' } }),
};
const human = scopeForSession(session, 'human');
const agent = scopeForSession(session);
const scope = ({ id, controlEpoch }, args = {}) => ({ taskId: id, controlEpoch, ...args });
const controlLost = { code: 'CONTROL_LOST' };

// Read the raster dimensions from Chromium's baseline/progressive JPEG header,
// independently of what the model tool claims. No new imaging dependency.
function dimensions(jpeg) {
  const bytes = Buffer.from(jpeg);
  assert.equal(bytes.readUInt16BE(), 0xffd8);
  for (let start = 2; start + 9 < bytes.length; ) {
    const marker = bytes.readUInt16BE(start);
    if ([0xffc0, 0xffc1, 0xffc2].includes(marker)) {
      return { width: bytes.readUInt16BE(start + 7), height: bytes.readUInt16BE(start + 5) };
    }
    const length = bytes.readUInt16BE(start + 2);
    assert.ok(length >= 2);
    start += 2 + length;
  }
  assert.fail('Missing JPEG dimensions');
}

async function setup(t) {
  const prefix = path.join(tmpdir(), 'dsh-tools-');
  const dataDir = await mkdtemp(prefix);
  const site = await createFixtureSite();
  const bench = await createWorkbench({ dataDir, browserOptions: { executablePath, headless: true, allowLocalhost: true } });
  t.after(async () => {
    site.releaseSlowResponses();
    await Promise.all([bench.dispose(), site.close()]);
    assert.ok(path.resolve(dataDir).startsWith(path.resolve(prefix)));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const tools = new Map();
  const saved = [];
  const services = {
    modalities: ['text', 'image'],
    llm: {
      async resolveModelInfo(provider, model) {
        assert.equal(provider, 'local-test');
        assert.equal(model, 'fixture-vision');
        return { inputModalities: services.modalities };
      },
    },
    attachments: {
      async saveImage({ data, mediaType, name }) {
        assert.ok(data instanceof Uint8Array);
        assert.equal(mediaType, 'image/jpeg');
        const ref = { attachmentId: 'test-' + saved.length, ...dimensions(data), mediaType, name, bytes: data.length };
        saved.push(ref);
        return ref;
      },
    },
  };
  // Only the DSH service registry, attachment store and model metadata are
  // doubles. All tools, the task store, the panel actions and Chrome are real.
  registerStudioTools({
    get: name => services[name],
    effect: fn => fn(),
    tools: { register: tool => tools.set(tool.name, tool) },
  }, bench, tool => tool);
  const tool = name => tools.get('studio_' + name);
  const run = (name, args, owner = session) => tool(name).execute(args, { agent: { session: owner }, signal: new AbortController().signal });
  const panel = (action, task, fields) => bench.execute(action, scope(task, fields), human);
  async function open() {
    const { task } = await run('task_create', { title: 'Local fixture', goal: 'Inspect the test button' });
    const opened = await run('browser_open', scope(task, { url: site.url }));
    const runtime = bench.runtimes.get(task.id);
    const page = runtime.current.page;
    await page.evaluate(() => {
      window.clicks = 0;
      document.querySelector('#reveal').addEventListener('click', () => { window.clicks++; });
    });
    const box = await page.locator('#reveal').boundingBox();
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    return { task: opened.task, runtime, page, point };
  }
  return { bench, dataDir, services, tool, run, panel, open, saved };
}

test('registered DSH browser tools with headless Chromium and a loopback-only fixture', {
  skip: executablePath ? false : 'Set STUDIO_TEST_BROWSER to Chrome or Edge.', timeout: 90000,
}, async t => {
  const { bench, dataDir, services, tool, run, panel, open, saved } = await setup(t);

  await t.test('compact action results drive a whole form without an extra observation or a double submit', async () => {
    const { task, page, runtime } = await open();
    const steps = [];
    const act = async (name, args) => {
      steps.push(name);
      return run(name, scope(task, args));
    };
    const target = ({ observation }, name) => ({
      snapshotId: observation.snapshotId,
      ref: observation.elements.find(element => element.name === name).ref,
    });
    assert.equal(tool('browser_open').isConcurrencySafe(), true);
    assert.equal(tool('browser_click').isConcurrencySafe(), false);
    const home = await act('browser_open', { url: page.url() });
    assert.equal(home.observation.label, 'p1');
    const first = await act('browser_fill', { ...target(home, '研究员'), value: '样例甲' });
    const next = await act('browser_fill', { ...target(first, '研究备注'), value: '样例乙' });
    assert.doesNotMatch(JSON.stringify(next), /样例甲|样例乙/);
    const done = await act('browser_click', target(next, '提交测试备注'));
    assert.match(done.observation.text, /accepted exactly once/);
    assert.equal(new Set([home, first, next, done].map(r => r.observation.snapshotId)).size, 4);
    assert.deepEqual(steps, ['browser_open', 'browser_fill', 'browser_fill', 'browser_click']);
    const back = await act('browser_move', { command: 'back', observeAfter: false });
    assert.equal(back.observation, undefined);
    const full = await act('browser_observe', { query: '补充' });
    assert.deepEqual(full.observation.elements.map(item => item.name), ['显示补充资料']);
    await page.evaluate(() => {
      window.count = 0;
      document.querySelector('#reveal').addEventListener('click', () => { window.count++; });
    });
    const observe = runtime.observe;
    runtime.observe = async () => { throw new Error('changed while reading'); };
    let uncertain;
    try { uncertain = await act('browser_click', target(full, '显示补充资料')); }
    finally { runtime.observe = observe; }
    assert.match(uncertain.notice, /Do not repeat/);
    assert.equal(uncertain.observation, undefined);
    await assert.rejects(act('browser_click', target(full, '显示补充资料')), { code: 'FRESH_OBSERVATION_REQUIRED' });
    assert.equal(await page.evaluate(() => window.count), 1);
    await panel('stop', task);
  });

  await t.test('reactive controls, shadow roots, frames, popups and bounded observations', async () => {
    const { task, page, runtime } = await open();
    const invoke = (name, args) => run('browser_' + name, scope(task, args));
    const origin = new URL(page.url()).origin;
    const old = (await invoke('observe', { query: '补充' })).observation;
    await page.evaluate(() => {
      const target = document.querySelector('#reveal');
      target.replaceWith(target.cloneNode(true));
      const shadow = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
      shadow.innerHTML = '<button>Shadow choice</button>';
      shadow.querySelector('button').onclick = () => document.title = 'Shadow OK';
    });
    await assert.rejects(invoke('click', { snapshotId: old.snapshotId, ref: old.elements[0].ref }), { code: 'STALE_SNAPSHOT' });
    const shadow = (await invoke('observe', { query: 'shadow' })).observation;
    assert.equal(shadow.elements.length, 1);
    const chosen = await invoke('click', { snapshotId: shadow.snapshotId, ref: shadow.elements[0].ref });
    assert.equal(chosen.observation.title, 'Shadow OK');
    await invoke('open', { url: origin + '/frame' });
    const inner = page.frameLocator('iframe').locator('article');
    await inner.evaluate(node => {
      const button = node.appendChild(document.createElement('button'));
      button.innerText = 'Nested choice';
      button.onclick = () => button.innerText = 'Nested selected';
    });
    const nested = (await invoke('observe', { query: 'nested' })).observation;
    assert.equal(nested.elements[0].frame, new URL(origin).host);
    const clicked = await invoke('click', { snapshotId: nested.snapshotId, ref: nested.elements[0].ref });
    assert.match(clicked.observation.text, /Nested selected/);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.evaluate(() => { window.open('/details', '_blank'); }),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(runtime.current.page, popup);
    const second = (await invoke('observe')).observation;
    assert.equal(second.label, 'p2');
    assert.equal(second.tabs.length, 2);
    const original = await invoke('tab', { pageLabel: 'p1' });
    assert.match(original.observation.text, /Nested selected/);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('afterbegin', '<div>' + 'a'.repeat(5000) + '</div>' + '<button>Option</button>'.repeat(110));
    });
    const bounded = (await invoke('move', { command: 'Home' })).observation;
    assert.equal(bounded.text.length, 4000);
    assert.equal(bounded.textTruncated, true);
    assert.equal(bounded.elements.length, 40);
    assert.equal(bounded.elementLimitReached, true);
    assert.equal((await invoke('observe')).observation.elements.length, 100);
    await panel('stop', task);
  });

  await t.test('model images need human consent for this task and a compatible DSH route', async () => {
    const { task, page, point } = await open();
    assert.equal(task.visionEnabled, false);
    assert.equal(tool('vision'), undefined);
    assert.equal(tool('resume'), undefined);
    assert.equal(tool('frame'), undefined);
    await assert.rejects(bench.execute('vision', scope(task, { enabled: true }), agent), { code: 'HUMAN_ACTION_REQUIRED' });
    await assert.rejects(run('browser_see', scope(task, { enabled: true })), { code: 'VISION_DISABLED' });
    await assert.rejects(run('browser_point', scope(task, { ...point, shotId: 'fake' })), { code: 'VISION_DISABLED' });
    assert.equal(saved.length, 0);
    const frame = await panel('frame', task);
    assert.match(frame.image, /^\/9j\//);
    assert.equal(saved.length, 0);
    const observation = await run('browser_observe', scope(task));
    assert.ok(observation.observation.text.includes('Alpha Studio'));
    assert.doesNotMatch(JSON.stringify(observation), /screenshotDataUrl|"shotId"|\/9j\//);
    assert.equal((await panel('vision', task, { enabled: true })).task.visionEnabled, true);
    await assert.rejects(run('browser_see', scope(task), { ...session, id: 'other' }), { code: 'TASK_NOT_FOUND' });
    services.modalities = ['text'];
    await assert.rejects(run('browser_see', scope(task)), /cannot receive images/);
    services.modalities = ['text', 'image'];
    const attachments = services.attachments;
    services.attachments = undefined;
    await assert.rejects(run('browser_see', scope(task)), /cannot receive images/);
    services.attachments = attachments;
    assert.equal(saved.length, 0);

    const seen = await run('browser_see', scope(task));
    assert.equal(saved.length, 1);
    assert.deepEqual({ width: seen.width, height: seen.height }, page.viewportSize());
    assert.deepEqual(seen.attachment, saved[0]);
    assert.ok(seen.shotId);
    const content = tool('browser_see').output.render({}, seen);
    assert.deepEqual(content[1], { type: 'image', attachment: saved[0] });
    assert.deepEqual(JSON.parse(content[0].text), { shotId: seen.shotId, ...page.viewportSize() });
    assert.doesNotMatch(JSON.stringify(seen), /\/9j\//);
    const args = scope(task, { ...point, shotId: seen.shotId });
    await run('browser_point', args);
    await assert.rejects(run('browser_point', args), { code: 'STALE_SNAPSHOT' });
    assert.equal(await page.evaluate(() => window.clicks), 1);
    const next = await run('browser_see', scope(task));
    await panel('vision', task, { enabled: false });
    await assert.rejects(run('browser_point', { ...args, shotId: next.shotId }), { code: 'VISION_DISABLED' });
    await panel('vision', task, { enabled: true });
    await assert.rejects(run('browser_point', { ...args, shotId: next.shotId }), { code: 'STALE_SNAPSHOT' });
    assert.equal(await page.evaluate(() => window.clicks), 1);
    await panel('stop', task);
  });

  await t.test('resized, expired, occluded or superseded images cannot authorize a click', async () => {
    const { task, runtime, page, point } = await open();
    assert.equal(task.visionEnabled, false);
    await panel('vision', task, { enabled: true });
    const original = services.attachments;
    services.attachments = { saveImage: async input => ({ ...await original.saveImage(input), width: 12 }) };
    await assert.rejects(run('browser_see', scope(task)), /resized/);
    services.attachments = original;
    const see = () => run('browser_see', scope(task));
    const act = ({ shotId }, xy = point) => run('browser_point', scope(task, { shotId, ...xy }));
    const previous = await see();
    const recent = await see();
    await assert.rejects(act(previous), { code: 'STALE_SNAPSHOT' });
    await assert.rejects(act(recent, { x: recent.width, y: 0 }), { code: 'INVALID_INPUT' });
    const expired = await see();
    runtime.visual.at -= 61000;
    await assert.rejects(act(expired), { code: 'STALE_SNAPSHOT' });
    const moved = await see();
    await page.evaluate(() => { document.body.style.height = '3000px'; scrollTo(0, 80); });
    await assert.rejects(act(moved), { code: 'STALE_SNAPSHOT' });
    await page.evaluate(() => {
      scrollTo(0, 0);
      const field = document.createElement('input');
      field.type = 'password';
      field.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:10';
      document.body.append(field);
    });
    // Chromium masks the protected field in the model attachment. Decode
    // only the synthetic fixture image and sample a point inside that mask.
    let sample;
    services.attachments = {
      async saveImage(input) {
        sample = await page.evaluate(async ({ encoded, x, y }) => {
          const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
          const ctx = new OffscreenCanvas(1, 1).getContext('2d');
          ctx.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
          image.close();
          return [...ctx.getImageData(0, 0, 1, 1).data];
        }, { encoded: Buffer.from(input.data).toString('base64'), ...point });
        return original.saveImage(input);
      },
    };
    const masked = await see();
    services.attachments = original;
    assert.ok(sample[0] > 240 && sample[1] < 15 && sample[2] > 240, 'mask covers the sensitive field');
    await assert.rejects(act(masked), { code: 'STALE_SNAPSHOT' });
    assert.equal(await page.evaluate(() => window.clicks), 0);
    await panel('stop', task);
  });

  for (const cancellation of ['takeover', 'DSH abort']) {
    await t.test(cancellation + ' after resolving a reference prevents the pending click', async t => {
      const { task, runtime, page } = await open();
      const { observation } = await run('browser_observe', scope(task));
      const ref = observation.elements.find(item => item.name === '显示补充资料').ref;
      const args = scope(task, { ref, snapshotId: observation.snapshotId, observeAfter: false });
      const handle = await runtime.reference(ref, observation.snapshotId);
      const boundingBox = handle.boundingBox.bind(handle);
      const click = t.mock.method(handle, 'click');
      const controller = new AbortController();
      let takeover;
      // The real tool has resolved the handle and awaited its geometry. Revoke
      // control at this last async boundary before dispatching to Playwright.
      const measure = t.mock.method(handle, 'boundingBox', async () => {
        const box = await boundingBox();
        // Transfer invalidates control immediately and queues behind this call.
        if (cancellation === 'takeover') takeover = panel('takeover', task);
        else controller.abort();
        return box;
      });
      const execution = { agent: { session }, signal: controller.signal };
      await assert.rejects(tool('browser_click').execute(args, execution), controlLost);
      assert.equal(measure.mock.callCount(), 1);
      assert.equal(click.mock.callCount(), 0);
      assert.equal(await page.evaluate(() => window.clicks), 0);
      const { task: current } = await (takeover ?? run('task_get', scope(task)));
      assert.equal(current.controller, cancellation === 'takeover' ? 'human' : 'agent');
      await panel('stop', current);
    });
  }

  await t.test('a paused observation cannot freeze the live view or return content after takeover', async () => {
    const { task, runtime, page, point } = await open();
    await panel('vision', task, { enabled: true });
    const prior = (await run('browser_observe', scope(task))).observation;
    const ref = prior.elements.find(item => item.name === '显示补充资料').ref;
    const old = { ref, snapshotId: prior.snapshotId };
    const started = Promise.withResolvers(), release = Promise.withResolvers();
    const observe = runtime.observe.bind(runtime);
    runtime.observe = async options => {
      const result = await observe(options);
      started.resolve();
      await release.promise;
      return result;
    };
    const reading = assert.rejects(run('browser_observe', scope(task)), controlLost);
    let takeover, timer, frame, queued;
    try {
      const watchdog = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('view queued behind an observation')), 6000);
      });
      await Promise.race([started.promise, watchdog]);
      frame = await Promise.race([panel('frame', task), watchdog]);
      assert.ok(frame.seq && frame.image);
      assert.match((await panel('list', task, { compact: true })).tasks[0].activity, /读取/);
      queued = assert.rejects(run('browser_see', scope(task)), controlLost);
      takeover = panel('takeover', task);
      await assert.rejects(panel('frame', task), controlLost);
    } finally {
      clearTimeout(timer);
      release.resolve();
      runtime.observe = observe;
    }
    await Promise.all([reading, queued]);
    const { task: paused } = await takeover;
    assert.equal(paused.controller, 'human');
    const count = saved.length;
    for (const action of ['browser_observe', 'evidence_capture', 'browser_see', 'browser_click', 'browser_point']) {
      await assert.rejects(run(action, scope(paused, old)), controlLost);
    }
    assert.equal(saved.length, count);
    const event = { type: 'click', x: point.x / frame.width, y: point.y / frame.height };
    await assert.rejects(panel('interact', paused, { seq: frame.seq, event }), { code: 'STALE_FRAME' });
    const live = await panel('frame', paused);
    await panel('interact', paused, { seq: live.seq, event });
    assert.equal(await page.evaluate(() => window.clicks), 1);
    const { task: resumed } = await panel('resume', paused);
    assert.equal(resumed.controller, 'agent');
    await assert.rejects(run('browser_click', scope(task, old)), controlLost);
    await assert.rejects(run('browser_click', scope(resumed, old)), { code: 'FRESH_OBSERVATION_REQUIRED' });
    const current = (await run('browser_observe', scope(resumed))).observation;
    assert.notEqual(current.snapshotId, old.snapshotId);
    assert.match(current.text, /补充资料已经更新/);
    await assert.rejects(run('browser_click', scope(resumed, old)), { code: 'STALE_SNAPSHOT' });
    assert.equal(await page.evaluate(() => window.clicks), 1);
    const store = await readFile(path.join(dataDir, 'tasks.json'), 'utf8');
    assert.doesNotMatch(store, /visionEnabled|"shotId"|screenshotDataUrl|\/9j\//);
    await panel('stop', resumed);
  });

  await t.test('revocation during capture blocks storage, revocation during attachment save blocks the model result', async () => {
    const { task, runtime } = await open();
    await panel('vision', task, { enabled: true });
    const screenshot = runtime.screenshot.bind(runtime);
    const original = services.attachments;
    const count = saved.length;
    runtime.screenshot = async () => {
      const shot = await screenshot();
      await panel('vision', task, { enabled: false });
      return shot;
    };
    await assert.rejects(run('browser_see', scope(task)), { code: 'VISION_DISABLED' });
    assert.equal(saved.length, count);
    runtime.screenshot = screenshot;
    await panel('vision', task, { enabled: true });
    services.attachments = {
      async saveImage(input) {
        const value = await original.saveImage(input);
        await panel('takeover', task);
        return value;
      },
    };
    await assert.rejects(run('browser_see', scope(task)), /revoked/);
    services.attachments = original;
    const { task: paused } = await run('task_get', scope(task));
    assert.equal(paused.controller, 'human');
    assert.equal(saved.length, count + 1);
    await panel('stop', paused);
  });

  await t.test('re-enabling image access during capture or storage cannot revive a revoked request', async () => {
    const { task, runtime } = await open();
    const original = services.attachments;
    const screenshot = runtime.screenshot.bind(runtime);
    const see = () => run('browser_see', scope(task));
    const toggle = enabled => panel('vision', task, { enabled });
    const revoked = error => error.code === 'VISION_DISABLED' || /revoked/i.test(error.message);
    await toggle(true);
    const count = saved.length;
    try {
      runtime.screenshot = async () => {
        const shot = await screenshot();
        await toggle(false);
        await toggle(true);
        return shot;
      };
      await assert.rejects(see(), revoked);
      assert.equal(saved.length, count);
      runtime.screenshot = screenshot;
      services.attachments = {
        async saveImage(image) {
          const result = await original.saveImage(image);
          await toggle(false);
          await toggle(true);
          return result;
        },
      };
      await assert.rejects(see(), revoked);
      assert.equal(saved.length, count + 1);
      services.attachments = original;
      assert.ok((await see()).attachment);
      assert.equal(saved.length, count + 2);
    } finally {
      runtime.screenshot = screenshot;
      services.attachments = original;
      await panel('stop', task);
    }
  });

  await t.test('takeover during persistence discards both direct observations and post-action readbacks', async () => {
    for (const action of ['browser_observe', 'browser_click']) {
      const { task, page } = await open();
      const { observation } = await run('browser_observe', scope(task));
      const ref = observation.elements.find(item => item.name === '显示补充资料').ref;
      const persist = bench.persist.bind(bench);
      let takeover;
      bench.persist = async () => {
        bench.persist = persist;
        const save = persist();
        // The transfer invalidates the epoch synchronously, then waits for
        // this pending writer. Do not await the transfer inside the writer.
        takeover = panel('takeover', task);
        await save;
      };
      try {
        await assert.rejects(run(action, scope(task, { ref, snapshotId: observation.snapshotId })), controlLost);
        const { task: paused } = await takeover;
        assert.equal(paused.controller, 'human');
        assert.equal(await page.evaluate(() => window.clicks), action === 'browser_click' ? 1 : 0);
        await panel('stop', paused);
      } finally { bench.persist = persist; }
    }
  });

  // Optional local conformance check against an already installed DSH backend.
  // Use only a temporary DSH home. The route above never calls a model.
  const version = process.env.STUDIO_TEST_DSH_ATTACHMENTS;
  if (['03', '04'].includes(version)) await t.test('DSH LocalAttachmentStore round trip', async t => {
    const resolve = createRequire(new URL('../.verification/dsh-' + version + '/package.json', import.meta.url));
    const api = name => import(pathToFileURL(resolve.resolve('@deepseek-ai/' + name)).href);
    const { Context } = await api('cordis');
    const { LocalAttachmentStore } = await api('dsh-attachment-local');
    const ctx = new Context();
    t.after(() => ctx.fiber.dispose());
    const { task, page, point } = await open();
    await panel('vision', task, { enabled: true });
    services.attachments = new LocalAttachmentStore(ctx, { dshHome: path.join(dataDir, 'dsh-home') });
    const seen = await run('browser_see', scope(task));
    const { data } = await services.attachments.readImage(seen.attachment);
    assert.deepEqual(dimensions(data), page.viewportSize());
    assert.deepEqual([seen.width, seen.height], [seen.attachment.width, seen.attachment.height]);
    services.llm.imageRequestTarget = () => ({ width: 540, height: 360, maxImageBytes: 1024 * 1024, imageTargetBytes: 128 * 1024 });
    const small = await run('browser_see', scope(task));
    assert.deepEqual([small.width, small.height], [540, 360]);
    assert.deepEqual(dimensions((await services.attachments.readImage(small.attachment)).data), { width: 540, height: 360 });
    await run('browser_point', scope(task, { shotId: small.shotId, x: Math.floor(point.x / 2), y: Math.floor(point.y / 2) }));
    assert.equal(await page.evaluate(() => window.clicks), 1);
    await panel('stop', task);
  });
});
