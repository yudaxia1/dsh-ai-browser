import { access } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkbenchError } from './errors.mjs';
import { approvedUrl, validateBrowserUrl } from './browser-url.mjs';

import { LiveView } from './live-view.mjs';

function browserCandidates() {
  if (process.platform === 'win32') {
    return [
      process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ].filter(Boolean);
  }
  if (process.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/google/chrome/chrome'];
}

/** Discover a browser without reading user profiles or launching any process. */
export async function discoverBrowser(options = {}) {
  const candidates = [...new Set(options.executablePath ? [path.resolve(options.executablePath)] : browserCandidates())];
  for (const candidate of candidates) {
    try { await access(candidate); return { browserAvailable: true, executablePath: candidate, candidates }; }
    catch { /* Probe the next executable; no profile directories are accessed. */ }
  }
  return { browserAvailable: Boolean(options.channel), executablePath: null, channel: options.channel ?? null, candidates };
}

/** Share one owned Chromium process while keeping each task in a private context. */
export class BrowserRuntimePool {
  constructor(options = {}) {
    this.options = options;
    this.browser = null;
    this.launching = null;
    this.closed = false;
    this.runtimes = new Set();
  }

  async getBrowser() {
    if (this.closed) throw new WorkbenchError('WORKBENCH_CLOSED', 'The browser workbench has stopped.', 503);
    if (this.browser?.isConnected()) return this.browser;
    if (!this.launching) this.launching = (async () => {
      const discovered = await discoverBrowser(this.options);
      if (!discovered.browserAvailable) throw new WorkbenchError('BROWSER_NOT_FOUND', 'Install Chrome/Edge or configure a browser executablePath.', 503);
      let chromium;
      try { ({ chromium } = await import('playwright-core')); }
      catch { throw new WorkbenchError('RUNTIME_NOT_INSTALLED', 'playwright-core is missing. Install this product’s dependencies first.', 503); }
      const browser = await chromium.launch({
        ...(discovered.executablePath ? { executablePath: discovered.executablePath } : { channel: this.options.channel }),
        headless: this.options.headless !== false,
        timeout: this.options.launchTimeoutMs ?? 20000,
      });
      if (this.closed) { await browser.close(); throw new WorkbenchError('WORKBENCH_CLOSED', 'The browser workbench has stopped.', 503); }
      this.browser = browser;
      return browser;
    })().finally(() => { this.launching = null; });
    return this.launching;
  }

  async create() {
    const browser = await this.getBrowser();
    const context = await browser.newContext({ viewport: { width: 1080, height: 720 }, acceptDownloads: false, serviceWorkers: 'block' });
    context.setDefaultTimeout(this.options.actionTimeoutMs ?? 12000);
    const runtime = new PlaywrightTaskRuntime(context, this.options, () => this.runtimes.delete(runtime));
    this.runtimes.add(runtime);
    try { await runtime.initialize(); } catch (error) { await runtime.close(); throw error; }
    return runtime;
  }

  async diagnostics() {
    return { ...(await discoverBrowser(this.options)), browserVersion: this.browser?.isConnected() ? this.browser.version() : null, activeContexts: this.runtimes.size, backend: 'playwright-core', headless: this.options.headless !== false, allowLocalhost: Boolean(this.options.allowLocalhost) };
  }

  async dispose() {
    this.closed = true;
    await Promise.allSettled([...this.runtimes].map(runtime => runtime.close()));
    if (this.launching) { try { await this.launching; } catch { /* A concurrent launch closes itself after detecting shutdown. */ } }
    if (this.browser) await this.browser.close();
    this.browser = null;
  }
}

const sensitive = 'input[type=password],input[type=file],input[autocomplete~=one-time-code i],input[autocomplete*="cc-" i],input[autocomplete~=current-password i],input[autocomplete~=new-password i]';
const controls = 'a[href],button,input,textarea,select,summary,[tabindex],[role],[contenteditable=true]';
const fail = (code, message) => new WorkbenchError(code, message, 409);
const stale = () => fail('STALE_SNAPSHOT', 'The page or element changed. Observe it again.');
const disconnected = () => fail('RUNTIME_DISCONNECTED', 'This task has lost its browser.');

// Runs in the page once per frame. Keep handles for the exact nodes returned
// here, so a later React render cannot redirect a click to a replacement.
function describe(target) {
  function inspect(node) {
    if (!node.isConnected || node.matches('input[type="hidden" i],input[type="file" i],input[type="password" i],input[autocomplete~=one-time-code i],input[autocomplete*="cc-" i],input[autocomplete~=current-password i],input[autocomplete~=new-password i]')) return;
    const tag = node.localName;
    const type = node.type || '';
    const roles = { submit: 'button', button: 'button', reset: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', search: 'searchbox' };
    const role = node.getAttribute('role') || (node.isContentEditable ? 'textbox' : tag === 'input' ? roles[type] || 'textbox' :
      ({ a: 'link', button: 'button', textarea: 'textbox', select: 'combobox', summary: 'button' })[tag]);
    if (!role || !/^(button|checkbox|radio|link|combobox|tab|menuitem|option|switch|searchbox|textbox|slider|spinbutton|treeitem|listbox|menuitemcheckbox|menuitemradio)$/.test(role)) return;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height || !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
    const labelled = node.getAttribute('aria-labelledby')?.split(/\s+/).map(id => node.ownerDocument.getElementById(id)?.textContent).join(' ');
    const raw = node.getAttribute('aria-label') || labelled || node.labels?.[0]?.innerText || node.placeholder ||
      (tag !== 'select' && !node.isContentEditable && tag !== 'textarea' && node.innerText) ||
      node.title || (role === 'button' && tag === 'input' && node.value) || node.name || tag;
    const name = String(raw).replace(/\s+/gu, ' ').trim().slice(0, 160);
    if (['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(role) && /password|passcode|one.time.code|密码|口令|验证码|cvv|cvc/i.test(name)) return;
    const visible = box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
    const disabled = node.matches(':disabled,[aria-disabled=true]');
    const choices = tag === 'select' ? [...node.options].slice(0, 24).map(opt => opt.label.slice(0, 70)) : undefined;
    return { role, name, visible, disabled, choices, signature: JSON.stringify([tag, type, role, name, node.getAttribute('href'), disabled]) };
  }
  if (target?.nodeType === 1) return inspect(target);
  const found = [];
  let budget = 4000;
  const roots = [document];
  for (const root of roots) {
    for (const node of root.querySelectorAll(target.controls)) {
      if (budget-- <= 0) break;
      const item = inspect(node);
      if (item && (!target.query || item.name.toLowerCase().includes(target.query))) found.push({ node, item });
    }
    if (budget <= 0) break;
    if (roots.length < 30) {
      for (const node of root.querySelectorAll('*')) {
        if (node.shadowRoot) roots.push(node.shadowRoot);
        if (roots.length >= 30) break;
      }
    }
  }
  const visibleFirst = found.sort((a, b) => Number(b.item.visible) - Number(a.item.visible)).slice(0, target.limit);
  return { items: visibleFirst.map(row => row.item), nodes: visibleFirst.map(row => row.node) };
}

async function scan(frame, query, limit) {
  const group = await frame.evaluateHandle(describe, { controls, query, limit });
  const nodes = await group.getProperty('nodes');
  try {
    const [items, handles] = await Promise.all([group.evaluate(batch => batch.items), nodes.getProperties()]);
    return items.map((item, index) => ({ ...item, handle: handles.get(String(index)).asElement() }));
  } finally {
    await Promise.allSettled([nodes.dispose(), group.dispose()]);
  }
}

const viewport = () => [location.href, performance.timeOrigin, innerWidth, innerHeight, scrollX, scrollY, window.visualViewport?.scale];

class PlaywrightTaskRuntime {
  constructor(context, options, onClose) {
    this.context = context;
    this.options = options;
    this.onClose = onClose;
    this.view = new LiveView(options);
    this.tabs = new Map();
    this.counter = 0;
    this.revision = 0;
    this.closed = false;
  }

  async initialize() {
    await this.context.route('**/*', route => {
      const url = route.request().url();
      if (!approvedUrl(url, this.options.allowLocalhost)) return route.abort('blockedbyclient');
      return route.continue();
    });
    this.context.on('page', page => this.track(page));
    this.track(await this.context.newPage());
  }

  track(page) {
    if (this.closed || [...this.tabs.values()].some(t => t.page === page)) return;
    if (this.tabs.size >= 12) { void page.close().catch(() => {}); return; }
    const label = 'p' + ++this.counter;
    const tab = { label, id: randomUUID(), page };
    this.tabs.set(label, tab);
    const activate = () => {
      if (this.closed || !this.tabs.has(label)) return;
      this.current = tab;
      this.changed();
    };
    if (!this.current) activate();
    page.on('dialog', dialog => { void dialog.dismiss().catch(() => {}); });
    page.on('framenavigated', frame => {
      if (frame !== page.mainFrame()) {
        if (this.current === tab) this.visual = null;
        return;
      }
      if (this.current === tab) this.changed();
      else if (tab.popup && approvedUrl(page.url(), this.options.allowLocalhost)) { tab.popup = false; activate(); }
      this.onTabsChanged?.();
    });
    if (this.current !== tab) {
      tab.popup = true;
      if (approvedUrl(page.url(), this.options.allowLocalhost)) { tab.popup = false; activate(); }
    }
    page.on('close', () => {
      this.tabs.delete(label);
      if (this.current === tab) {
        this.current = [...this.tabs.values()].at(-1);
        this.changed();
      }
      this.onTabsChanged?.();
    });
    this.onTabsChanged?.();
  }

  changed() {
    this.revision++;
    this.view.clear();
    this.visual = null;
  }

  assertOpen() {
    if (this.closed || !this.current || this.current.page.isClosed() || !this.context.browser()?.isConnected()) throw disconnected();
    return this.current.page;
  }

  readable() {
    const page = this.assertOpen();
    validateBrowserUrl(page.url(), this.options);
    return page;
  }

  async metadata() {
    const page = this.readable();
    const { id, label } = this.current;
    const tabs = await Promise.all([...this.tabs.values()].map(async tab => {
      const url = tab.page.url();
      const allowed = approvedUrl(url, this.options.allowLocalhost);
      const title = allowed ? await tab.page.title().catch(() => '') : '';
      return { label: tab.label, active: tab.page === page, url: allowed ? url : '', title: title.slice(0, 300) };
    }));
    const selected = tabs.find(t => t.active);
    if (!selected || !selected.url || page !== this.current?.page) throw fail('PAGE_CHANGED', 'The selected tab changed. Observe again.');
    return { id, label, url: selected.url, title: selected.title, tabs, revision: this.revision, observedAt: new Date().toISOString(), live: true };
  }

  async invalidateSnapshot() {
    const previous = this.snapshot;
    this.snapshot = this.visual = null;
    if (previous) await Promise.allSettled([...previous.elements.values()].map(item => item.handle.dispose()));
  }

  async navigate(url, authorize) {
    const page = this.assertOpen();
    const target = validateBrowserUrl(url, this.options);
    await this.invalidateSnapshot();
    authorize?.();
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: this.options.navigationTimeoutMs ?? 25000 });
    return this.metadata();
  }

  async selectTab(label, authorize) {
    const tab = this.tabs.get(label);
    if (!tab || tab.page.isClosed()) throw fail('TAB_UNAVAILABLE', 'Choose an existing tab label in this task.');
    validateBrowserUrl(tab.page.url(), this.options);
    await this.invalidateSnapshot();
    authorize?.();
    this.current = tab;
    this.changed();
    return this.metadata();
  }

  async control(command, label, authorize) {
    if (command === 'tab') return this.selectTab(label);
    if (!['back', 'forward', 'reload'].includes(command)) throw fail('INVALID_INPUT', 'Unsupported browser command.');
    const page = this.assertOpen();
    await this.invalidateSnapshot();
    const method = { back: 'goBack', forward: 'goForward', reload: 'reload' }[command];
    authorize?.();
    await page[method]({ waitUntil: 'domcontentloaded' });
    this.changed();
    return this.metadata();
  }

  async observe({ query = '', limit = 100, textLimit = 30000 } = {}) {
    const page = this.readable();
    const revision = this.revision;
    const elements = new Map(), text = [];
    await this.invalidateSnapshot();
    try {
      for (const frame of page.frames().slice(0, 12)) {
        if (!approvedUrl(frame.url(), this.options.allowLocalhost)) continue;
        const body = await frame.evaluate(max => (document.body?.innerText || '').slice(0, max), textLimit + 1).catch(() => '');
        if (body) text.push(frame === page.mainFrame() ? body : '\n[iframe] ' + body);
        if (elements.size >= limit) continue;
        const list = await scan(frame, query.toLowerCase(), limit - elements.size);
        for (const { handle, signature, ...item } of list) {
          const ref = 'e' + (elements.size + 1);
          elements.set(ref, { handle, signature, info: { ref, ...item, ...(frame !== page.mainFrame() ? { frame: new URL(frame.url()).host } : {}) } });
        }
      }
      const info = await this.metadata();
      if (revision !== this.revision || page !== this.current.page) throw stale();
      const snapshotId = randomUUID();
      this.snapshot = { snapshotId, revision, elements };
      const body = text.join('\n');
      return { ...info, snapshotId, text: body.slice(0, textLimit), textTruncated: body.length > textLimit,
        elements: [...elements.values()].map(e => e.info), elementLimitReached: elements.size === limit };
    } catch (error) {
      await Promise.allSettled([...elements.values()].map(e => e.handle.dispose()));
      throw error;
    }
  }

  async reference(ref, snapshotId) {
    this.readable();
    const snapshot = this.snapshot;
    const item = snapshot?.elements.get(ref);
    if (!item || snapshot.snapshotId !== snapshotId || snapshot.revision !== this.revision) throw stale();
    const current = await item.handle.evaluate(describe).catch(() => undefined);
    if (!current || current.disabled || current.signature !== item.signature || this.revision !== snapshot.revision) throw stale();
    return item.handle;
  }

  async action(run) {
    try {
      await run();
      this.changed();
      return await this.metadata();
    } catch (error) {
      if (error instanceof WorkbenchError) throw error;
      throw fail('ACTION_OUTCOME_UNKNOWN', 'Inspect the current page before any further input. Do not repeat this action automatically.');
    } finally { await this.invalidateSnapshot(); }
  }

  async click(ref, snapshotId, _label, authorize) {
    const handle = await this.reference(ref, snapshotId);
    return this.action(async () => {
      const box = await handle.boundingBox();
      authorize?.();
      if (box) this.point(box.x + box.width / 2, box.y + box.height / 2);
      await handle.click();
    });
  }

  async fill(ref, value, snapshotId, authorize) {
    const handle = await this.reference(ref, snapshotId);
    const select = await handle.evaluate(node => node.localName === 'select');
    return this.action(async () => {
      authorize?.();
      if (select) await handle.selectOption({ label: value });
      else await handle.fill(value);
    });
  }

  point(x, y) {
    const size = this.current.page.viewportSize();
    if (x >= 0 && y >= 0 && x < size.width && y < size.height) {
      this.pointer = { x: x / size.width, y: y / size.height, at: new Date().toISOString() };
    }
  }

  async move(command, amount, authorize) {
    const page = this.readable();
    authorize?.();
    if (['back', 'forward', 'reload'].includes(command)) return this.control(command, undefined, authorize);
    if (command === 'scroll') {
      if (!Number.isInteger(amount) || !amount || Math.abs(amount) > 3000) throw fail('INVALID_INPUT', 'Scroll between -3000 and 3000 CSS pixels.');
      return this.action(async () => {
        const { width, height } = page.viewportSize();
        await page.mouse.move(width / 2, height / 2);
        authorize?.();
        await page.mouse.wheel(0, amount);
        // Background tabs may stop scheduling animation frames.
        await Promise.race([
          page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))),
          new Promise(resolve => setTimeout(resolve, 150)),
        ]);
      });
    }
    if (!['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Home', 'End'].includes(command)) throw fail('INVALID_INPUT', 'Unsupported key.');
    return this.action(() => page.keyboard.press(command));
  }

  async screenshot() {
    const page = this.readable();
    const revision = this.revision;
    const before = await page.evaluate(viewport);
    const data = await page.screenshot({ type: 'jpeg', quality: 82, scale: 'css',
      mask: page.frames().map(frame => frame.locator(sensitive)), timeout: 4500 });
    if (page !== this.current.page || revision !== this.revision || JSON.stringify(before) !== JSON.stringify(await page.evaluate(viewport))) throw stale();
    const shotId = randomUUID();
    const visual = this.visual = { shotId, before, revision, at: Date.now(), ...page.viewportSize() };
    // DSH may send fewer pixels than the source attachment to a model.
    // Bind only the dimensions prepared by the host, never model arguments.
    const project = (width, height) => {
      if (this.visual !== visual || ![width, height].every(n => Number.isSafeInteger(n) && n > 0)) throw stale();
      Object.assign(visual, { width, height });
    };
    return { shotId, data, project, ...page.viewportSize() };
  }

  async pointAction(shotId, x, y, authorize) {
    const page = this.readable();
    const shot = this.visual;
    if (!shot || shot.shotId !== shotId || this.revision !== shot.revision || Date.now() - shot.at > 60000 ||
        JSON.stringify(shot.before) !== JSON.stringify(await page.evaluate(viewport))) throw stale();
    const { width, height } = page.viewportSize();
    if (![x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= shot.width || y >= shot.height) throw fail('INVALID_INPUT', 'Use coordinates in screenshot pixels.');
    x = Math.floor((x + 0.5) * width / shot.width);
    y = Math.floor((y + 0.5) * height / shot.height);
    const safe = await page.evaluate(({ x, y, sensitive }) => {
      const node = document.elementFromPoint(x, y);
      return !!node && !node.closest(sensitive + ',iframe,frame');
    }, { x, y, sensitive });
    authorize?.();
    if (!safe || this.visual !== shot) throw stale();
    this.point(x, y);
    return this.action(() => page.mouse.click(x, y));
  }

  async frame(after) {
    const page = this.readable();
    const label = this.current.label;
    const value = await this.view.frame(page, label, after);
    if (page !== this.current?.page) return { unchanged: true };
    return value;
  }

  releaseView() { return this.view.release(); }

  async interact(seq, event) {
    const page = this.readable();
    const result = await this.view.interact(page, this.current.label, seq, event);
    await this.invalidateSnapshot();
    return result;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.view.release().catch(() => {});
    await this.invalidateSnapshot();
    try { await this.context.close(); } finally { this.onClose(); }
  }
}
