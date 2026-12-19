/** Local Messages endpoint. Only the model is scripted. DSH selects and executes the actual installed tools. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'

export const prompt = '请用航迹在城市图书馆把《城市漫步》加入周末书单。先交给我确认书名，等我交还后再检查结果。'
export const answer = '《城市漫步》已加入周末书单。我已看到你确认的书名，页面保留在右侧。'
const text = value => ({ type: 'text', text: value })

function stream(response, blocks) {
  const events = [
    { type: 'message_start', message: { id: randomUUID(), type: 'message', role: 'assistant',
      model: 'deepseek-flash', content: [], usage: { input_tokens: 100 } } },
  ]
  blocks.forEach((block, index) => {
    events.push({ type: 'content_block_start', index, content_block: block }, { type: 'content_block_stop', index })
  })
  const stop_reason = blocks.at(-1).type === 'tool_use' ? 'tool_use' : 'end_turn'
  events.push({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 20 } }, { type: 'message_stop' })
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.end(events.map(item => 'event: ' + item.type + '\ndata: ' + JSON.stringify(item) + '\n\n').join(''))
}

function conversation(report) {
  let task, observation, pending
  return (body, origin) => {
    const available = new Set(body.tools?.map(tool => tool.name))
    // The host may separately request a conversation title.
    if (!available.size) return [text('核对周末书单')]
    assert.ok(JSON.stringify(body.messages).includes(prompt))
    const tool = (name, input, description) => {
      assert.ok(available.has(name))
      report.tools.push(name)
      pending = 'call_' + randomUUID().replaceAll('-', '')
      const call = { type: 'tool_use', id: pending, name, input }
      return description ? [text(description), call] : [call]
    }
    if (pending) {
      const result = body.messages.flatMap(item => item.content)
        .find(block => block.type === 'tool_result' && block.tool_use_id === pending)
      assert.ok(result && !result.is_error)
      const raw = typeof result.content === 'string' ? result.content : result.content.find(block => block.type === 'text').text
      const value = JSON.parse(raw)
      if (value.task) {
        if (task) assert.equal(value.task.id, task.id)
        task = value.task
      }
      if (value.observation) observation = value.observation
      report.responses.push({ tool: report.tools.at(-1), controller: task.controller, epoch: task.controlEpoch })
      pending = undefined
    }

    const input = { taskId: task?.id, controlEpoch: task?.controlEpoch }
    switch (report.responses.length) {
      case 0:
        return tool('studio_task_create', { title: '核对周末书单', goal: '加入《城市漫步》，请读者确认书名。' })
      case 1:
        return tool('studio_browser_open', { ...input, url: origin + '/library' })
      case 2: {
        const add = observation.elements.find(item => item.name === '加入书单')
        return tool('studio_browser_click', { ...input, snapshotId: observation.snapshotId, ref: add.ref, label: '加入《城市漫步》' })
      }
      case 3:
        assert.match(observation.text, /已加入/)
        return tool('studio_handoff', { ...input, reason: '请在网页上点击「确认书名」，再交还并继续。' },
          '已加入《城市漫步》。请在右侧核对书名，确认后点击「交还并继续」。')
      case 4:
        // concludeTurn must leave the loop idle until the owner's continuation arrives.
        assert.equal(task.controller, 'human')
        assert.equal(report.reviewed, true)
        assert.equal(report.prompts, 2)
        assert.ok(JSON.stringify(body.messages.at(-1)).includes('studio_task_get 检查任务 ' + task.id))
        report.stoppedWhileHuman = true
        return tool('studio_task_get', { taskId: task.id })
      case 5:
        assert.equal(task.controller, 'agent')
        return tool('studio_browser_observe', { taskId: task.id })
      case 6:
        assert.match(observation.text, /人工已确认/)
        return tool('studio_finish', input)
      case 7:
        assert.ok(task.completed && task.controller === 'human')
        report.completed = true
        return [text(answer)]
      default:
        throw new Error('Unexpected model turn')
    }
  }
}

export async function startFixture(report) {
  const library = await readFile(new URL('./library.html', import.meta.url))
  const respond = conversation(report)
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.headers.host, new URL(origin).host)
      const path = new URL(request.url, origin).pathname
      response.setHeader('cache-control', 'no-store')
      if (path === '/library') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return response.end(library)
      }
      const chunks = []
      let size = 0
      for await (const chunk of request) {
        size += chunk.length
        assert.ok(size <= 8 * 1024 * 1024)
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks).toString('utf8')
      if (path.endsWith('/messages')) return stream(response, respond(JSON.parse(raw), origin))
      if (path === '/selected' || path === '/reviewed') {
        assert.equal(raw, '城市漫步')
        if (path === '/selected') report.clicks++
        else report.reviewed = true
      }
      response.writeHead(204)
      response.end()
    } catch {
      report.failedAt = 'Local fixture after ' + report.tools.length + ' tool calls'
      response.writeHead(400)
      response.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return { origin, close() { server.close(); server.closeAllConnections() } }
}
