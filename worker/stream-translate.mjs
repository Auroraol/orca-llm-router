// Incremental SSE translation for cross-protocol streaming.
//
// When an agent streams (e.g. Claude Code -> /v1/messages) and the upstream
// speaks a different protocol (e.g. OpenAI chat completions), the gateway used
// to buffer the whole upstream answer and re-emit it as SSE once it finished.
// This module turns upstream SSE events into client-protocol events as they
// arrive: text (and thinking, where the client protocol shows it) streams
// live, while tool calls are collected and emitted at the end so partial JSON
// never leaks to the client. Event shapes mirror the buffered build*Sse
// helpers in sidecar.mjs, so clients see the same protocol contract.

export const TRANSLATABLE_STREAM_PROTOCOLS = new Set(['openai', 'anthropic', 'responses'])

export function canTranslateStream(from, to) {
  return from !== to && TRANSLATABLE_STREAM_PROTOCOLS.has(from) && TRANSLATABLE_STREAM_PROTOCOLS.has(to)
}

const applyPatchInput = (args) => {
  let input = args
  try {
    const parsed = JSON.parse(args)
    if (typeof parsed?.input === 'string') input = parsed.input
  } catch { /* keep the raw arguments */ }
  return input
}

export function createCrossStreamTranslator({ from, to, model, write, now = Date.now, inputTokensEstimate = 0 }) {
  let finished = false
  let upstreamId = null
  let created = null
  let finishReason = null
  const usage = { input: 0, output: 0 }

  // Tool calls are buffered until finish so every client protocol receives
  // complete names and arguments. `order` preserves the upstream call order.
  const tools = new Map()
  const toolsByItemId = new Map()
  const toolsByIndex = new Map()
  let toolOrder = 0
  const newTool = () => {
    const tool = { order: toolOrder++, id: '', name: '', args: '', custom: false }
    return tool
  }
  const toolEntry = (key) => {
    let tool = tools.get(key)
    if (!tool) { tool = newTool(); tools.set(key, tool) }
    return tool
  }
  const toolForResponsesItem = (item, outputIndex, { create = true } = {}) => {
    const itemId = item?.call_id || item?.id || ''
    const indexKey = Number.isInteger(outputIndex) ? outputIndex : null
    let tool = (itemId && toolsByItemId.get(itemId)) || (indexKey != null && toolsByIndex.get(indexKey)) || null
    if (!tool) {
      if (!create) return null
      tool = newTool()
      if (indexKey != null) toolsByIndex.set(indexKey, tool)
      if (itemId) toolsByItemId.set(itemId, tool)
    }
    if (itemId) toolsByItemId.set(itemId, tool)
    if (indexKey != null) toolsByIndex.set(indexKey, tool)
    return tool
  }
  const orderedTools = () => [...tools.values()].sort((a, b) => a.order - b.order)

  // --- client emitters -----------------------------------------------------
  let emitText = () => {}
  let emitThinking = () => {}
  let emitError = () => {}
  let finish = () => {}

  if (to === 'anthropic') {
    let started = false
    let nextIndex = 0
    let open = null
    const send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    const start = () => {
      if (started) return
      started = true
      send('message_start', {
        type: 'message_start',
        message: {
          id: upstreamId ?? `msg_router_${now()}`,
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          // The exact prompt-token count is only known when the upstream stream
          // ends; seed the client with the local estimate and report the real
          // value on message_delta when the upstream provides one.
          usage: { input_tokens: Number.isFinite(inputTokensEstimate) ? inputTokensEstimate : 0, output_tokens: 0 }
        }
      })
    }
    const close = () => {
      if (!open) return
      send('content_block_stop', { type: 'content_block_stop', index: open.index })
      open = null
    }
    const openBlock = (kind, contentBlock) => {
      start()
      close()
      const index = nextIndex++
      send('content_block_start', { type: 'content_block_start', index, content_block: contentBlock })
      open = { kind, index }
    }
    emitThinking = (text) => {
      if (!text) return
      if (!open || open.kind !== 'thinking') openBlock('thinking', { type: 'thinking', thinking: '' })
      send('content_block_delta', { type: 'content_block_delta', index: open.index, delta: { type: 'thinking_delta', thinking: text } })
    }
    emitText = (text) => {
      if (!text) return
      if (!open || open.kind !== 'text') openBlock('text', { type: 'text', text: '' })
      send('content_block_delta', { type: 'content_block_delta', index: open.index, delta: { type: 'text_delta', text } })
    }
    finish = () => {
      start()
      close()
      for (const tool of orderedTools()) {
        let input = {}
        if (tool.custom) {
          input = { input: tool.args }
        } else {
          try { input = JSON.parse(tool.args || '{}') } catch { input = {} }
        }
        const index = nextIndex++
        send('content_block_start', {
          type: 'content_block_start',
          index,
          content_block: { type: 'tool_use', id: tool.id || `call_${index}`, name: tool.name || 'unknown', input: {} }
        })
        send('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input ?? {}) } })
        send('content_block_stop', { type: 'content_block_stop', index })
      }
      send('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: finishReason ?? 'end_turn' },
        usage: { output_tokens: usage.output ?? 0 }
      })
      send('message_stop', { type: 'message_stop' })
    }
    emitError = (message) => {
      if (finished) return
      finished = true
      send('error', { type: 'error', error: { type: 'api_error', message } })
    }
  } else if (to === 'responses') {
    let started = false
    let nextOutput = 0
    let openText = null
    const output = []
    const send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    const responseId = () => upstreamId ?? `resp_${now()}`
    const ensureStart = () => {
      if (started) return
      started = true
      send('response.created', {
        type: 'response.created',
        response: { id: responseId(), object: 'response', model, status: 'in_progress', output: [] }
      })
    }
    const closeText = () => {
      if (!openText) return
      const { outputIndex, itemId, text } = openText
      send('response.output_text.done', { type: 'response.output_text.done', item_id: itemId, output_index: outputIndex, content_index: 0, text })
      send('response.content_part.done', { type: 'response.content_part.done', item_id: itemId, output_index: outputIndex, content_index: 0, part: { type: 'output_text', text } })
      const item = { type: 'message', id: itemId, status: 'completed', role: 'assistant', content: [{ type: 'output_text', text }] }
      send('response.output_item.done', { type: 'response.output_item.done', output_index: outputIndex, item })
      output.push({ index: outputIndex, item })
      openText = null
    }
    emitText = (text) => {
      if (!text) return
      ensureStart()
      if (!openText) {
        const outputIndex = nextOutput++
        const itemId = `msg_${now()}_${outputIndex}`
        openText = { outputIndex, itemId, text: '' }
        send('response.output_item.added', {
          type: 'response.output_item.added',
          output_index: outputIndex,
          item: { type: 'message', id: itemId, status: 'in_progress', role: 'assistant', content: [] }
        })
        send('response.content_part.added', {
          type: 'response.content_part.added',
          item_id: itemId,
          output_index: outputIndex,
          content_index: 0,
          part: { type: 'output_text', text: '' }
        })
      }
      openText.text += text
      send('response.output_text.delta', {
        type: 'response.output_text.delta',
        item_id: openText.itemId,
        output_index: openText.outputIndex,
        content_index: 0,
        delta: text
      })
    }
    finish = () => {
      ensureStart()
      closeText()
      for (const tool of orderedTools()) {
        const outputIndex = nextOutput++
        const id = tool.id || `call_${outputIndex}`
        const name = tool.name || 'unknown'
        if (tool.custom || name === 'apply_patch') {
          const input = tool.custom ? tool.args : applyPatchInput(tool.args)
          const item = { type: 'custom_tool_call', id, call_id: id, name, input }
          send('response.output_item.added', { type: 'response.output_item.added', output_index: outputIndex, item: { ...item, input: '' } })
          send('response.custom_tool_call_input.delta', { type: 'response.custom_tool_call_input.delta', item_id: id, output_index: outputIndex, delta: input })
          send('response.custom_tool_call_input.done', { type: 'response.custom_tool_call_input.done', item_id: id, output_index: outputIndex, input })
          send('response.output_item.done', { type: 'response.output_item.done', output_index: outputIndex, item })
          output.push({ index: outputIndex, item })
        } else {
          const item = { type: 'function_call', id, call_id: id, name, arguments: tool.args || '{}' }
          send('response.output_item.added', { type: 'response.output_item.added', output_index: outputIndex, item: { ...item, arguments: '' } })
          send('response.function_call_arguments.delta', { type: 'response.function_call_arguments.delta', item_id: id, output_index: outputIndex, delta: item.arguments })
          send('response.function_call_arguments.done', { type: 'response.function_call_arguments.done', item_id: id, output_index: outputIndex, arguments: item.arguments })
          send('response.output_item.done', { type: 'response.output_item.done', output_index: outputIndex, item })
          output.push({ index: outputIndex, item })
        }
      }
      const items = output.sort((a, b) => a.index - b.index).map((entry) => entry.item)
      send('response.completed', {
        type: 'response.completed',
        response: {
          id: responseId(),
          object: 'response',
          model,
          status: 'completed',
          output: items,
          usage: { input_tokens: usage.input ?? 0, output_tokens: usage.output ?? 0, total_tokens: (usage.input ?? 0) + (usage.output ?? 0) }
        }
      })
      write('data: [DONE]\n\n')
    }
    emitError = (message) => {
      if (finished) return
      finished = true
      send('response.failed', { type: 'response.failed', response: { id: responseId(), object: 'response', model, status: 'failed', error: { code: 'server_error', message } } })
      write('data: [DONE]\n\n')
    }
  } else {
    // to === 'openai'
    let started = false
    let chunkId = null
    const chunk = (delta, finish = null) => {
      write(`data: ${JSON.stringify({
        id: chunkId ?? upstreamId ?? `chatcmpl-${now()}`,
        object: 'chat.completion.chunk',
        created: created ?? Math.floor(now() / 1000),
        model,
        choices: [{ index: 0, delta, finish_reason: finish }]
      })}\n\n`)
    }
    const start = () => {
      if (started) return
      started = true
      chunk({ role: 'assistant' })
    }
    emitThinking = () => {} // buffered Anthropic<->OpenAI translation does not carry thinking blocks
    emitText = (text) => {
      if (!text) return
      start()
      chunk({ content: text })
    }
    finish = () => {
      start()
      orderedTools().forEach((tool, index) => {
        const args = tool.custom ? JSON.stringify({ input: tool.args }) : (tool.args || '{}')
        chunk({ tool_calls: [{ index, id: tool.id || `call_${index}`, type: 'function', function: { name: tool.name || 'unknown', arguments: args } }] })
      })
      chunk({}, finishReason ?? 'stop')
      write('data: [DONE]\n\n')
    }
    emitError = (message) => {
      if (finished) return
      finished = true
      write(`data: ${JSON.stringify({ error: { message, type: 'upstream_error' } })}\n\n`)
      write('data: [DONE]\n\n')
    }
  }

  // --- upstream parsers ----------------------------------------------------
  const finishOnce = () => {
    if (finished) return
    finished = true
    finish()
  }

  const pushOpenAI = (obj) => {
    if (obj.error) {
      const message = typeof obj.error === 'string' ? obj.error : (obj.error.message || 'upstream stream error')
      emitError(message)
      return
    }
    if (obj.id && !upstreamId) upstreamId = obj.id
    if (Number.isFinite(obj.created) && created == null) created = obj.created
    const u = obj.usage
    if (u && typeof u === 'object') {
      if (Number.isFinite(u.prompt_tokens)) usage.input = u.prompt_tokens
      if (Number.isFinite(u.completion_tokens)) usage.output = u.completion_tokens
    }
    const choice = Array.isArray(obj.choices) ? obj.choices[0] : null
    if (!choice) return
    const delta = choice.delta
    if (delta && typeof delta === 'object') {
      if (to === 'anthropic') {
        const reasoning = typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : (typeof delta.reasoning === 'string' ? delta.reasoning : '')
        if (reasoning) emitThinking(reasoning)
      }
      if (typeof delta.content === 'string' && delta.content) emitText(delta.content)
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          if (!call || typeof call !== 'object') continue
          const key = Number.isInteger(call.index) ? call.index : 0
          const tool = toolEntry(key)
          if (call.id) tool.id = call.id
          if (call.function && typeof call.function.name === 'string' && call.function.name) tool.name = call.function.name
          if (call.function && typeof call.function.arguments === 'string') tool.args += call.function.arguments
        }
      }
    }
    if (choice.finish_reason) finishReason = choice.finish_reason
  }

  const pushAnthropic = (obj) => {
    const type = obj.type
    if (type === 'error') { emitError(obj.error?.message || obj.message || 'upstream stream error'); return }
    if (type === 'message_start') {
      if (obj.message?.id && !upstreamId) upstreamId = obj.message.id
      const u = obj.message?.usage
      if (u && Number.isFinite(u.input_tokens)) usage.input = u.input_tokens
      return
    }
    if (type === 'content_block_start') {
      const block = obj.content_block ?? {}
      if (block.type === 'tool_use') {
        const tool = toolEntry(obj.index ?? 0)
        if (block.id) tool.id = block.id
        if (block.name) tool.name = block.name
        if (block.input && typeof block.input === 'object' && Object.keys(block.input).length) tool.args += JSON.stringify(block.input)
      }
      return
    }
    if (type === 'content_block_delta') {
      const delta = obj.delta ?? {}
      if (delta.type === 'text_delta') emitText(delta.text || '')
      // Buffered Anthropic->OpenAI translation drops thinking blocks; keep the
      // same behavior in the streaming path.
      else if (delta.type === 'input_json_delta') {
        const tool = toolEntry(obj.index ?? 0)
        if (typeof delta.partial_json === 'string') tool.args += delta.partial_json
      }
      return
    }
    if (type === 'message_delta') {
      if (obj.delta?.stop_reason) finishReason = obj.delta.stop_reason
      if (Number.isFinite(obj.usage?.output_tokens)) usage.output = obj.usage.output_tokens
      return
    }
    if (type === 'message_stop') finishOnce()
  }

  const pushResponses = (obj) => {
    const type = obj.type
    if (type === 'error') { emitError(obj.error?.message || obj.message || 'upstream stream error'); return }
    if (type === 'response.failed') {
      const r = obj.response ?? {}
      emitError(r.error?.message || r.error?.code || 'upstream response failed')
      return
    }
    if (type === 'response.created' || type === 'response.in_progress') {
      const r = obj.response ?? {}
      if (r.id && !upstreamId) upstreamId = r.id
      return
    }
    if (type === 'response.output_item.added') {
      const item = obj.item ?? {}
      if (item.type === 'function_call' || item.type === 'custom_tool_call') {
        const tool = toolForResponsesItem(item, obj.output_index)
        if (item.call_id || item.id) tool.id = item.call_id || item.id
        if (item.name) tool.name = item.name
        if (item.type === 'custom_tool_call') tool.custom = true
        else if (typeof item.arguments === 'string' && item.arguments) tool.args = item.arguments
      }
      return
    }
    if (type === 'response.output_text.delta') { emitText(obj.delta || ''); return }
    if (type === 'response.function_call_arguments.delta') {
      const tool = (obj.item_id && toolsByItemId.get(obj.item_id))
        || (Number.isInteger(obj.output_index) && toolsByIndex.get(obj.output_index))
        || null
      if (tool) tool.args += obj.delta || ''
      return
    }
    if (type === 'response.custom_tool_call_input.delta') {
      const tool = (obj.item_id && toolsByItemId.get(obj.item_id))
        || (Number.isInteger(obj.output_index) && toolsByIndex.get(obj.output_index))
        || null
      if (tool) { tool.custom = true; tool.args += obj.delta || '' }
      return
    }
    if (type === 'response.output_item.done') {
      const item = obj.item ?? {}
      if (item.type === 'function_call' || item.type === 'custom_tool_call') {
        const tool = toolForResponsesItem(item, obj.output_index)
        if (item.call_id || item.id) tool.id = item.call_id || item.id
        if (item.name) tool.name = item.name
        if (item.type === 'custom_tool_call') {
          tool.custom = true
          if (typeof item.input === 'string' && item.input) tool.args = item.input
        } else if (typeof item.arguments === 'string' && item.arguments) {
          tool.args = item.arguments
        }
      }
      return
    }
    if (type === 'response.completed' || type === 'response.incomplete') {
      const r = obj.response ?? {}
      if (r.id && !upstreamId) upstreamId = r.id
      const u = r.usage
      if (u && typeof u === 'object') {
        if (Number.isFinite(u.input_tokens)) usage.input = u.input_tokens
        if (Number.isFinite(u.output_tokens)) usage.output = u.output_tokens
      }
      if (Array.isArray(r.output)) {
        for (const item of r.output) {
          if (!item || (item.type !== 'function_call' && item.type !== 'custom_tool_call')) continue
          const tool = toolForResponsesItem(item, null, { create: false })
            || [...tools.values()].find((entry) => entry.name && entry.name === item.name)
          if (!tool) continue
          if (!tool.id && (item.call_id || item.id)) tool.id = item.call_id || item.id
          if (item.type === 'custom_tool_call') {
            tool.custom = true
            if (!tool.args && typeof item.input === 'string') tool.args = item.input
          } else if (!tool.args && typeof item.arguments === 'string') {
            tool.args = item.arguments
          }
        }
      }
      finishReason = r.status === 'incomplete' ? 'length' : r.status === 'failed' ? 'stop' : (tools.size ? 'tool_calls' : 'stop')
      finishOnce()
    }
  }

  return {
    push(obj) {
      if (finished || !obj || typeof obj !== 'object') return
      if (from === 'openai') pushOpenAI(obj)
      else if (from === 'anthropic') pushAnthropic(obj)
      else if (from === 'responses') pushResponses(obj)
    },
    done() {
      finishOnce()
    },
    finish() {
      if (finished) return
      if (from === 'openai' && !finishReason) finishReason = to === 'anthropic' ? 'end_turn' : 'stop'
      if (from === 'anthropic' && !finishReason) finishReason = 'stop'
      if (from === 'responses' && !finishReason) finishReason = tools.size ? 'tool_calls' : 'stop'
      finishOnce()
    },
    error(message) {
      emitError(String(message ?? 'upstream stream error'))
    },
    get finished() { return finished }
  }
}
