/** DSH-owned sidebar lifecycle, with one shared app in a same-origin iframe. */
import { createElement } from 'react'

export const name = 'browser-studio-client'
export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs', 'locale']
const TAB_ID = 'dsh-browser-studio'
const NAMESPACE = 'browserStudio'
const COPY = {
  zh: { title: '航迹', description: '浏览器任务、来源证据与研究交付', frame: '航迹浏览器任务工作台', open: '打开航迹' },
  en: { title: 'Browser Studio', description: 'Browser tasks, source evidence and research notes', frame: 'Browser Studio task workbench', open: 'Open Browser Studio' },
}

export function apply(ctx) {
  const t = ctx.locale.bind(NAMESPACE)
  ctx.effect(() => ctx.locale.register(NAMESPACE, COPY), 'browser-studio.locale')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: TAB_ID, kind: 'browser-studio', title: () => t('title'), keepMounted: true,
    guide: [{ id: 'new', order: 35, title: () => t('title'), description: () => t('description') }],
  }), 'browser-studio.tab-type')
  const Body = ({ sessionId }) => createElement('iframe', {
    src: `/browser-studio/?sessionId=${encodeURIComponent(sessionId)}`,
    title: t('frame'),
    style: { display: 'block', width: '100%', height: '100%', minHeight: 400, border: 0, background: 'transparent' },
    referrerPolicy: 'same-origin',
  })
  const HeaderAction = ({ sessionId }) => createElement('button', {
    type: 'button', title: t('open'), 'aria-label': t('open'),
    onClick: () => ctx.sidebarRight.openTabIn(sessionId, 'browser-studio'),
  }, t('title'))
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: TAB_ID,
  }, Body)), 'browser-studio.tab-body')
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: TAB_ID, order: 85,
  }, HeaderAction)), 'browser-studio.header-action')
}
