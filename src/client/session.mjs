// This module only uses DSH's current session. The plugin has no prompt box of its own.
export function composer(ctx, sessionId) {
  function binding() {
    const current = ctx.sessions.binding(sessionId)
    if (!current || current.sessionId !== sessionId) throw new Error('请回到原 DSH 会话。')
    return current
  }
  return {
    draft() {
      const owner = binding()
      const input = ctx.conversation.input
      const result = input.requestDraftInitialization(owner, {
        prompt: '请用航迹的 studio_* 工具打开 https://example.com，摘录一段原文并注明来源。遇到需要我操作的步骤时，请暂停并交给我。',
        whenDraftExists: 'keep',
      })
      if (result === 'blocked') throw new Error('输入框正在处理消息，请稍后重试。')
      input.for(owner.ctx).focus()
      return result === 'applied' ? '示例已放入 DSH 输入框，可编辑后发送。' : '已保留你原来的草稿。'
    },
    async continueTask(task) {
      if (!/^[a-f0-9-]{36}$/i.test(task.id) || task.controller !== 'agent' || task.status !== 'running') throw new Error('请先检查任务控制权。')
      // Never interpolate a web page title, URL or model-authored instructions into a user message.
      const text = '已完成手动操作。请用 studio_task_get 检查任务 ' + task.id + '，再用 studio_browser_observe 重新查看当前标签页，继续之前的任务。'
      const result = await binding().session.prompt([{ type: 'text', text }], 'queue')
      if (!result.ok) throw new Error('DSH 未接收继续消息。')
    },
  }
}

// Only read DSH's compact task list here. The visible LiveView owns the stream.
export function createMonitor(read, onOpen, interval = 500) {
  let snapshot = { tasks: [], loaded: false, error: null }
  const listeners = new Set(), readers = new Set(), seen = new Set()
  let timer, flight, followUp
  function publish(change) {
    snapshot = { ...snapshot, ...change }
    for (const listener of [...listeners, ...readers]) listener()
  }
  function checkTasks(tasks) {
    const previous = snapshot.loaded
    let next
    for (const task of tasks) {
      if (task.status !== 'running' || !task.page?.live || task.transferring) continue
      const waiting = task.reason && !task.completed && task.controller === 'human'
      const key = waiting ? task.id + '/' + task.controlEpoch : task.id
      if (!seen.has(key)) next ??= task
      seen.add(task.id)
      seen.add(key)
    }
    return previous && !document.hidden && (listeners.size || readers.size) && next
  }
  async function update() {
    try {
      const result = await read(snapshot.revision)
      if (!result.unchanged) {
        const next = checkTasks(result.tasks)
        publish({ tasks: result.tasks, revision: result.revision, error: null, loaded: true })
        if (next) onOpen(next)
      } else if (snapshot.error) publish({ error: null })
    } catch (error) {
      if (!snapshot.error) publish({ error: error.message })
    }
  }
  function refresh() {
    // After a transfer the caller needs a read newer than the action, even
    // when an older poll was still in flight when the user pressed the button.
    if (flight) {
      followUp ??= flight.then(() => {
        followUp = undefined
        return listeners.size && !document.hidden ? refresh() : undefined
      })
      return followUp
    }
    clearTimeout(timer)
    flight = update().finally(() => {
      flight = undefined
      if (listeners.size && !document.hidden) timer = setTimeout(refresh, interval)
    })
    return flight
  }
  function visible() { if (!document.hidden) void refresh(); else clearTimeout(timer) }
  return {
    get: () => snapshot, refresh,
    watch(listener) { readers.add(listener); return () => readers.delete(listener) },
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) {
        document.addEventListener('visibilitychange', visible)
        visible()
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          clearTimeout(timer)
          document.removeEventListener('visibilitychange', visible)
        }
      }
    },
  }
}
