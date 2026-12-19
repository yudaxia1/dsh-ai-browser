import { randomUUID } from 'node:crypto';
import { approvedUrl } from './browser-url.mjs';
import { WorkbenchError } from './errors.mjs';

const keys = new Set([
  'Enter', 'Escape', 'Backspace', 'Delete', 'Tab', 'Shift+Tab', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'ControlOrMeta+A', 'ControlOrMeta+Z',
]);
const errors = {
  INVALID_INPUT: '不支持的网页输入。',
  STALE_FRAME: '页面或控制权已变化，请查看最新画面后再操作。',
  VIEW_UNAVAILABLE: '无法读取网页画面，请检查页面是否可用或恢复默认缩放。',
  TAB_UNAVAILABLE: '当前标签页已关闭。',
  URL_BLOCKED: '该地址不允许在侧栏中显示或操作。',
  ACTION_OUTCOME_UNKNOWN: '操作结果未确认，请先查看页面，避免重复提交。',
};
function failure(code) {
  return new WorkbenchError(code, errors[code], code === 'INVALID_INPUT' ? 400 : 409);
}

// A stalled renderer must not pin the DSH viewer or its disposal hook. Never
// apply a read deadline to a mutation and then retry that mutation.
async function bounded(read, ms = 2500) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(failure('VIEW_UNAVAILABLE')), ms);
  });
  try { return await Promise.race([read, limit]); }
  finally { clearTimeout(timer); }
}

function point(x, y) {
  return [x, y].every(value => Number.isFinite(value) && value >= 0 && value < 1);
}

// Only this closed set of user gestures ever reaches the Playwright Page.
function gesture(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw failure('INVALID_INPUT');
  const { type, x, y, toX, toY, deltaX, deltaY, key, text } = event;
  if (type === 'key' && keys.has(key)) return { type, key };
  if (type === 'text' && typeof text === 'string' && text.length && text.length <= 4096) return { type, text };
  if (point(x, y)) {
    if (type === 'click' || type === 'hover') return { type, x, y };
    if (type === 'drag' && point(toX, toY)) return { type, x, y, toX, toY };
    if (type === 'wheel' && [deltaX, deltaY].every(value => Number.isFinite(value) && Math.abs(value) <= 2000)) {
      return { type, x, y, deltaX, deltaY };
    }
  }
  throw failure('INVALID_INPUT');
}

async function dispatch(page, event, { width, height }) {
  if (event.type === 'text') return page.keyboard.insertText(event.text);
  if (event.type === 'key') return page.keyboard.press(event.key);
  const x = Math.floor(width * event.x), y = Math.floor(height * event.y);
  if (event.type === 'click') return page.mouse.click(x, y);
  await page.mouse.move(x, y);
  if (event.type === 'wheel') return page.mouse.wheel(event.deltaX, event.deltaY);
  if (event.type === 'drag') {
    await page.mouse.down();
    try { await page.mouse.move(Math.floor(width * event.toX), Math.floor(height * event.toY), { steps: 8 }); }
    finally { await page.mouse.up(); }
  }
}

function checkPage(page, local) {
  if (!page || page.isClosed()) throw failure('TAB_UNAVAILABLE');
  if (!approvedUrl(page.url(), local)) throw failure('URL_BLOCKED');
}

async function viewport(page, local) {
  checkPage(page, local);
  const value = await bounded(page.evaluate(() => ({
    url: location.href, doc: performance.timeOrigin, width: innerWidth, height: innerHeight,
    sx: scrollX, sy: scrollY, dpr: devicePixelRatio, scale: window.visualViewport?.scale ?? 1,
  })));
  checkPage(page, local);
  if (!approvedUrl(value.url, local) || value.url !== page.url()) throw failure('URL_BLOCKED');
  if (![value.doc, value.width, value.height, value.sx, value.sy, value.dpr, value.scale].every(Number.isFinite) ||
      value.width < 1 || value.height < 1 || value.dpr <= 0) throw failure('VIEW_UNAVAILABLE');
  return value;
}

function sameLayout(a, b) {
  return !!a && ['url', 'doc', 'width', 'height', 'dpr', 'scale'].every(key => a[key] === b[key]);
}

