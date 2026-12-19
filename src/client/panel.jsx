import React, { useEffect, useRef, useState } from 'react'
import { LiveView } from './live.jsx'

export function Compass({ size = 16 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <circle cx="12" cy="12" r="9.25" />
    <path d="m16.7 7.3-3 6.4-6.4 3 3-6.4z" strokeLinejoin="round" />
    <path d="m10.3 10.3 3.4 3.4 3-6.4Z" fill="currentColor" stroke="none" />
  </svg>
}
const names = {
  created: '开始任务', navigated: '打开页面', selectTab: '切换标签页', fill: '填写页面字段',
  evidence: '保存原文', 'evidence-removed': '移除摘录', report: '导出笔记', handoff: '暂停 AI',
  takeover: '接管页面', resume: '交还 AI', stop: '停止任务', stopped: '连接结束',
  recovered: '保留历史记录', error: '操作需要检查', finish: '完成任务', vision: '更改看图权限',
  move: '浏览页面', controlPage: '操作页面', observe: '查看页面', click: '点击页面',
}
const timeOf = at => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
function site(url) { try { return new URL(url).hostname } catch { return '' } }
function download({ markdown, filename }) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1500)
}

function History({ task, busy, exportNotes }) {
  const sources = task.evidence ?? []
  const timeline = task.timeline ?? []
  return <div className="studio-history">
    {!!sources.length && <details>
      <summary>来源 · {sources.length}</summary>
      {sources.map(item => <div className="studio-quote" key={item.id}>
        <strong>{item.title || site(item.url)}</strong>
        <small>{site(item.url)}</small>
        <blockquote>{item.quote}</blockquote>{item.note && <p>{item.note}</p>}
      </div>)}
      <button disabled={busy} onClick={exportNotes}>导出笔记</button>
    </details>}
    {!!timeline.length && <details>
      <summary>最近操作</summary>
      {timeline.slice(-6).reverse().map(event => <div className="studio-event" key={event.id}>
        <time>{timeOf(event.at)}</time>
        <span>{event.type === 'click' && event.message || names[event.type] || '任务已更新'}</span>
      </div>)}
    </details>}
  </div>
}

function Vision({ enabled, disabled, toggle }) {
  const [checking, setChecking] = useState(false)
  const description = '允许 AI 按需获取网页截图，图片将作为 DSH 附件发给模型。侧栏预览无需开启。'
  return <>
    <button className="studio-quiet studio-vision" disabled={disabled} type="button"
      role="switch" aria-checked={!!enabled} aria-label="允许 AI 看图" title={enabled ? '关闭 AI 看图' : description}
      onClick={() => enabled ? toggle() : setChecking(!checking)}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <path d="M1.4 10Q10-2.5 18.6 10Q10 22.5 1.4 10Z" /><circle cx="10" cy="10" r="2.7" />
      </svg>
      AI 看图<span className="studio-toggle" />
    </button>
    {checking && !enabled && <div className="studio-permission">
      <p>{description}</p>
      <button disabled={disabled} className="studio-primary" onClick={() => { setChecking(false); toggle() }}>允许本任务看图</button>
      <button className="studio-quiet" onClick={() => setChecking(false)}>取消</button>
    </div>}
  </>
}

