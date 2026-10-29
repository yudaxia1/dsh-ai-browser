/** Browser Studio UI. All remote page content is rendered as text or a screenshot. */
const root = document.querySelector('#app');
const config = JSON.parse(document.querySelector('#studio-config')?.textContent || '{}');
const state = { tasks: [], selected: null, observation: null, mode: 'workbench', detail: 'evidence', busy: false, inflight: 0, controlPending: false, diagnostics: null, connected: false };
const eventLabels = { created: '任务已创建', updated: '任务目标已更新', navigated: '已打开页面', click: '已点击页面元素，等待核对结果', fill: '已填写页面字段', evidence: '已保存来源摘录', 'evidence-removed': '已移除来源摘录', report: '已导出资料报告', handoff: '已接管，旧 AI 输入已撤销', resume: '已交还 AI，需要重新观察', stop: '任务已停止', stopped: '页面连接已结束', recovered: '已恢复保存的资料，页面连接未恢复', error: '浏览器操作需要检查' };
const roleLabels = { button: '按钮', link: '链接', textbox: '输入', searchbox: '搜索', combobox: '选项', checkbox: '复选', radio: '单选', slider: '滑块' };
const errorLabels = {
  CONTROL_LOST: '控制权已经变化，请刷新任务状态后再操作。', TASK_NOT_FOUND: '当前会话中找不到这个任务。',
  STALE_SNAPSHOT: '页面元素已变化，请刷新观察后重试。', FRESH_OBSERVATION_REQUIRED: '请先刷新观察，再操作页面。',
  PAGE_CHANGED: '观察时页面发生了跳转，请刷新观察。', PAGE_NOT_OPEN: '请先在这个任务中打开网页。',
  TASK_STOPPED: '这个任务已停止。资料仍保留，可以新建任务继续浏览。',
  BROWSER_NOT_FOUND: '没有找到 Chrome 或 Edge，请查看运行诊断并配置浏览器。',
  RUNTIME_NOT_INSTALLED: '浏览器运行依赖尚未安装，请按照项目说明安装依赖。',
  RUNTIME_DISCONNECTED: '浏览器连接已结束。已保存资料仍可查看，请新建任务继续浏览。',
  BROWSER_OPERATION_FAILED: '浏览器操作失败。请刷新观察，确认页面结果后再决定是否重试。',
  INVALID_QUOTE: '摘录与当前页面原文不一致，请重新观察并选择原文。',
  LOCAL_ADDRESS_DISABLED: '当前未启用本地开发网站访问，请在测试环境明确开启后使用。',
  INVALID_URL: '请输入完整的 http:// 或 https:// 地址，网址中不能包含账号密码。',
  CSRF_REJECTED: '工作台连接已更新，请重新加载页面。', HUMAN_ACTION_REQUIRED: '这个操作需要由你在工作台中完成。',
};
const symbols = {
  compass: 'M12 3 3 21l9-4 9 4-9-18Zm0 5v9',
  plus: 'M12 5v14M5 12h14',
  browser: 'M3 7h18M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM6 5.5h.01M9 5.5h.01',
  book: 'M5 3h13a1 1 0 0 1 1 1v17H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm0 14h14M8 7h7M8 10h5',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  link: 'm10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 0 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0',
  refresh: 'M20 10a8 8 0 1 0-1 8M20 4v6h-6',
  quote: 'M4 6h6v6H7c0 3-1 5-3 6m10-12h6v6h-3c0 3-1 5-3 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  hand: 'M8 12V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-4a2 2 0 0 1 4 0v8c0 5-3 7-7 7-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l2 2Z',
  stop: 'M6 6h12v12H6Z',
  close: 'm6 6 12 12M6 18 18 6',
  clock: 'M12 8v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check: 'm5 12 4 4L19 6',
  file: 'M14 3H5v18h14V8l-5-5Zm0 0v6h5M8 13h8M8 17h6',
  globe: 'M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Zm9 9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
};
function icon(name, size = 18) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) node.setAttribute(key, value);
  const path = document.createElementNS(node.namespaceURI, 'path');
  path.setAttribute('d', symbols[name] || symbols.browser);
  node.append(path);
  return node;
}
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node && !key.startsWith('aria')) node[key] = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
}
function button(label, glyph, callback, kind = 'secondary', extra = {}) {
  return el('button', { type: 'button', className: `btn ${kind}`, onclick: callback, disabled: state.busy, ...extra }, glyph && icon(glyph), el('span', {}, label));
}
function current() { return state.tasks.find(task => task.id === state.selected); }
function shortDate(date) { return date ? new Date(date).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : ''; }
function domain(url) { try { return new URL(url).hostname; } catch { return '尚未打开页面'; } }
function status(task) {
  if (task.status === 'stopped') return ['已停止', 'neutral'];
  if (task.status === 'failed') return ['需要处理', 'warning'];
  if (!task.page) return ['待浏览', 'neutral'];
  return task.controller === 'human' ? ['人工操作', 'success'] : ['AI 操作', 'active'];
}
function notify(message, error = false) {
  const node = el('div', { className: `notification ${error ? 'error' : ''}`, role: error ? 'alert' : 'status' }, icon(error ? 'activity' : 'check'), el('span', {}, message));
  document.querySelector('#notifications').append(node);
  setTimeout(() => node.remove(), error ? 7000 : 3500);
}
async function api(action, input = {}) {
  const response = await fetch(config.apiUrl || '/api/browser-studio', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(config.csrfToken ? { 'X-Studio-CSRF': config.csrfToken } : {}) },
    body: JSON.stringify({ action, input, ...config.scope }),
  });
  const result = await response.json().catch(() => ({ error: { message: '服务返回了无法读取的响应' } }));
  if (!response.ok || result.error) throw new Error(errorLabels[result.error?.code] || (typeof result.error === 'string' ? result.error : result.error?.message) || result.message || `请求失败 (${response.status})`);
  return result;
}
function rememberTask(task) {
  if (!task) return;
  const index = state.tasks.findIndex(value => value.id === task.id);
  if (index < 0) state.tasks.unshift(task); else state.tasks[index] = task;
}
async function run(action, input = {}, { silent = false } = {}) {
  const interrupt = action === 'handoff' || action === 'stop';
  if ((state.busy && !interrupt) || (interrupt && state.controlPending)) return;
  state.inflight += 1;
  if (interrupt) state.controlPending = true;
  state.busy = state.inflight > 0;
  render();
  try {
    const result = await api(action, input);
    rememberTask(result.task);
    if (action === 'create') { state.selected = result.task.id; state.observation = null; }
    if (result.observation && state.selected === result.task?.id) state.observation = { ...result.observation, capturedAt: new Date().toISOString() };
    if (action === 'stop' || action === 'navigate' || action === 'click' || action === 'fill' || action === 'resume') state.observation = null;
    if (action === 'diagnostics') state.diagnostics = result;
    return result;
  } catch (error) { if (!silent) notify(error.message, true); throw error; }
  finally { state.inflight -= 1; if (interrupt) state.controlPending = false; state.busy = state.inflight > 0; render(); }
}
async function safe(action, input = {}, options = {}) { try { return await run(action, input, options); } catch { return undefined; } }
async function refreshTasks() {
  if (state.busy || document.hidden) return;
  try {
    const result = await api('list');
    const changed = JSON.stringify(result.tasks) !== JSON.stringify(state.tasks);
    state.tasks = result.tasks;
    state.connected = true;
    if (!current()) { state.selected = state.tasks[0]?.id || null; state.observation = null; }
    if (changed && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) render();
  } catch { if (state.connected) { state.connected = false; render(); } }
}
function selectTask(taskId) { state.selected = taskId; state.observation = null; state.mode = 'workbench'; render(); }
function tag(text, color = 'neutral') { return el('span', { className: `tag ${color}` }, el('i'), text); }
function viewLink(url, label) {
  try { if (!['http:', 'https:'].includes(new URL(url).protocol)) return el('span', {}, label || url); } catch { return el('span', {}, label || url); }
  return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', className: 'source-link' }, label || domain(url), icon('arrow', 13));
}
function header(title, description, actions = []) {
  return el('header', { className: 'page-header' }, el('div', {}, el('div', { className: 'eyebrow' }, '航迹 / 工作空间'), el('h1', {}, title), el('p', {}, description)), el('div', { className: 'header-actions' }, actions));
}
function pluginToolbar() {
  const picker = state.tasks.length ? el('select', { 'aria-label': '切换浏览任务', onchange: event => selectTask(event.target.value) }, state.tasks.map(task => el('option', { value: task.id, selected: task.id === state.selected }, task.title))) : el('span', { className: 'plugin-placeholder' }, '尚无浏览任务');
  return el('header', { className: 'plugin-toolbar' }, el('div', { className: 'plugin-brand' }, icon('compass', 21), el('strong', {}, '航迹'), el('span', {}, 'AI 浏览器')),
    el('div', { className: 'plugin-task-picker' }, picker),
    button('新建', 'plus', createTaskDialog, 'small'),
    button(state.mode === 'library' ? '浏览器' : '来源', state.mode === 'library' ? 'browser' : 'book', () => { state.mode = state.mode === 'library' ? 'workbench' : 'library'; render(); }, 'small'),
    button(state.mode === 'diagnostics' ? '返回' : '诊断', 'activity', async () => { state.mode = state.mode === 'diagnostics' ? 'workbench' : 'diagnostics'; render(); if (state.mode === 'diagnostics') await safe('diagnostics'); }, 'small'),
    el('span', { className: `plugin-connection ${state.connected ? 'online' : ''}`, title: state.connected ? config.embedded ? '已连接 DSH' : '本地插件预览已连接' : '连接中断', role: 'status' }, state.connected ? config.embedded ? '已连接 DSH' : '本地插件预览已连接' : '连接中断'));
}
function pluginEmpty() {
  return el('main', { className: 'plugin-empty' }, el('div', { className: 'plugin-empty-symbol' }, icon('browser', 38)), el('h1', {}, '在 DSH 里，继续你的浏览任务'), el('p', {}, '打开网页、查看页面并保存来源摘录。', el('br'), '你和 AI 的操作，归属同一个浏览任务。'), button('新建浏览任务', 'plus', createTaskDialog, 'primary'), !config.embedded && el('p', { className: 'preview-note' }, 'DSH 插件界面预览 · AI 工具在 DSH 会话内使用'));
}
async function navigate(url) {
  const task = current();
  if (!task) return;
  const result = await safe('navigate', { taskId: task.id, url, controlEpoch: task.controlEpoch });
  if (result) await safe('observe', { taskId: task.id });
}
function browserPanel(task) {
  const writable = task.controller === 'human' && task.status !== 'stopped';
  const observation = state.observation;
  const stale = observation && task.page && observation.revision !== task.page.revision;
  const address = el('input', { type: 'url', placeholder: '输入网页地址，例如 https://example.com', value: task.page?.url || '', 'aria-label': '网页地址', required: true, disabled: !writable || state.busy });
  const panel = el('section', { className: 'browser-panel' },
    el('div', { className: 'panel-bar' }, el('div', { className: 'panel-title' }, icon('browser'), '浏览器', el('span', { className: 'subtle' }, '独立任务页面')), tag(...status(task))),
    el('form', { className: 'address-bar', onsubmit: event => { event.preventDefault(); void navigate(address.value); } }, el('span', { className: 'address-icon' }, icon('globe', 16)), address, el('button', { type: 'submit', className: 'icon-btn', title: '打开网址', 'aria-label': '打开网址', disabled: !writable || state.busy }, icon('arrow')), button('刷新观察', 'refresh', () => safe('observe', { taskId: task.id }), 'small', { disabled: !task.page || state.busy })),
    el('div', { className: 'browser-screen' }, observation?.screenshotDataUrl ? [el('img', { className: 'page-image', src: observation.screenshotDataUrl, alt: `页面快照：${observation.title || observation.url}` }), stale && el('div', { className: 'stale-overlay' }, '页面已变化，请刷新观察后操作。')] : el('div', { className: 'browser-placeholder' }, el('div', { className: 'placeholder-window' }, icon('browser', 38)), el('h3', {}, task.page ? '页面已连接' : '为这个任务打开一个页面'), el('p', {}, task.page ? '点击“刷新观察”查看当前页面与可用元素。' : '输入网址后，将为这个任务创建独立的浏览器页面。'), !writable && task.controller === 'agent' && button('我来操作', 'hand', () => safe('handoff', { taskId: task.id }), 'secondary'))),
    el('div', { className: 'screen-caption' }, el('span', {}, icon('clock', 13), observation ? `页面快照 · ${shortDate(observation.capturedAt)}` : '尚无页面快照'), el('span', {}, '快照观察 · 非实时视频')),
  );
  if (observation) {
    const elements = observation.elements || [];
    const elementDetails = el('details', { className: 'page-details' }, el('summary', {}, icon('browser', 15), `页面操作 (${elements.length})`, el('span', {}, '选择要点击或填写的内容')),
      el('div', { className: 'element-list' }, elements.length ? elements.map(element => el('div', { className: 'element-row' }, el('span', { className: 'element-role' }, roleLabels[element.role] || '内容'), el('span', { className: 'element-name' }, element.name || element.value || '未命名元素'), button(['textbox', 'searchbox', 'combobox'].includes(element.role) ? '填写' : '点击', null, () => elementAction(task, observation, element), 'tiny', { disabled: !writable || !!stale || state.busy }))) : el('p', { className: 'subtle' }, '当前页面没有可操作内容。')));
    panel.append(elementDetails, el('details', { className: 'page-details' }, el('summary', {}, icon('file', 15), '页面正文', el('span', {}, '选取文本后保存摘录')), el('pre', { className: 'page-text' }, observation.text || '当前页面没有可提取正文。')));
  }
  return panel;
}
function evidenceCard(item, task, { removable = true } = {}) {
  return el('article', { className: 'evidence-card' }, el('div', { className: 'evidence-origin' }, icon('globe', 14), viewLink(item.url, domain(item.url)), removable && button('移除', 'trash', async () => { if (await safe('removeEvidence', { taskId: task.id, evidenceId: item.id })) notify('已移除摘录'); }, 'icon-only', { title: '移除这条摘录', 'aria-label': '移除这条摘录' })), el('h3', {}, item.title || '页面摘录'), el('blockquote', {}, item.quote || item.text || ''), item.note && el('p', { className: 'evidence-note' }, item.note), el('div', { className: 'evidence-date' }, icon('clock', 12), shortDate(item.capturedAt || item.createdAt)));
}
function inspector(task) {
  const evidence = task.evidence || [];
  return el('aside', { className: 'inspector' },
    el('div', { className: 'inspector-heading' }, el('div', {}, el('span', { className: 'section-kicker' }, '从页面到资料'), el('h2', {}, '为结论留下依据')), el('span', { className: 'evidence-total' }, evidence.length)),
    el('div', { className: 'detail-tabs' }, [['evidence', '来源证据'], ['timeline', '操作记录']].map(([id, label]) => el('button', { type: 'button', className: state.detail === id ? 'selected' : '', onclick: () => { state.detail = id; render(); } }, label))),
    el('div', { className: 'inspector-body' }, state.detail === 'evidence' ? evidence.length ? evidence.map(item => evidenceCard(item, task)) : el('div', { className: 'inspector-empty' }, icon('quote', 32), el('h3', {}, '第一条证据，从这里开始'), el('p', {}, '浏览页面后保存一段原文。网址和采集时间会随摘录一同保留。')) : timeline(task)),
    el('div', { className: 'inspector-actions' }, button('保存页面摘录', 'plus', evidenceDialog, 'primary full', { disabled: !state.observation || state.busy || task.status === 'stopped' }), button('导出资料报告', 'download', exportReport, 'full', { disabled: !evidence.length || state.busy }), el('p', {}, '报告整理已保存资料，保留原始来源。')),
  );
}
function timeline(task) {
  return el('ol', { className: 'timeline' }, (task.timeline || []).slice().reverse().map(item => el('li', {}, el('span', { className: 'timeline-dot' }), el('strong', { title: item.message || '' }, eventLabels[item.type] || item.message || item.label || item.type || item.action || '任务更新'), el('time', {}, shortDate(item.at || item.timestamp || item.createdAt)))));
}
function workspace(task) {
  const actions = [task.controller === 'agent' ? button(state.controlPending ? '正在交接…' : '我来操作', 'hand', () => safe('handoff', { taskId: task.id }), 'secondary', { disabled: state.controlPending || task.status === 'stopped' }) : button('交还 AI', 'arrow', async () => { if (await safe('resume', { taskId: task.id })) notify('已交还控制权，可在 DSH 对话中继续任务'); }, 'secondary', { disabled: !config.embedded || state.busy || task.status === 'stopped', title: config.embedded ? '交还控制权后，AI 需重新观察页面' : '在 DSH 会话中可交还 AI' }), button(state.controlPending ? '正在处理…' : '停止', 'stop', () => safe('stop', { taskId: task.id }), 'quiet', { disabled: state.controlPending || task.status === 'stopped' })];
  return el('main', { className: 'main' }, header(task.title, task.goal || '为这次浏览保留目标、资料和行动记录。', actions),
    task.lastError && el('div', { className: 'error-banner', role: 'alert' }, icon('activity'), typeof task.lastError === 'string' ? task.lastError : task.lastError.message),
    state.controlPending && el('div', { className: 'control-banner', role: 'status' }, icon('hand', 15), '已请求停止新操作，正在等待当前操作收尾。'),
    el('div', { className: 'task-context' }, el('span', {}, icon('hand', 14), `当前控制：${task.controller === 'human' ? '你' : 'AI'}`), el('span', {}, icon('book', 14), `${task.evidence?.length || 0} 条来源证据`), el('span', {}, icon('clock', 14), `更新于 ${shortDate(task.updatedAt)}`), !config.embedded && el('span', { className: 'local-preview' }, '独立预览')),
    el('div', { className: 'workspace-grid' }, browserPanel(task), inspector(task)));
}
function library() {
  const items = state.tasks.flatMap(task => (task.evidence || []).map(item => ({ item, task })));
  return el('main', { className: 'main library-main' }, header('来源资料库', `${items.length} 条已保存的来源证据，来自 ${state.tasks.filter(task => task.evidence?.length).length} 个任务。`, [button('新建任务', 'plus', createTaskDialog, 'primary')]), items.length ? el('div', { className: 'library-grid' }, items.map(({ item, task }) => el('div', { className: 'library-item' }, el('button', { type: 'button', className: 'library-task', onclick: () => selectTask(task.id) }, icon('browser', 14), task.title, icon('arrow', 14)), evidenceCard(item, task, { removable: false })))) : el('div', { className: 'big-empty' }, icon('book', 44), el('h2', {}, '探索过的页面，值得被整理'), el('p', {}, '在任务里保存页面摘录，它们就会出现在这里。')));
}
function diagnostics() {
  return el('main', { className: 'main diagnostics-main' }, header('运行诊断', '查看当前服务与浏览器的实际状态。', [button('重新检查', 'refresh', () => safe('diagnostics'))]), el('section', { className: 'diagnostics-card' }, el('div', { className: 'panel-title' }, icon('activity'), '工作台状态', tag(state.connected ? '已连接' : '连接中断', state.connected ? 'success' : 'warning')), el('p', {}, '以下信息来自运行时检查；浏览器尚未启动时不会显示已连接。'), el('pre', {}, state.diagnostics ? JSON.stringify(state.diagnostics, null, 2) : '正在读取诊断信息…')), el('section', { className: 'diagnostics-card' }, el('h2', {}, '首版能力'), el('p', {}, '独立任务页面、页面观察、引用操作、人工控制交接、来源摘录与 Markdown 交付。'), el('p', { className: 'subtle' }, '当前浏览器会话使用独立、临时的账号环境。应用重启保留任务资料，页面连接需要重新建立。')));
}
function render() {
  root.replaceChildren(el('div', { className: `plugin-shell ${config.embedded ? 'embedded' : 'plugin-preview'} ${state.busy ? 'is-busy' : ''}` }, pluginToolbar(), state.mode === 'library' ? library() : state.mode === 'diagnostics' ? diagnostics() : current() ? workspace(current()) : pluginEmpty()));
  document.title = `${current()?.title ? `${current().title} · ` : ''}航迹`;
}
function dialog(title, description, buildForm) {
  const modal = el('dialog', { className: 'modal' });
  const close = () => { modal.close(); modal.remove(); };
  modal.addEventListener('close', () => modal.remove(), { once: true });
  modal.append(el('div', { className: 'modal-heading' }, el('div', {}, el('span', { className: 'section-kicker' }, '航迹 / 任务工作台'), el('h2', {}, title)), button('关闭', 'close', close, 'icon-only', { 'aria-label': '关闭对话框' })), el('p', { className: 'modal-description' }, description), buildForm(close));
  document.body.append(modal);
  modal.showModal();
}
function createTaskDialog() {
  dialog('新建浏览任务', '浏览页面与来源资料会绑定到当前 DSH 会话。', close => {
    const title = el('input', { name: 'title', required: true, maxlength: 120, placeholder: '例如：比较三个产品的插件扩展能力', autofocus: true });
    const goal = el('textarea', { name: 'goal', rows: 3, maxlength: 4000, placeholder: '想弄清什么？最终需要交付什么？' });
    const url = el('input', { name: 'url', type: 'url', placeholder: 'https://…（可选）' });
    const submit = el('button', { type: 'submit', className: 'btn primary' }, '创建任务', icon('arrow', 16));
    const errorLabel = el('p', { className: 'form-error', role: 'alert' });
    return el('form', { className: 'dialog-form', onsubmit: async event => {
      event.preventDefault(); submit.disabled = true; errorLabel.textContent = '';
      try {
        const result = await run('create', { title: title.value.trim(), goal: goal.value.trim() });
        state.mode = 'workbench'; close(); render();
        if (url.value.trim() && result?.task) await navigate(url.value.trim());
      } catch (error) { errorLabel.textContent = error.message; submit.disabled = false; }
    } }, el('label', {}, '任务名称', title), el('label', {}, '任务目标', goal), el('label', {}, '起始页面', url), errorLabel, el('div', { className: 'modal-actions' }, button('取消', null, close), submit));
  });
}
function evidenceDialog() {
  const task = current();
  if (!task || !state.observation) return;
  const selected = window.getSelection()?.toString().trim();
  const initialQuote = selected || state.observation.text?.slice(0, 360) || '';
  dialog('保存一条来源证据', '摘录需要与当前页面原文一致，来源与采集时间由浏览器记录。', close => {
    const quote = el('textarea', { rows: 6, required: true, maxlength: 10000, value: initialQuote });
    const note = el('textarea', { rows: 2, maxlength: 4000, placeholder: '这条资料为什么有用？（可选）' });
    const submit = el('button', { type: 'submit', className: 'btn primary' }, icon('check', 16), '保存摘录');
    return el('form', { className: 'dialog-form', onsubmit: async event => { event.preventDefault(); submit.disabled = true; const result = await safe('addEvidence', { taskId: task.id, quote: quote.value, note: note.value }); if (result) { close(); notify('摘录已保存，来源信息已记录'); } else submit.disabled = false; } }, el('div', { className: 'source-preview' }, icon('globe', 15), domain(state.observation.url)), el('label', {}, '页面原文', quote), el('label', {}, '我的备注', note), el('div', { className: 'modal-actions' }, button('取消', null, close), submit));
  });
}
async function elementAction(task, observation, element) {
  const input = { taskId: task.id, snapshotId: observation.snapshotId, ref: element.ref, controlEpoch: task.controlEpoch };
  if (['textbox', 'searchbox', 'combobox'].includes(element.role)) {
    dialog('填写页面字段', element.name || '请输入字段内容', close => {
      const value = el('input', { required: true, value: element.value || '', autofocus: true });
      return el('form', { className: 'dialog-form', onsubmit: async event => { event.preventDefault(); const result = await safe('fill', { ...input, value: value.value }); if (result) { close(); await safe('observe', { taskId: task.id }); } } }, el('label', {}, element.name || '字段内容', value), el('div', { className: 'modal-actions' }, button('取消', null, close), el('button', { type: 'submit', className: 'btn primary' }, '填写')));
    });
  } else if (await safe('click', input)) await safe('observe', { taskId: task.id });
}
async function exportReport() {
  const task = current();
  if (!task) return;
  const result = await safe('report', { taskId: task.id });
  if (!result?.markdown) return;
  const url = URL.createObjectURL(new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' }));
  const anchor = el('a', { href: url, download: result.filename || 'browser-studio-report.md' });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('资料报告已导出');
}
async function bootstrap() {
  render();
  try { const result = await api('list'); state.tasks = result.tasks; state.selected = result.tasks[0]?.id || null; state.connected = true; render(); }
  catch (error) { notify(`工作台连接失败：${error.message}`, true); render(); }
  setInterval(refreshTasks, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshTasks(); });
}
void bootstrap();
