import React, { useEffect, useMemo, useSyncExternalStore } from 'react'
import { clientInject, createRemote } from './remote-client.mjs'
import { composer, createMonitor } from '../client/session.mjs'
import { Panel, Compass } from '../client/panel.jsx'
import css from '../client/styles.css'
import liveCss from '../client/live.css'

export const name = 'browser-studio-client'
export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs', 'locale', 'sessions', 'conversation', ...clientInject]
const TAB_ID = 'dsh-browser-studio'
const COPY = {
  zh: { title: '航迹', description: '在侧栏看 AI 浏览，随时接管当前页', open: '打开航迹侧栏', waiting: '等你接管' },
  en: { title: '航迹', description: 'Watch and take control of the current tab here', open: 'Open 航迹', waiting: 'Your turn' },
}
const idle = () => () => {}
export function apply(ctx) {
  const t = ctx.locale.bind('browserStudio')
  const remote = createRemote(ctx)
  const monitors = new WeakMap()
  function monitorFor(id) {
    const key = ctx.sessions.binding(id)
    function create() {
      return createMonitor(
        revision => remote(id, 'list', { compact: true, revision: revision ?? null }),
        task => {
          if (ctx.sidebarRight.mounted.getSnapshot() === id) {
            ctx.sidebarRight.openTabIn(id, 'browser-studio', { params: { task: task.id } })
          }
        },
      )
    }
    if (!key) return create()
    if (!monitors.has(key)) monitors.set(key, create())
    return monitors.get(key)
  }
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = css + '\n' + liveCss
    document.head.append(style)
    return () => style.remove()
  }, 'browser-studio.theme')
  ctx.effect(() => ctx.locale.register('browserStudio', COPY), 'browser-studio.locale')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: TAB_ID, kind: 'browser-studio', title: () => t('title'), keepMounted: true,
    guide: [{ id: 'new', order: 35, title: () => t('title'), description: () => t('description'), icon: Compass }],
  }), 'browser-studio.tab-type')
  const Body = ({ sessionId, useTabInfo }) => {
    const { tab } = useTabInfo()
    const monitor = useMemo(() => monitorFor(sessionId), [sessionId])
    const snapshot = useSyncExternalStore(tab.visible ? monitor.subscribe : idle, monitor.get)
    useEffect(() => tab.actions.bindCommands({ refresh: () => void monitor.refresh() }), [tab.actions, monitor])
    return React.createElement(Panel, {
      key: sessionId, snapshot, monitor, tab, composer: composer(ctx, sessionId),
      call: (action, input) => remote(sessionId, action, input),
    })
  }
  const HeaderAction = ({ sessionId, useSession }) => {
    const running = useSession(session => session.running)
    const monitor = useMemo(() => monitorFor(sessionId), [sessionId])
    const { tasks } = useSyncExternalStore(running ? monitor.subscribe : monitor.watch, monitor.get)
    useEffect(() => { if (!running) void monitor.refresh() }, [running, monitor])
    const waiting = tasks.find(task => task.controller === 'human' && !task.completed && task.reason && task.status !== 'stopped')
    return React.createElement('button', {
      type: 'button', className: 'studio-launch', title: t('open'), 'aria-label': t('open'),
      onClick: () => ctx.sidebarRight.openTabIn(sessionId, 'browser-studio', { params: { task: waiting?.id ?? null } }),
    }, React.createElement(Compass), waiting ? t('waiting') : t('title'))
  }
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: TAB_ID,
  }, Body)), 'browser-studio.tab-body')
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: TAB_ID, order: 85,
  }, HeaderAction)), 'browser-studio.header-action')
}
