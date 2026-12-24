# 参考实现：`src/utils/ai/sse.js`

纯模块，零依赖。导入它不会访问 DOM；`readSseStream` 只在真正读取响应体时使用 `TextDecoder`。

```javascript
/* global TextDecoder */
/**
 * 增量 SSE 帧解析器：只吃字符串，不碰 DOM，可在 Node 中直接验证。
 * 兼容 CRLF / CR / LF、多行 data、注释、未知字段、id/retry，以及流结束时冲刷残帧。
 */
export function createSseParser(onEvent) {
  if (typeof onEvent !== 'function') {
    throw new TypeError('onEvent 必须是函数')
  }
  let buffer = ''
  let firstChunk = true
  let eventName = ''
  let dataLines = []
  let lastEventId = ''
  let retry = null

  function dispatch() {
    const rawEvent = eventName || 'message'
    const hasData = dataLines.length > 0
    const data = hasData ? dataLines.join('\n') : ''
    // 空白行无论有没有 data 都重置事件名与数据缓冲。
    eventName = ''
    dataLines = []
    if (hasData) {
      onEvent({ event: rawEvent, data: data, id: lastEventId, retry: retry })
    }
  }

  function consumeLine(line) {
    if (line === '') {
      dispatch()
      return
    }
    if (line.charCodeAt(0) === 58) {
      return
    }
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.charCodeAt(0) === 32) {
      value = value.slice(1)
    }
    if (field === 'event') {
      eventName = value
    } else if (field === 'data') {
      dataLines.push(value)
    } else if (field === 'id') {
      if (value.indexOf('\u0000') === -1) {
        lastEventId = value
      }
    } else if (field === 'retry') {
      if (/^\d+$/.test(value)) {
        retry = Number(value)
      }
    }
  }

  function drain(final) {
    let start = 0
    let i = 0
    while (i < buffer.length) {
      const ch = buffer.charAt(i)
      if (ch !== '\r' && ch !== '\n') {
        i += 1
        continue
      }
      // 块尾的 CR 可能是 CRLF 的前半截，等下一块或 end() 再判。
      if (ch === '\r' && i === buffer.length - 1 && !final) {
        break
      }
      consumeLine(buffer.slice(start, i))
      if (ch === '\r' && buffer.charAt(i + 1) === '\n') {
        i += 2
      } else {
        i += 1
      }
      start = i
    }
    buffer = buffer.slice(start)
  }

  return {
    feed(chunk) {
      if (chunk === null || chunk === undefined || chunk === '') {
        return
      }
      let text = String(chunk)
      if (firstChunk && text.length > 0) {
        firstChunk = false
        if (text.charCodeAt(0) === 0xFEFF) {
          text = text.slice(1)
        }
      }
      if (!text) {
        return
      }
      buffer += text
      drain(false)
    },
    end() {
      firstChunk = false
      drain(true)
      if (buffer.length > 0) {
        consumeLine(buffer)
        buffer = ''
      }
      dispatch()
    }
  }
}

/**
 * 从一个已分帧的 SSE 事件解出结构化 assistant 块。
 * 这里只信任 JSON 数据；坏帧直接抛错，让传输层失败而不是静默丢内容。
 */
export function decodeJsonFrame(frame) {
  if (!frame || typeof frame.data !== 'string') {
    throw new TypeError('SSE 帧缺少字符串 data')
  }
  if (frame.data.trim() === '[DONE]') {
    return null
  }
  let payload
  try {
    payload = JSON.parse(frame.data)
  } catch (error) {
    const wrapped = new Error('SSE 数据帧不是合法 JSON')
    wrapped.cause = error
    wrapped.frame = frame
    throw wrapped
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const error = new Error('SSE 数据帧必须是 JSON 对象')
    error.frame = frame
    throw error
  }
  const rawType = payload.type || frame.event
  const type = String(rawType === null || rawType === undefined ? '' : rawType).trim().toUpperCase()
  if (!type || type === 'MESSAGE') {
    const error = new Error('SSE 数据块缺少 type 或 event')
    error.frame = frame
    throw error
  }
  return Object.assign({}, payload, { type: type, rawEvent: frame.event })
}

/**
 * 把 fetch 的 ReadableStream 逐块喂给解析器。
 * UTF-8 多字节字符可能跨网络分片，必须用 decode(..., { stream: true }) 并在 EOF 再 decode() 收尾。
 */
export async function readSseStream(body, onEvent) {
  if (!body || typeof body.getReader !== 'function') {
    throw new TypeError('响应体不支持 ReadableStream.getReader')
  }
  const parser = createSseParser(onEvent)
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  let step
  try {
    do {
      step = await reader.read()
      if (!step.done) {
        parser.feed(decoder.decode(step.value, { stream: true }))
      }
    } while (!step.done)
    const tail = decoder.decode()
    if (tail) {
      parser.feed(tail)
    }
    parser.end()
  } finally {
    reader.releaseLock()
  }
}
```
