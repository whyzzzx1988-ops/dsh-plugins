# 参考实现：`src/utils/ai/blocks.js`

纯状态归并，不依赖 Vue/DOM。`applyChunk(prev, chunk)` 返回新对象，输入状态不被修改；`reduceChunks` 供探针或历史重放使用。

```javascript
/**
 * 一条 assistant 消息的视图状态。
 * status: streaming | done | error
 * tools: [{ id, name, input, result, status: 'running' | 'done' | 'error' }]
 * error: null | { code, message }
 */
export function createAssistantState() {
  return {
    conversationId: '',
    status: 'streaming',
    thinking: '',
    text: '',
    tools: [],
    citations: [],
    usage: null,
    finishReason: '',
    refusal: false,
    error: null
  }
}

const KNOWN_TYPES = [
  'MESSAGE_START',
  'THINKING',
  'TEXT',
  'TOOL_USE',
  'TOOL_RESULT',
  'CITATION',
  'USAGE',
  'FINISH',
  'ERROR'
]

function cloneState(state) {
  return Object.assign({}, state, {
    tools: (state.tools || []).map(function (tool) {
      return Object.assign({}, tool)
    }),
    citations: (state.citations || []).map(function (cite) {
      return cite && typeof cite === 'object' ? Object.assign({}, cite) : cite
    }),
    usage: state.usage && typeof state.usage === 'object' ? Object.assign({}, state.usage) : state.usage,
    error: state.error ? Object.assign({}, state.error) : null
  })
}

function citationKey(cite) {
  if (cite && typeof cite === 'object') {
    if (cite.id !== undefined && cite.id !== null && cite.id !== '') {
      return 'id:' + cite.id
    }
    if (cite.url !== undefined && cite.url !== null && cite.url !== '') {
      return 'url:' + cite.url
    }
    return 'json:' + JSON.stringify(cite)
  }
  if (cite === null || cite === undefined || cite === '') {
    return ''
  }
  return 'value:' + String(cite)
}

function toolIdOf(chunk) {
  if (chunk.toolUseId !== undefined && chunk.toolUseId !== null && chunk.toolUseId !== '') {
    return String(chunk.toolUseId)
  }
  if (chunk.id !== undefined && chunk.id !== null && chunk.id !== '') {
    return String(chunk.id)
  }
  return ''
}

function textDelta(chunk) {
  const value = chunk.text
  return value === null || value === undefined ? '' : String(value)
}

export function applyChunk(previous, chunk) {
  if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) {
    return previous
  }
  const type = String(chunk.type || '').trim().toUpperCase()
  if (!type || KNOWN_TYPES.indexOf(type) === -1) {
    return previous
  }

  const next = cloneState(previous)
  if (chunk.conversationId !== undefined && chunk.conversationId !== null && chunk.conversationId !== '') {
    next.conversationId = chunk.conversationId
  }

  if (type === 'MESSAGE_START') {
    return next
  }

  if (type === 'THINKING') {
    next.thinking += textDelta(chunk)
    return next
  }

  if (type === 'TEXT') {
    next.text += textDelta(chunk)
    return next
  }

  if (type === 'TOOL_USE') {
    let id = toolIdOf(chunk)
    if (!id) {
      id = 'local-tool-' + String(next.tools.length + 1)
    }
    const name = chunk.toolName || chunk.name || ''
    const hasInput = chunk.toolInput !== undefined || chunk.input !== undefined
    const input = chunk.toolInput !== undefined ? chunk.toolInput : chunk.input
    let index = -1
    for (let i = 0; i < next.tools.length; i += 1) {
      if (next.tools[i].id === id) {
        index = i
        break
      }
    }
    if (index === -1) {
      next.tools.push({ id: id, name: name, input: hasInput ? input : null, result: null, status: 'running' })
    } else {
      const existing = next.tools[index]
      if (name) {
        existing.name = name
      }
      if (hasInput) {
        existing.input = input
      }
    }
    return next
  }

  if (type === 'TOOL_RESULT') {
    const id = toolIdOf(chunk)
    const result = chunk.toolResult !== undefined ? chunk.toolResult : (chunk.result !== undefined ? chunk.result : (chunk.text !== undefined ? chunk.text : ''))
    const failed = chunk.isError === true || String(chunk.status || '').toUpperCase() === 'ERROR'
    const status = failed ? 'error' : 'done'
    let index = -1
    if (id) {
      for (let i = 0; i < next.tools.length; i += 1) {
        if (next.tools[i].id === id) {
          index = i
          break
        }
      }
    }
    if (index === -1) {
      next.tools.push({
        id: id || ('orphan-result-' + String(next.tools.length + 1)),
        name: chunk.toolName || chunk.name || '',
        input: null,
        result: result,
        status: status
      })
    } else {
      const existing = next.tools[index]
      existing.result = result
      existing.status = status
      if (!existing.name && chunk.toolName) {
        existing.name = chunk.toolName
      }
    }
    return next
  }

  if (type === 'CITATION') {
    let incoming = []
    if (Array.isArray(chunk.citations)) {
      incoming = chunk.citations
    } else if (chunk.citation !== undefined && chunk.citation !== null) {
      incoming = [chunk.citation]
    }
    const seen = {}
    next.citations.forEach(function (cite) {
      const key = citationKey(cite)
      if (key) {
        seen[key] = true
      }
    })
    incoming.forEach(function (cite) {
      const key = citationKey(cite)
      if (!key || seen[key]) {
        return
      }
      seen[key] = true
      next.citations.push(cite && typeof cite === 'object' ? Object.assign({}, cite) : cite)
    })
    return next
  }

  if (type === 'USAGE') {
    if (chunk.usage !== undefined) {
      next.usage = chunk.usage && typeof chunk.usage === 'object' ? Object.assign({}, chunk.usage) : chunk.usage
    }
    return next
  }

  if (type === 'FINISH') {
    next.finishReason = chunk.finishReason === null || chunk.finishReason === undefined ? '' : String(chunk.finishReason)
    if (chunk.refusal === true || next.finishReason.toLowerCase() === 'refusal') {
      next.refusal = true
    }
    if (next.status !== 'error') {
      next.status = 'done'
    }
    return next
  }

  if (type === 'ERROR') {
    const detail = chunk.error && typeof chunk.error === 'object' ? chunk.error : {}
    const code = chunk.code || detail.code || chunk.errorCode || 'STREAM_ERROR'
    const message = chunk.message || chunk.text || detail.message || (typeof chunk.error === 'string' ? chunk.error : '') || '流式响应失败'
    next.status = 'error'
    next.error = { code: code, message: message }
    return next
  }

  return next
}

export function reduceChunks(chunks) {
  const list = Array.isArray(chunks) ? chunks : []
  return list.reduce(function (state, chunk) {
    return applyChunk(state, chunk)
  }, createAssistantState())
}
```
