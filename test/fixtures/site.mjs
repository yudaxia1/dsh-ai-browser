import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font:18px/1.6 system-ui,sans-serif;margin:32px;max-width:960px;color:#183741}a{color:#146c72}label{display:block;margin:16px 0}input,textarea,button{font:inherit;padding:8px}iframe{display:block;width:90%;height:180px;border:1px solid #aac}</style></head><body>${body}</body></html>`;

const home = page('航迹本地研究资料', `
<main><h1>Local Research Fixture</h1>
<article><h2>Alpha Studio</h2><p id="fact">Alpha Studio stores research evidence with source links and capture times.</p>
<p>价格示例：标准版每月 12 单位。此处为虚构测试资料。</p></article>
<nav><a href="/details">查看 Beta 资料</a> <a href="/frame">查看内嵌资料</a></nav>
<button id="reveal" type="button">显示补充资料</button><p id="extra"></p>
<form action="/submit" method="post"><label>研究员 <input name="researcher" aria-label="研究员" autocomplete="off"></label>
<label>研究备注 <textarea name="notes" aria-label="研究备注"></textarea></label><button type="submit">提交测试备注</button></form></main>
<script>document.querySelector('#reveal').addEventListener('click',()=>{document.querySelector('#extra').textContent='补充资料已经更新，旧快照必须重新观察。';});</script>`);

/** Starts an isolated, deterministic website for real browser tests. */
export async function createFixtureSite() {
  const submissions = [];
  const requests = [];
  const slowResponses = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    requests.push({ method: request.method, pathname: url.pathname });
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (url.pathname === '/') return response.end(home);
    if (url.pathname === '/slow') {
      await new Promise(resolve => slowResponses.push(resolve));
      return response.end(page('可控慢页面', '<h1>Slow navigation completed</h1><p>这个页面由测试代码明确释放，用于验证接管期间的排队动作。</p>'));
    }
    if (url.pathname === '/write-cookie') {
      response.setHeader('Set-Cookie', `fixture_session=${encodeURIComponent(url.searchParams.get('value') ?? 'A')}; Path=/; SameSite=Lax`);
      return response.end(page('测试 Cookie 已写入', '<h1>Fixture cookie written</h1>'));
    }
    if (url.pathname === '/read-cookie') {
      const hasCookie = /(?:^|;\s*)fixture_session=/.test(request.headers.cookie ?? '');
      return response.end(page('任务存储隔离', `<h1>${hasCookie ? 'Fixture account is present' : 'No fixture account'}</h1>`));
    }
    if (url.pathname === '/details') {
      return response.end(page('Beta 资料', '<main><h1>Beta Studio</h1><p>Beta Studio exports Markdown evidence notes.</p><p>Beta 标准版每月 18 单位，价格为虚构测试数据。</p><a href="/">返回资料首页</a></main>'));
    }
    if (url.pathname === '/frame') {
      return response.end(page('内嵌资料', '<main><h1>嵌套资料容器</h1><p>这里测试 iframe 的真实浏览器行为。</p><iframe title="内嵌来源" src="/embedded"></iframe><a href="/">返回资料首页</a></main>'));
    }
    if (url.pathname === '/embedded') {
      return response.end(page('内嵌来源', '<article><h1>Embedded Source</h1><p>Nested source evidence has its own frame identity.</p></article>'));
    }
    if (url.pathname === '/submit' && request.method === 'POST') {
      let body = '';
      for await (const chunk of request) body += chunk.toString();
      const data = new URLSearchParams(body);
      submissions.push({ researcher: data.get('researcher'), notes: data.get('notes') });
      return response.end(page('测试备注已收到', '<main><h1>测试备注已收到</h1><p>Research submission was accepted exactly once.</p><a href="/">返回资料首页</a></main>'));
    }
    response.statusCode = 404;
    response.end(page('未找到', '<h1>Fixture page not found</h1>'));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    submissions,
    requests,
    releaseSlowResponses() {
      for (const release of slowResponses.splice(0)) release();
    },
    async close() {
      for (const release of slowResponses.splice(0)) release();
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}