function Work({ task, tasks, select, busy, act, call, monitor, visible, exportNotes }) {
  const stopped = task.status === 'stopped'
  const human = task.controller === 'human'
  const pending = task.transferring || ['takeover', 'resume', 'stop', 'controlPage'].includes(busy)
  const live = task.status === 'running' && !!task.page?.live
  const input = { taskId: task.id, controlEpoch: task.controlEpoch }
  const locked = !!busy || !!pending
  const status = stopped ? task.completed ? '已完成' : '已停止' : task.status === 'failed' ? '需要检查' :
    pending ? busy === 'controlPage' ? '正在切换页面…' : '正在交接…' :
    human ? task.completed ? '已完成 · 你在操作' : '你在操作 · AI 已暂停' : task.activity || (live ? 'AI 正在浏览' : '准备打开网页…')
  return <>
    <div className="studio-top">
      {tasks.length > 1 ? <select aria-label="切换任务" value={task.id} disabled={locked} onChange={e => select(e.target.value)}>
        {tasks.map(item => <option key={item.id} value={item.id}>{item.title}{item.status === 'stopped' ? ' · 已结束' : ''}</option>)}
      </select> : <h3 title={task.title}>{task.title}</h3>}
      {!stopped && <button disabled={locked} className="studio-quiet" onClick={() => act('stop', input)}>停止</button>}
    </div>
    {live && <LiveView key={task.id + '/' + task.controlEpoch} task={task} call={call} monitor={monitor} visible={visible} disabled={pending}
      control={(command, pageLabel) => act('controlPage', { ...input, command, ...(pageLabel ? { pageLabel } : {}) })} />}
    {task.lastError && <p role="alert">{task.lastError}</p>}
    {live && human && !pending && task.reason && <p className="studio-reason">{task.reason}</p>}
    <div className="studio-actions">
      <span className="studio-status" data-state={stopped ? 'off' : human ? 'user' : 'ai'} title={status}>
        <span>{status}</span>
      </span>
      {live && !human && <button className="studio-primary" disabled={locked} onClick={() => act('takeover', input)}>我来接管</button>}
      {live && human && <div className="studio-return">
        <button className="studio-primary" disabled={locked} onClick={() => act('resume', input)}>交还 AI</button>
        <button disabled={locked} title="交还并在当前 DSH 对话发送继续消息" onClick={() => act('resume', input, true)}>交还并继续</button>
      </div>}
    </div>
    {live && human && <small>「交还并继续」将在当前 DSH 对话发一条消息。</small>}
    {live && <div className="studio-privacy">
      <Vision key={task.controlEpoch} enabled={task.visionEnabled} disabled={locked} toggle={() => act('vision', { ...input, enabled: !task.visionEnabled })} />
    </div>}
    <History task={task} busy={locked} exportNotes={() => exportNotes(input)} />
  </>
}

export function Panel({ snapshot, monitor, tab, composer, call }) {
  const [available, setAvailable] = useState()
  const [selected, select] = useState()
  const [notice, notify] = useState()
  const [busy, setBusy] = useState('')
  const lock = useRef(false)
  const { tasks, loaded, error } = snapshot
  const current = tasks.find(item => item.id === selected) ?? tasks.find(item => item.status !== 'stopped') ?? tasks[0]
  useEffect(() => {
    if (!tab.visible || current) return
    let valid = true
    call('diagnostics').then(value => { if (valid) setAvailable(value.browserAvailable) }, failure => {
      if (valid) notify({ error: true, text: failure.message })
    })
    return () => { valid = false }
  }, [tab.visible, !!current, monitor])
  useEffect(() => { select(tab.navigation.params?.task ?? undefined) }, [tab.navigation.revision])
  useEffect(() => { notify(undefined) }, [selected])
  async function run(name, operation) {
    if (lock.current) return
    lock.current = true
    setBusy(name)
    notify(undefined)
    try { await operation() }
    catch (failure) { notify({ error: true, text: failure.message }) }
    finally {
      await monitor.refresh()
      lock.current = false
      setBusy('')
    }
  }
  function act(action, input, send) {
    return run(action, async () => {
      const result = await call(action, input)
      if (action !== 'resume') return
      if (!send) { notify({ text: '已交还控制权，未发送消息。' }); return }
      try {
        await composer.continueTask(result.task)
        notify({ text: '已交还控制权，继续消息已发送。' })
      } catch {
        notify({ error: true, text: '已交还控制权，请查看原对话，确认继续消息是否送达。' })
      }
    })
  }
  return <div className="studio-panel">
    {(error || notice) && <p className="studio-notice" role={error || notice?.error ? 'alert' : 'status'}>{error || notice?.text}</p>}
    {current ? <Work key={current.id} task={current} tasks={tasks} select={select} busy={busy} act={act}
      call={call} monitor={monitor} visible={tab.visible}
      exportNotes={input => run('report', async () => download(await call('report', input)))} />
      : loaded && <div className="studio-empty">
        <Compass size={38} />
        <h3>在对话里开始浏览</h3>
        <p>告诉 AI 要查什么，航迹会在这里显示网页。需要亲自操作时，点「我来接管」。</p>
        <div className="studio-sample">
          <p>打开 example.com，摘录一段原文并注明来源。</p>
          <button disabled={!!busy} onClick={() => run('draft', () => notify({ text: composer.draft() }))}>填入 DSH 对话</button>
        </div>
        {available === false && <p role="alert">未检测到浏览器。请检查运行 DSH 的电脑上是否已安装 Chrome 或 Edge。</p>}
      </div>}
  </div>
}
