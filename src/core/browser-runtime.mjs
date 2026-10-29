import { access } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkbenchError } from './errors.mjs';

const ELEMENT_SELECTOR = 'a[href],button,input:not([type="hidden"]):not([type="password"]):not([type="file"]),textarea,select,[role="button"],[role="link"],[contenteditable="true"]';

function isLocalAddress(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0'
    || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host)
    || /^(fc|fd)[a-f\d]{2}:/.test(host) || /^fe80:/.test(host);
}

/** Validate navigation URLs. Local development addresses require explicit opt-in. */
export function validateBrowserUrl(value, { allowLocalhost = false } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new WorkbenchError('INVALID_URL', 'Enter a complete http:// or https:// URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new WorkbenchError('INVALID_URL', 'Only HTTP(S) pages without embedded credentials are supported.');
  }
  if (!allowLocalhost && isLocalAddress(url.hostname)) {
    throw new WorkbenchError('LOCAL_ADDRESS_DISABLED', 'Navigation to local/private addresses is disabled. Enable allowLocalhost for an explicitly trusted development site.');
  }
  return url.href;
}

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
    const context = await browser.newContext({ viewport: { width: 1100, height: 720 }, acceptDownloads: false, serviceWorkers: 'block' });
    context.setDefaultTimeout(this.options.actionTimeoutMs ?? 12000);
    const runtime = new PlaywrightTaskRuntime(context, this.options, () => this.runtimes.delete(runtime));
    this.runtimes.add(runtime);
    await runtime.initialize();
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

class PlaywrightTaskRuntime {
  constructor(context, options, onClose) {
    this.context = context;
    this.options = options;
    this.onClose = onClose;
    this.page = null;
    this.pageId = randomUUID();
    this.revision = 0;
    this.snapshots = new Map();
    this.closed = false;
  }

  async initialize() {
    await this.context.route('**/*', async route => {
      const request = route.request();
      if (request.isNavigationRequest()) {
        try { validateBrowserUrl(request.url(), this.options); }
        catch { await route.abort('blockedbyclient'); return; }
      }
      await route.continue();
    });
    this.page = await this.context.newPage();
    this.page.on('framenavigated', frame => {
      if (frame === this.page.mainFrame()) this.revision += 1;
    });
    this.page.on('dialog', dialog => { void dialog.dismiss().catch(() => {}); });
    this.context.on('page', popup => {
      if (popup !== this.page) void popup.close().catch(() => {});
    });
  }

  assertOpen() {
    if (this.closed || this.page?.isClosed() || !this.context.browser()?.isConnected()) throw new WorkbenchError('RUNTIME_DISCONNECTED', 'The task browser is disconnected. Create a new task to continue.', 409);
  }

  async metadata() {
    this.assertOpen();
    return { id: this.pageId, url: this.page.url(), title: await this.page.title(), revision: this.revision, observedAt: new Date().toISOString(), live: true };
  }

  async invalidateSnapshot() {
    const snapshots = [...this.snapshots.values()];
    this.snapshots.clear();
    await Promise.allSettled(snapshots.flatMap(snapshot => [...snapshot.elements.values()].map(item => item.handle.dispose())));
  }

  async navigate(url) {
    this.assertOpen();
    const target = validateBrowserUrl(url, this.options);
    await this.invalidateSnapshot();
    await this.page.goto(target, { waitUntil: 'domcontentloaded', timeout: this.options.navigationTimeoutMs ?? 25000 });
    validateBrowserUrl(this.page.url(), this.options);
    this.revision += 1;
    return this.metadata();
  }

