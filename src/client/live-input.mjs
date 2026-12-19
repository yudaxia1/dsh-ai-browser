const keys = new Set(['Enter', 'Escape', 'Backspace', 'Delete', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

export function remoteKey({ key, altKey, ctrlKey, metaKey, shiftKey }) {
  if (altKey) return
  if (ctrlKey || metaKey) {
    if (!shiftKey && /^[az]$/i.test(key)) return 'ControlOrMeta+' + key.toUpperCase()
    return
  }
  if (shiftKey) return key === 'Tab' ? 'Shift+Tab' : undefined
  return keys.has(key) ? key : undefined
}

export function imagePoint(image, event) {
  const rect = image.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  if (x >= 0 && y >= 0 && x < 1 && y < 1) return { x, y }
}

const clamp = value => Math.max(-2000, Math.min(2000, Math.round(value)))
export function wheelEvent(image, event) {
  const point = imagePoint(image, event)
  if (!point) return
  const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? image.clientHeight : 1
  const deltaX = clamp(event.deltaX * factor)
  const deltaY = clamp(event.deltaY * factor)
  if (deltaX || deltaY) return { type: 'wheel', ...point, deltaX, deltaY }
}

// Keep one request in flight. Input waits for a displayed frame, and each
// successful interaction consumes its frame. Failed inputs are never replayed.
export function liveSession({ call, taskId, controlEpoch, draw, fail, editable, onNavigate, onStale }) {
  const scope = { taskId, controlEpoch }
  let seq, after, documentKey, timer, pending = false, stopped = false, sending = false
  let still = 0
  const queue = []
  function close() {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    queue.length = 0
    if (pending || seq) void call('releaseView', scope).catch(() => {})
  }
  function schedule(ms) {
    clearTimeout(timer)
    timer = setTimeout(run, ms)
  }
  function enqueue(event) {
    if (stopped || !editable || !seq || !event) return false
    // Never retarget an old click to a position on a new post-scroll frame.
    const pointer = event.type === 'click' || event.type === 'drag'
    if (pointer && (sending || !after || queue.length)) return false
    const last = queue.at(-1)
    if (event.type === 'text' && last?.type === 'text' && last.text.length + event.text.length <= 4096) {
      last.text += event.text
    } else if (event.type === 'wheel' && last?.type === 'wheel' &&
        Math.abs(event.x - last.x) < .035 && Math.abs(event.y - last.y) < .035) {
      last.deltaX = clamp(last.deltaX + event.deltaX)
      last.deltaY = clamp(last.deltaY + event.deltaY)
      if (!last.deltaX && !last.deltaY) queue.pop()
    } else if (queue.length < 32) {
      queue.push({ ...event, seq: after })
    } else {
      close()
      fail({ code: 'INPUT_BACKLOG' })
      return false
    }
    if (!pending) {
      if (pointer || event.type === 'key') schedule(0)
      else if (!last) schedule(event.type === 'wheel' ? 12 : 24)
    }
    return true
  }
  async function run() {
    if (stopped || pending) return
    pending = true
    let wait = 0
    try {
      if (queue.length && after) {
        const { seq: seen, ...event } = queue.shift()
        sending = true
        const result = await call('interact', { ...scope, seq: seen, event })
        if (!result?.ok) throw new Error()
        after = undefined
        still = 0
        // Subsequent input must use the new frame, even if typed in a burst.
        for (const item of queue) item.seq = undefined
      } else {
        const started = performance.now()
        const frame = await call('frame', after ? { ...scope, after } : scope)
        if (stopped) return
        if (!frame?.unchanged) {
          if (!Number.isSafeInteger(frame?.seq) || frame.seq <= 0 || !frame.image) throw new Error()
          await draw(frame)
          if (stopped) return
          const current = frame.documentKey ?? JSON.stringify([frame.label, frame.host])
          if (seq && documentKey !== current) {
            const dropped = queue.length > 0
            queue.length = 0
            onNavigate?.(dropped)
          }
          documentKey = current
          seq = after = frame.seq
          for (const item of queue) item.seq ??= seq
        }
        // Include transport + decode in the frame budget. Idle pages back off
        // while keyboard and pointer events bypass the next scheduled tick.
        still = frame?.unchanged && after ? Math.min(still + 1, 10) : 0
        const cadence = frame?.mode === 'capture' ? 145 : still <= 3 ? 33 : Math.min(180, 33 + (still - 3) * 24)
        wait = Math.max(4, cadence - (performance.now() - started))
      }
    } catch (error) {
      if (!stopped && sending && error?.code === 'STALE_FRAME') {
        // Host rejected this input before dispatch. Ask for pixels only.
        seq = after = undefined
        queue.length = 0
        onStale?.()
      } else if (!stopped) {
        close()
        fail(error, sending)
      }
    } finally {
      pending = sending = false
      if (!stopped) schedule(queue.length && after ? 0 : wait)
    }
  }
  schedule(0)
  return { close, enqueue }
}