function matches(a, b) {
  return sameLayout(a, b) && a.sx === b.sx && a.sy === b.sy;
}

function matchesPixels(metadata, current) {
  // CDP's JPEG may be downsampled. Input uses CSS viewport pixels, independent
  // of bitmap size, desktop scaling, Retina DPR, and DSH panel zoom.
  return metadata?.pageScaleFactor === 1 && metadata.offsetTop === 0 &&
    metadata.deviceWidth === current.width && metadata.deviceHeight === current.height &&
    Number.isFinite(metadata.scrollOffsetX) && Number.isFinite(metadata.scrollOffsetY);
}

async function capture(state, metrics) {
  if (!state.session) {
    const image = await state.page.screenshot({ type: 'jpeg', quality: 80, scale: 'css', timeout: 2500 });
    return image.toString('base64');
  }
  const { width, height, sx, sy, dpr } = metrics;
  const clip = { x: sx, y: sy, width, height, scale: Math.min(1, 1600 / width, 1200 / height) / dpr };
  const result = await bounded(state.session.send('Page.captureScreenshot', {
    format: 'jpeg', quality: 80, fromSurface: true, captureBeyondViewport: false, clip,
  }));
  return result.data;
}

// One subscriber per task. CDP ACKs do not wait for the model, the network,
// or JPEG decoding in DSH. Slow clients get only the latest available frame.
export class LiveView {
  constructor(options = {}) {
    this.local = options.allowLocalhost === true;
    this.idleMs = options.viewIdleMs ?? 8000;
    this.maxAgeMs = options.frameMaxAgeMs ?? 7000;
    this.seq = 0;
    this.epoch = 0;
    this.frames = [];
  }

  clear() {
    this.epoch++;
    this.frames.length = 0;
    if (this.state) this.state.pending = undefined;
  }

  async release() {
    const state = this.state;
    this.clear();
    this.state = undefined;
    if (!state) return this.releasing;
    // A quickly reopened panel waits for the previous CDP session to detach.
    this.releasing = this.detach(state);
    return this.releasing;
  }

  async detach(state) {
    clearTimeout(state.timer);
    state.page.off('close', state.closed);
    state.page.off('framenavigated', state.navigated);
    await state.ready;
    if (state.session) {
      if (state.onFrame) state.session.off('Page.screencastFrame', state.onFrame);
      if (state.started) await bounded(state.session.send('Page.stopScreencast'), 500).catch(() => {});
      await bounded(state.session.detach(), 500).catch(() => {});
    }
  }

  touch(state) {
    clearTimeout(state.timer);
    state.timer = setTimeout(state.closed, this.idleMs);
    state.timer.unref();
  }

  async start(state, previous) {
    await previous;
    if (this.state !== state) return;
    try {
      const attaching = state.page.context().newCDPSession(state.page);
      let session;
      try { session = await bounded(attaching); }
      catch (error) {
        // Dispose a late attachment after a transport deadline.
        void attaching.then(late => late.detach()).catch(() => {});
        throw error;
      }
      state.session = session;
      if (this.state !== state) return;
      state.onFrame = ({ sessionId, data, metadata }) => {
        void session.send('Page.screencastFrameAck', { sessionId }).catch(() => { state.streaming = false; });
        if (this.state === state && approvedUrl(state.page.url(), this.local)) {
          state.pending = { data, metadata };
          state.received = true;
        }
      };
      session.on('Page.screencastFrame', state.onFrame);
      state.started = true;
      await bounded(session.send('Page.startScreencast', {
        format: 'jpeg', quality: 78, maxWidth: 1600, maxHeight: 1200, everyNthFrame: 1,
      }));
      state.streaming = true;
      state.startedAt = Date.now();
    } catch {
      // Some transports do not expose screencasting. Capture the same Page.
      state.streaming = false;
    }
  }

  bind(page, label) {
    if (this.state?.page === page && this.state.label === label) return this.state;
    const previous = this.release();
    const state = this.state = { page, label };
    state.closed = () => { if (this.state === state) void this.release(); };
    state.navigated = frame => {
      if (this.state !== state || frame !== page.mainFrame()) return;
      this.clear();
      state.document = undefined;
      if (!approvedUrl(page.url(), this.local)) state.closed();
    };
    page.once('close', state.closed);
    page.on('framenavigated', state.navigated);
    state.ready = this.start(state, previous);
    return state;
  }