  async observe() {
    this.assertOpen();
    if (!['http:', 'https:'].includes(new URL(this.page.url()).protocol)) throw new WorkbenchError('PAGE_NOT_OPEN', 'Open an HTTP(S) page before observing it.', 409);
    const startRevision = this.revision;
    const startUrl = this.page.url();
    const handles = await this.page.locator(ELEMENT_SELECTOR).elementHandles();
    const elements = new Map();
    for (const handle of handles) {
      if (elements.size >= 120) { await handle.dispose(); continue; }
      let details;
      try { details = await describeElement(handle); }
      catch { await handle.dispose(); continue; }
      if (!details.visible) { await handle.dispose(); continue; }
      const ref = `e${elements.size + 1}`;
      elements.set(ref, { handle, signature: details.signature, role: details.role, name: details.name, ...(details.value !== undefined ? { value: details.value } : {}) });
    }
    const text = (await this.page.locator('body').innerText()).slice(0, 30000);
    const screenshot = await this.page.screenshot({ type: 'png', mask: [this.page.locator('input[type="password"]')], timeout: this.options.actionTimeoutMs ?? 12000 });
    if (startRevision !== this.revision || startUrl !== this.page.url()) {
      await Promise.allSettled([...elements.values()].map(item => item.handle.dispose()));
      throw new WorkbenchError('PAGE_CHANGED', 'The page navigated during observation. Observe again.', 409);
    }
    const snapshotId = randomUUID();
    this.snapshots.set(snapshotId, { id: snapshotId, revision: startRevision, url: startUrl, elements });
    if (this.snapshots.size > 5) {
      const [oldId, old] = this.snapshots.entries().next().value;
      this.snapshots.delete(oldId);
      await Promise.allSettled([...old.elements.values()].map(item => item.handle.dispose()));
    }
    const page = await this.metadata();
    return { ...page, snapshotId, text, elements: [...elements].map(([ref, item]) => ({ ref, role: item.role, name: item.name, ...(item.value !== undefined ? { value: item.value } : {}) })), screenshotDataUrl: `data:image/png;base64,${screenshot.toString('base64')}` };
  }

  async getReferencedElement(snapshotId, ref) {
    this.assertOpen();
    const snapshot = this.snapshots.get(snapshotId);
    const item = snapshot?.elements.get(ref);
    if (!snapshot || !item || snapshot.revision !== this.revision || snapshot.url !== this.page.url()) throw new WorkbenchError('STALE_SNAPSHOT', 'This page reference is no longer current. Observe the page again.', 409);
    let current;
    try { current = await describeElement(item.handle); }
    catch { throw new WorkbenchError('STALE_SNAPSHOT', 'The referenced element was replaced. Observe the page again.', 409); }
    if (!current.visible || current.signature !== item.signature) throw new WorkbenchError('STALE_SNAPSHOT', 'The referenced element changed. Observe the page again.', 409);
    return item.handle;
  }

  async click(ref, snapshotId) {
    const element = await this.getReferencedElement(snapshotId, ref);
    try { await element.click(); }
    catch {
      this.revision += 1;
      await this.invalidateSnapshot();
      throw new WorkbenchError('ACTION_OUTCOME_UNKNOWN', 'The click did not return a confirmed outcome. Observe the page and verify what happened before attempting another action.', 409);
    }
    this.revision += 1;
    await this.invalidateSnapshot();
    return this.metadata();
  }

  async fill(ref, value, snapshotId) {
    const element = await this.getReferencedElement(snapshotId, ref);
    const type = await element.evaluate(node => ({ tag: node.tagName.toLowerCase(), inputType: node.getAttribute('type')?.toLowerCase(), editable: node.isContentEditable }));
    const supportsFill = type.tag === 'textarea' || type.editable || (type.tag === 'input' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'password', 'image'].includes(type.inputType));
    if (type.tag !== 'select' && !supportsFill) throw new WorkbenchError('CAPABILITY_UNAVAILABLE', 'This element does not support filling. Use its supported click action instead.', 409);
    try {
      if (type.tag === 'select') await element.selectOption(value);
      else await element.fill(value);
    } catch {
      this.revision += 1;
      await this.invalidateSnapshot();
      throw new WorkbenchError('ACTION_OUTCOME_UNKNOWN', 'The fill did not return a confirmed outcome. Observe the page before attempting another action.', 409);
    }
    this.revision += 1;
    await this.invalidateSnapshot();
    return this.metadata();
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.invalidateSnapshot();
    try { await this.context.close(); } finally { this.onClose(); }
  }
}

async function describeElement(handle) {
  return handle.evaluate(element => {
    if (!element.isConnected) throw new Error('Element detached');
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const tag = element.tagName.toLowerCase();
    const inputType = element.getAttribute('type')?.toLowerCase() || 'text';
    const inputRole = { submit: 'button', button: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', color: 'colorwell' }[inputType] || 'textbox';
    const role = element.getAttribute('role') || (tag === 'input' ? inputRole : element.isContentEditable ? 'textbox' : ({ a: 'link', button: 'button', textarea: 'textbox', select: 'combobox' }[tag] ?? 'element'));
    const label = element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.getAttribute('placeholder') || element.innerText || element.getAttribute('title') || (role === 'button' && element.value) || element.getAttribute('name') || tag;
    const name = label.replace(/\s+/g, ' ').trim().slice(0, 240);
    return { role, name, visible: box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none', signature: [element.tagName, role, name, element.getAttribute('href'), element.getAttribute('type')].join('|'), ...(('value' in element && element.getAttribute('type') !== 'password') ? { value: String(element.value).slice(0, 2000) } : {}) };
  });
}
