# 参考实现：`src/api/ai/chat.js`

只使用浏览器原生流式能力，零新增依赖。调用前从 `src/utils/request.js` 核对鉴权头名与前缀；标准 RuoYi-Vue 默认是 `Authorization: Bearer <token>`，自定义 token 头项目只改两个常量。

```javascript
import { getToken } from '@/utils/auth'
import { decodeJsonFrame, readSseStream } from '@/utils/ai/sse'

const API_BASE = process.env.VUE_APP_BASE_API || ''

// 与现有 axios 请求拦截器保持同口径；项目若用自定义头/无前缀，只调整这两个常量。
const AUTH_HEADER = 'Authorization'
const AUTH_PREFIX = 'Bearer '

function joinUrl(base, path) {
  if (!base) {
    return path
  }
  return String(base).replace(/\/+$/, '') + '/' + String(path).replace(/^\/+/, '')
}

function authHeaders() {
  const token = getToken()
  if (!token) {
    return {}
  }
  const headers = {}
  headers[AUTH_HEADER] = AUTH_PREFIX + token
  return headers
}

async function readTextSafely(response) {
  try {
    return await response.text()
  } catch (error) {
    return ''
  }
}

/**
 * 发起一轮流式对话。
 * @param {Object} options
 * @param {string} options.path 后端 controller 的真实流式映射，例如项目现有接口前缀下的绝对路径。
 * @param {Object} options.payload 按后端请求 DTO 组好的对象。
 * @param {Function} options.onChunk 每个已解码块的回调，类型已转大写。
 * @param {AbortSignal} [options.signal] 可选取消信号。
 */
export async function streamAiChat(options) {
  const config = options || {}
  if (typeof config.path !== 'string' || config.path.charAt(0) !== '/') {
    throw new TypeError('path 必须是后端流式接口的绝对路径')
  }

  const url = joinUrl(API_BASE, config.path)
  const headers = Object.assign({
    'Content-Type': 'application/json',
    'Accept': 'text/event-stream'
  }, authHeaders())

  const response = await fetch(url, {
    method: 'POST',
    headers: headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(config.payload || {}),
    signal: config.signal
  })

  if (!response.ok) {
    const detail = await readTextSafely(response)
    const message = response.status === 401
      ? '登录状态已失效，请重新登录'
      : ('AI 流式请求失败（HTTP ' + response.status + '）')
    const error = new Error(message)
    error.status = response.status
    error.detail = detail
    throw error
  }

  const contentType = response.headers.get('content-type') || ''
  if (contentType.toLowerCase().indexOf('text/event-stream') === -1) {
    const detail = await readTextSafely(response)
    const error = new Error('AI 接口未返回 text/event-stream')
    error.status = response.status
    error.code = 'INVALID_CONTENT_TYPE'
    error.detail = detail
    throw error
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const error = new Error('当前浏览器不支持 ReadableStream.getReader')
    error.code = 'STREAM_UNSUPPORTED'
    throw error
  }

  let terminalSeen = false
  await readSseStream(response.body, function (frame) {
    const chunk = decodeJsonFrame(frame)
    if (!chunk) {
      return
    }
    if (chunk.type === 'FINISH' || chunk.type === 'ERROR') {
      terminalSeen = true
    }
    if (typeof config.onChunk === 'function') {
      config.onChunk(chunk)
    }
  })

  if (!terminalSeen) {
    const error = new Error('SSE 流在 FINISH/ERROR 之前提前结束')
    error.code = 'STREAM_TRUNCATED'
    throw error
  }
}
```

说明：

- `config.path` 不在通用模块里写死，由项目的 API/页面配置传入后端实际映射；如后端不是 POST JSON，只改这个薄层的方法、headers/body 组装，不要改解析器和 reducer。
- 正常情况下 `credentials:'same-origin'` 与自定义 token 头可同时成立；API base 为跨域绝对地址时，应沿用项目现有 CORS/凭据策略，不擅自加 `Access-Control` 逻辑。
- `onChunk`、JSON 解析或回调中的异常会让 Promise 拒绝；页面 catch 后保留已累积的文本并展示 ERROR。
- 如果项目的真实后端只用 `[DONE]` 结束而没有 FINISH/ERROR 块，以真实契约为准调整 `terminalSeen` 的判定，不要同时把探针里的完成语义改掉。