  async frame(page, label, after) {
    checkPage(page, this.local);
    const state = this.bind(page, label);
    this.touch(state);
    const epoch = this.epoch;
    try {
      await state.ready;
      if (epoch !== this.epoch) return { unchanged: true };
      const current = await viewport(page, this.local);
      if (epoch !== this.epoch) return { unchanged: true };
      if (current.scale !== 1) throw failure('VIEW_UNAVAILABLE');
      const previous = this.frames.at(-1);
      const pending = state.pending;
      state.pending = undefined;
      const now = Date.now();
      const same = matches(previous?.meta, current);
      // After the first compositor frame, a silent stream normally means a
      // static page. Resync occasionally without continuous screenshot work.
      const streaming = state.streaming && (state.received || now - state.startedAt < 1500);
      let image, meta = current;
      if (pending && streaming && sameLayout(previous?.meta, current) && matchesPixels(pending.metadata, current)) {
        // During motion the compositor may already be ahead of the script, or
        // vice versa. Show its actual scroll position. A later click still has
        // to match the precise viewport the user saw.
        image = pending.data;
        meta = { ...current, sx: pending.metadata.scrollOffsetX, sy: pending.metadata.scrollOffsetY };
      }
      if (!image) {
        if (same && after === previous.seq && !pending &&
            now - previous.at < Math.min(streaming ? 2000 : 250, this.maxAgeMs / 2)) {
          return { unchanged: true };
        }
        image = await capture(state, current);
        // Drop compositor frames queued before the on-demand capture.
        state.pending = undefined;
      }
      const end = await viewport(page, this.local);
      if (epoch !== this.epoch || !sameLayout(current, end)) return { unchanged: true };
      if (meta === current && !matches(current, end)) return { unchanged: true };
      if (typeof image !== 'string' || image.length > 5 * 1024 * 1024 || !image.startsWith('/9j/')) throw failure('VIEW_UNAVAILABLE');
      if (!state.document || state.document.url !== current.url || state.document.doc !== current.doc) {
        state.document = { url: current.url, doc: current.doc, key: randomUUID() };
      }
      if (!matches(previous?.meta, meta)) this.frames.length = 0;
      const seq = ++this.seq;
      this.frames.push({ seq, at: Date.now(), meta });
      if (this.frames.length > 3) this.frames.shift();
      return {
        seq, image, label, documentKey: state.document.key, host: new URL(current.url).host,
        width: current.width, height: current.height, mode: streaming ? 'stream' : 'capture',
      };
    } catch (error) {
      if (epoch !== this.epoch) return { unchanged: true };
      checkPage(page, this.local);
      // A navigation can tear down the JS context just before Playwright
      // reports the new main frame. Let the next read find that document.
      if (/execution context was destroyed|cannot find context with specified id/i.test(error?.message)) {
        this.clear();
        return { unchanged: true };
      }
      if (error instanceof WorkbenchError) throw error;
      throw failure('VIEW_UNAVAILABLE');
    }
  }

  async interact(page, label, seq, event) {
    const input = gesture(event);
    const state = this.state;
    const frame = this.frames.find(item => item.seq === seq);
    if (!frame || state?.page !== page || state.label !== label || Date.now() - frame.at > this.maxAgeMs) {
      throw failure('STALE_FRAME');
    }
    this.touch(state);
    this.clear(); // Single use, even when dispatch fails or the reply is lost.
    const epoch = this.epoch;
    let current;
    try { current = await viewport(page, this.local); }
    catch (error) { throw error instanceof WorkbenchError ? error : failure('STALE_FRAME'); }
    if (epoch !== this.epoch || !matches(frame.meta, current) || page.url() !== current.url) throw failure('STALE_FRAME');
    try {
      await dispatch(page, input, current);
      return { ok: true };
    } catch { throw failure('ACTION_OUTCOME_UNKNOWN'); }
    finally { if (this.state === state) this.clear(); }
  }
}
