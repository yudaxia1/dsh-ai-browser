import React, { useLayoutEffect, useRef, useState } from 'react'
import { imagePoint, liveSession, remoteKey, wheelEvent } from './live-input.mjs'

const lostControl = new Set(['CONTROL_LOST', 'RUNTIME_DISCONNECTED', 'TASK_NOT_FOUND', 'TASK_STOPPED'])
const viewErrors = {
  VIEW_UNAVAILABLE: '请检查网页是否可用，并将页面缩放恢复为默认值。',
  URL_BLOCKED: '当前页面地址不在允许范围内，已停止显示。',
  TAB_UNAVAILABLE: '当前标签页已关闭或无法查看。',
  INPUT_BACKLOG: '操作积压，已停止发送。请重新查看页面。',
}
const stop = event => event.stopPropagation()

const arrows = {
  back: ['后退', 'm14 4-6 6 6 6'],
  forward: ['前进', 'm7 4 6 6-6 6'],
  reload: ['刷新', 'M16 9a6.4 6.4 0 1 0-.9 4M16 4v5h-5'],
}

function Pointer({ point }) {
  const [show, setShow] = useState(false)
  useLayoutEffect(() => {
    const elapsed = Date.now() - Date.parse(point?.at)
    if (!Number.isFinite(elapsed) || elapsed > 2500) { setShow(false); return }
    setShow(true)
    const timeout = setTimeout(() => setShow(false), 2500 - Math.max(0, elapsed))
    return () => clearTimeout(timeout)
  }, [point?.at])
  if (!show || !(point?.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return null
  return <span key={point.at} aria-hidden="true" className="studio-pointer" style={{ left: point.x * 100 + '%', top: point.y * 100 + '%' }}>
    <svg width="21" height="24" viewBox="0 0 21 24"><path d="M2 2 18 13l-7 .6-3.7 7Z" stroke="white" strokeWidth="1.5" strokeLinejoin="round" fill="currentColor" /></svg>
  </span>
}

export function LiveView({ task, call, monitor, visible, disabled, control }) {
  const editable = task.controller === 'human'
  const enabled = visible && !disabled && !task.transferring && task.status === 'running' && task.page?.live && (editable || task.controller === 'agent')
  const rpc = useRef(call)
  const image = useRef(null), input = useRef(null), session = useRef(null)
  const composing = useRef(false)
  const pointer = useRef(null)
  const suppressClick = useRef(false)
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(false)
  const [attempt, retry] = useState(0)
  useLayoutEffect(() => { rpc.current = call }, [call])

  useLayoutEffect(() => {
    const page = image.current
    const field = input.current
    function defocus() {
      if (pointer.current) suppressClick.current = true
      pointer.current = null
      composing.current = false
      if (field) {
        field.value = ''
        field.blur()
      }
    }
    function clear() {
      session.current?.close()
      session.current = null
      defocus()
      page.removeAttribute('src')
      setInfo(null)
    }
    function connect() {
      clear()
      if (!enabled || document.hidden) return
      setError('')
      const live = liveSession({
        taskId: task.id, controlEpoch: task.controlEpoch, editable,
        call: (action, args) => rpc.current(action, args),
        onNavigate(dropped) {
          defocus()
          if (dropped) setError('页面已切换，已取消待发送的操作。')
        },
        onStale() {
          defocus()
          page.removeAttribute('src')
          setInfo(null)
          setError('画面已变化，操作已取消。请确认新画面后再操作。')
        },
        async draw({ image: data, mode, host, label }) {
          const next = new Image()
          next.src = 'data:image/jpeg;base64,' + data
          await next.decode()
          if (session.current !== live) return
          page.src = next.src
          setInfo(prev => prev?.mode === mode && prev?.host === host && prev?.label === label ? prev : { mode, host, label })
        },
        fail(failure, sending) {
          if (session.current !== live) return
          clear()
          if (lostControl.has(failure?.code)) {
            setError('控制权已变更，画面已暂停。')
            void monitor.refresh()
          } else if (Object.hasOwn(viewErrors, failure?.code)) {
            setError(viewErrors[failure.code])
          } else {
            setError(sending ? '操作结果未确认。请重新查看画面，避免重复操作。' : '画面连接中断，待发送的操作已取消。')
          }
        },
      })
      session.current = live
    }
    // React's delegated wheel listener is passive. Consume scrolling only
    // over the interactive image, leaving normal DSH scrolling elsewhere.
    function wheel(event) {
      if (!editable || !session.current || !page.hasAttribute('src') || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      event.stopPropagation()
      session.current.enqueue(wheelEvent(page, event))
    }
    page.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('visibilitychange', connect)
    connect()
    return () => {
      document.removeEventListener('visibilitychange', connect)
      page.removeEventListener('wheel', wheel)
      clear()
    }
  }, [task.id, task.controlEpoch, enabled, editable, attempt, monitor])

  function down(event) {
    if (!editable || !event.isPrimary || event.button !== 0 || !session.current) return
    suppressClick.current = false
    const point = imagePoint(event.currentTarget, event)
    if (!point) return
    pointer.current = { point, id: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function up(event) {
    const start = pointer.current
    if (!start || event.pointerId !== start.id) return
    pointer.current = null
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return
    suppressClick.current = true
    sendPointer(event, start.point)
  }
  function sendPointer(event, from) {
    if (!editable || !info || !session.current || (!from && suppressClick.current)) return
    const point = imagePoint(event.currentTarget, event)
    if (!point) return
    event.stopPropagation()
    const gesture = from ? { type: 'drag', ...from, toX: point.x, toY: point.y } : { type: 'click', ...point }
    if (!session.current.enqueue(gesture)) {
      input.current.blur()
      setError('上一次操作后的画面还在更新，本次操作已取消。')
      return
    }
    setError('')
    // Give the OS input method an anchor near the actual click, also in zoom.
    input.current.style.left = (point.x * event.currentTarget.clientWidth) + 'px'
    input.current.style.top = (point.y * event.currentTarget.clientHeight) + 'px'
    input.current.focus({ preventScroll: true })
  }
  function keyDown(event) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
    if (event.key === 'F6') {
      event.preventDefault()
      event.currentTarget.blur()
      return
    }
    const key = remoteKey(event)
    if (key) {
      event.preventDefault()
      session.current?.enqueue({ type: 'key', key })
    } else if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() !== 'v') || event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
    }
  }
  function text(value) {
    if (!value) return
    if (value.length > 4096) {
      setError('单次输入最多 4096 个字符，本次未发送。')
      return
    }
    setError('')
    session.current?.enqueue({ type: 'text', text: value })
  }
  function sendText(event) {
    event.stopPropagation()
    if (composing.current || event.nativeEvent.isComposing) return
    const field = event.currentTarget
    const value = field.value
    field.value = ''
    text(value)
  }
  const tabs = task.page.tabs ?? []
  const label = info?.label || task.page.label
  const active = tabs.find(tab => tab.label === label) ?? tabs.find(tab => tab.active)
  const host = info?.host || active?.title || task.page.title
  return <div className="studio-live" data-editable={editable}>
    <div className="studio-live-bar">
      {editable && <div className="studio-nav">
        {Object.entries(arrows).map(([command, [name, path]]) =>
          <button key={command} type="button" className="studio-quiet" aria-label={name}
            title={name} disabled={!enabled} onClick={() => control(command)}>
            <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
          </button>)}
      </div>}
      <div className="studio-address" title={active?.title || host}>
        <span>{info ? host || '当前页面' : error ? '画面已暂停' : '载入页面…'}</span>
        {tabs.length > 1 && <label className="studio-tabs" title="标签页">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <rect x="2.5" y="6" width="11" height="11" rx="2" /><path d="M6 5V4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 17 4v8a1.5 1.5 0 0 1-1.5 1.5H14" />
          </svg>{tabs.length}
          {editable && <select disabled={!enabled} aria-label="切换标签页" value={active?.label ?? label} onChange={event => control('tab', event.target.value)}>
            {tabs.map(tab => <option key={tab.label} value={tab.label}>{tab.title || tab.url || tab.label}</option>)}
          </select>}
        </label>}
      </div>
      {info && <button type="button" className="studio-quiet" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? '适应宽度' : '放大'}</button>}
      {!info && error && <button type="button" className="studio-quiet" disabled={!enabled} onClick={() => retry(attempt + 1)}>重新查看</button>}
    </div>
    <div className="studio-live-stage" data-zoom={zoom}>
      <div className="studio-canvas">
        <img ref={image} draggable={false} hidden={!info || !enabled} onClick={event => sendPointer(event)}
          onPointerDown={down} onPointerUp={up} onPointerCancel={() => { pointer.current = null }} onContextMenu={event => event.preventDefault()}
          alt="航迹当前网页" />
        {!editable && info && enabled && <Pointer point={task.pointer} />}
        {!info && !error && <div className="studio-live-empty" aria-hidden="true" />}
        {editable && <textarea ref={input} disabled={!info || !enabled} aria-label="向网页输入，按 F6 离开" rows={1}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          onKeyDown={keyDown} onKeyUp={stop} onKeyPress={stop}
          onCompositionStart={event => { stop(event); composing.current = true }}
          onCompositionEnd={event => { composing.current = false; sendText(event) }}
          onInput={sendText} onPaste={event => { stop(event); event.preventDefault(); text(event.clipboardData.getData('text/plain')) }} />}
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {info && editable && <small className="studio-hint">点击网页即可输入或滚动，按 F6 退出键盘操作。</small>}
  </div>
}
