import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startServer } from '../src/dev/server.mjs';
import { discoverBrowser } from '../src/core/browser-runtime.mjs';
import { createFixtureSite } from './fixtures/site.mjs';

test('human UI creates a real task, observes a page, saves evidence and downloads source notes', { timeout: 90000 }, async t => {
  const discovered = await discoverBrowser(process.env.STUDIO_BROWSER_PATH ? { executablePath: process.env.STUDIO_BROWSER_PATH } : {});
  if (!discovered.browserAvailable) { t.skip('Chrome/Edge is required for the real UI workflow'); return; }
  const directory = await mkdtemp(path.join(tmpdir(), 'studio-ui-'));
  const fixture = await createFixtureSite();
  const app = await startServer({ port: 0, dataDir: directory, browserOptions: { executablePath: discovered.executablePath, allowLocalhost: true, headless: true } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: discovered.executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, colorScheme: 'light' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${app.origin}/browser-studio/`);
    await page.getByRole('status').filter({ hasText: '本地插件预览已连接' }).waitFor();
    const artifacts = path.resolve('artifacts');
    await mkdir(artifacts, { recursive: true });
    await page.screenshot({ path: path.join(artifacts, 'studio-welcome.png'), fullPage: true });
    await page.getByRole('button', { name: '新建浏览任务', exact: true }).click();
    await page.getByLabel('任务名称', { exact: true }).fill('浏览器扩展能力研究');
    await page.getByLabel('任务目标', { exact: true }).fill('采集可追溯的原文，验证浏览到报告的完整流程。');
    await page.getByLabel('起始页面', { exact: true }).fill(fixture.url);
    await page.getByRole('button', { name: '创建任务', exact: true }).click();
    await page.locator('.page-image').waitFor({ timeout: 45000 });
    await page.getByRole('button', { name: '保存页面摘录', exact: true }).click();
    await page.getByLabel('页面原文', { exact: true }).fill('Alpha Studio stores research evidence with source links and capture times.');
    await page.getByLabel('我的备注', { exact: true }).fill('已核对页面原文，作为后续对比的来源依据。');
    await page.getByRole('button', { name: '保存摘录', exact: true }).click();
    await page.locator('.evidence-card').waitFor();
    assert.equal(await page.locator('.evidence-card').count(), 1);
    assert.match(await page.locator('.evidence-card').innerText(), /Alpha Studio stores research evidence/);
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出资料报告', exact: true }).click();
    const download = await downloadEvent;
    const markdown = await readFile(await download.path(), 'utf8');
    assert.match(markdown, /浏览器扩展能力研究/);
    assert.ok(markdown.includes(fixture.url));
    assert.match(markdown, /Alpha Studio stores research evidence/);
    assert.match(markdown, /已核对页面原文/);
    await page.screenshot({ path: path.join(artifacts, 'studio-workbench.png'), fullPage: true });
    await page.getByRole('button', { name: '来源', exact: true }).click();
    assert.equal(await page.locator('.library-grid .evidence-card').count(), 1);
    await page.getByRole('button', { name: /浏览器扩展能力研究/ }).first().click();
    await page.getByRole('button', { name: '操作记录', exact: true }).click();
    assert.ok(await page.locator('.timeline li').count() >= 3);
    await page.setViewportSize({ width: 480, height: 960 });
    await page.getByLabel('切换浏览任务', { exact: true }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert.equal(overflow, false, 'The DSH narrow sidebar layout must not overflow horizontally');
    await page.screenshot({ path: path.join(artifacts, 'studio-narrow.png'), fullPage: true });
    await page.getByLabel('网页地址', { exact: true }).fill(`${fixture.url}/slow`);
    await page.getByRole('button', { name: '打开网址', exact: true }).click();
    for (let attempt = 0; !fixture.requests.some(item => item.pathname === '/slow') && attempt < 50; attempt += 1) await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(fixture.requests.some(item => item.pathname === '/slow'));
    const stopButton = page.getByRole('button', { name: '停止', exact: true });
    assert.equal(await stopButton.isEnabled(), true, 'Stop must remain available during a slow manual navigation');
    await stopButton.click();
    await page.getByText('已请求停止新操作，正在等待当前操作收尾。', { exact: true }).waitFor();
    fixture.releaseSlowResponses();
    await page.locator('.browser-panel .tag').filter({ hasText: '已停止' }).waitFor();
    assert.deepEqual(errors, [], 'UI should not throw browser JavaScript errors');
    const saved = JSON.parse(await readFile(path.join(directory, 'tasks.json'), 'utf8'));
    assert.equal(saved.tasks.length, 1);
    assert.equal(saved.tasks[0].evidence.length, 1);
    await context.close();
  } finally {
    fixture.releaseSlowResponses();
    try { await browser?.close(); }
    finally {
      try { await app.close(); }
      finally {
        await fixture.close();
        assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
        assert.ok(path.basename(directory).startsWith('studio-ui-'));
        await rm(directory, { recursive: true, force: true });
      }
    }
  }
});
