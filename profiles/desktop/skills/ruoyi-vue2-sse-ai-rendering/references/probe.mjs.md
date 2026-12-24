# Node 探针：`probe.mjs`

复制为临时 `.mjs` 后，把 `src/utils/ai` 的绝对目录作为参数传入。它只导入纯模块，不导入依赖 Vue 别名的 `chat.js`。

```javascript
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = process.argv[2]
if (!dir) {
  console.error('用法：node probe.mjs <绝对路径到前端 src/utils/ai>')
  process.exit(2)
}

const base = pathToFileURL(path.resolve(dir) + path.sep)
const { createSseParser, decodeJsonFrame } = await import(new URL('sse.js', base).href)
const { createAssistantState, applyChunk, reduceChunks } = await import(new URL('blocks.js', base).href)
const { renderMarkdown } = await import(new URL('markdown.js', base).href)

let failed = 0

function check(name, condition) {
  if (condition) {
    console.log('PASS ' + name)
  } else {
    failed += 1
    console.error('FAIL ' + name)
  }
}

function collect(chunks) {
  const events = []
  const parser = createSseParser(function (event) { events.push(event) })
  chunks.forEach(function (chunk) { parser.feed(chunk) })
  parser.end()
  return events
}

function isRejected(fn) {
  try {
    fn()
    return false
  } catch (error) {
    return error instanceof Error
  }
}

// ---------- SSE 分帧正例与边界 ----------
const normal = collect(['event: TEXT\ndata: {"type":"TEXT","text":"甲"}\n\n'])
check('sse normal event', normal.length === 1 && normal[0].event === 'TEXT' && JSON.parse(normal[0].data).text === '甲')

// 特意把每个 CRLF 拆到不同 feed，并在 \r 后不立刻给 \n。
const crlf = collect([
  'event: TEXT\r',
  '\ndata: {"type":"TEXT",\r',
  '\ndata: "text":"跨片"}\r',
  '\n\r',
  '\n'
])
check('sse crlf split boundary', crlf.length === 1 && crlf[0].event === 'TEXT' && JSON.parse(crlf[0].data).text === '跨片')

const commented = collect([
  ': keep-alive\r\n',
  'id: 7\nretry: 1500\nfoo: bar\n',
  'event: THINKING\n',
  'data: {"type":"THINKING","text":"想"}\n',
  '\n'
])
check('sse comments unknown fields', commented.length === 1 && commented[0].event === 'THINKING' && commented[0].id === '7' && commented[0].retry === 1500 && JSON.parse(commented[0].data).text === '想')

const tail = collect(['event: FINISH\ndata: {"type":"FINISH","finishReason":"stop"}'])
check('sse tail flushed at end', tail.length === 1 && tail[0].event === 'FINISH' && JSON.parse(tail[0].data).finishReason === 'stop')

const crTail = collect(['event: ERROR\rdata: {"type":"ERROR","message":"boom"}\r'])
check('sse cr-only lines and tail', crTail.length === 1 && crTail[0].event === 'ERROR' && JSON.parse(crTail[0].data).message === 'boom')

// ---------- JSON 块解码：异常事件 ----------
const decoded = decodeJsonFrame({ event: 'text', data: '{"type":"TEXT","text":"甲"}' })
check('decode json object', decoded && decoded.type === 'TEXT' && decoded.text === '甲' && decoded.rawEvent === 'text')
check('decode DONE sentinel', decodeJsonFrame({ event: 'message', data: '[DONE]' }) === null)
check('decode malformed json rejected', isRejected(function () {
  decodeJsonFrame({ event: 'message', data: '{"type":' })
}))
check('decode non-object rejected', isRejected(function () {
  decodeJsonFrame({ event: 'message', data: '[1,2,3]' })
}))
check('decode missing type rejected', isRejected(function () {
  decodeJsonFrame({ event: 'message', data: '{"text":"没有类型"}' })
}))

// ---------- 状态机：归并与异常终态 ----------
const blank = createAssistantState()
let state = applyChunk(blank, { type: 'message_start', conversationId: 42 })
check('state conversation id', state.conversationId === 42 && state.status === 'streaming')

state = applyChunk(state, { type: 'THINKING', text: '先想' })
state = applyChunk(state, { type: 'THINKING', text: '一下' })
check('state thinking deltas', state.thinking === '先想一下')

state = applyChunk(state, { type: 'TEXT', text: '你' })
state = applyChunk(state, { type: 'TEXT', text: '好' })
check('state text deltas', state.text === '你好')

state = applyChunk(state, { type: 'TOOL_USE', toolUseId: 'call_1', toolName: 'lookup', toolInput: { q: '合同' } })
state = applyChunk(state, { type: 'TOOL_USE', toolUseId: 'call_2', toolName: 'other', toolInput: {} })
state = applyChunk(state, { type: 'TOOL_RESULT', toolUseId: 'call_1', toolResult: { ok: true } })
const tool1 = state.tools.filter(function (tool) { return tool.id === 'call_1' })[0]
check('state tool merged by id', state.tools.length === 2 && tool1 && tool1.status === 'done' && tool1.name === 'lookup' && tool1.input.q === '合同' && tool1.result.ok === true && state.tools[1].status === 'running')

state = applyChunk(state, { type: 'CITATION', citations: [{ id: 'c1', url: 'https://example.com/a' }] })
state = applyChunk(state, { type: 'CITATION', citations: [{ id: 'c1', url: 'https://example.com/a' }, { id: 'c2', url: 'https://example.com/b' }] })
check('state citations deduped', state.citations.length === 2 && state.citations[1].id === 'c2')

state = applyChunk(state, { type: 'USAGE', usage: { totalTokens: 12 } })
check('state usage stored', state.usage && state.usage.totalTokens === 12)

state = applyChunk(state, { type: 'FINISH', finishReason: 'stop' })
check('state finish done', state.status === 'done' && state.finishReason === 'stop' && state.refusal === false)
check('state input not mutated', blank.conversationId === '' && blank.tools.length === 0 && blank.text === '' && blank.status === 'streaming')

const beforeUnknown = JSON.stringify(state)
const sameState = applyChunk(state, { type: 'FUTURE_EVENT', payload: 1 })
check('state unknown ignored', sameState === state && JSON.stringify(state) === beforeUnknown)

const orphan = reduceChunks([{ type: 'TOOL_RESULT', toolUseId: 'late_1', toolResult: 'done' }])
check('state orphan tool result kept', orphan.tools.length === 1 && orphan.tools[0].id === 'late_1' && orphan.tools[0].status === 'done' && orphan.tools[0].result === 'done')

const refusal = reduceChunks([
  { type: 'MESSAGE_START', conversationId: 'c-9' },
  { type: 'TEXT', text: '不能提供' },
  { type: 'FINISH', finishReason: 'refusal' }
])
check('state refusal flagged', refusal.refusal === true && refusal.status === 'done' && refusal.conversationId === 'c-9')

const errored = reduceChunks([
  { type: 'MESSAGE_START' },
  { type: 'TEXT', text: '半句' },
  { type: 'ERROR', code: 'UPSTREAM', message: '模型不可用' },
  { type: 'FINISH', finishReason: 'stop' }
])
check('state error terminal', errored.status === 'error' && errored.error && errored.error.code === 'UPSTREAM' && errored.error.message === '模型不可用' && errored.text === '半句')

// ---------- Markdown 正反例与协议限制 ----------
const rawHtml = renderMarkdown('<img src=x onerror=alert(1)>')
check('md raw html escaped', rawHtml.indexOf('<img') === -1 && rawHtml.indexOf('&lt;img src=x onerror=alert(1)&gt;') !== -1)

const fence = renderMarkdown('```js\nconst a = 1 < 2\n```')
check('md code fence escaped', fence.indexOf('<pre class="ai-pre">') !== -1 && fence.indexOf('language-js') !== -1 && fence.indexOf('&lt; 2') !== -1 && fence.indexOf('<span') === -1)

const evilFence = renderMarkdown('```js" onload="alert(1)\n</code><img src=x onerror=alert(1)>\n```')
check('md fence info cannot inject', evilFence.indexOf('<pre') === -1 && evilFence.indexOf('<img') === -1 && evilFence.indexOf('&lt;img') !== -1)

const goodLinks = renderMarkdown('[文档](https://example.com/a?x=1&y=2) [邮件](mailto:ops@example.com) [HTTP](http://example.com)')
check('md valid links allowed', goodLinks.indexOf('href="https://example.com/a?x=1&amp;y=2"') !== -1 && goodLinks.indexOf('href="mailto:ops@example.com"') !== -1 && goodLinks.indexOf('href="http://example.com"') !== -1 && goodLinks.indexOf('rel="noopener noreferrer"') !== -1)

const jsLink = renderMarkdown('[点我](javascript:alert(1))')
const mixedCaseLink = renderMarkdown('[点我](JaVaScRiPt:alert(1))')
const dataLink = renderMarkdown('[点我](data:text/html,<script>alert(1)</script>)')
const relativeLink = renderMarkdown('[点我](//evil.example/x)')
check('md unsafe links blocked', [jsLink, mixedCaseLink, dataLink, relativeLink].every(function (html) {
  return html.indexOf('href') === -1 && html.indexOf('点我') !== -1
}) && jsLink.indexOf('javascript:') === -1 && mixedCaseLink.toLowerCase().indexOf('javascript:') === -1 && dataLink.indexOf('script') === -1)

const blocks = renderMarkdown('## 标题 <x>\n\n- 甲\n- 乙\n\n1. 一\n2. 二')
check('md heading and list', blocks.indexOf('<h2>标题 &lt;x&gt;</h2>') !== -1 && blocks.indexOf('<ul><li>甲</li><li>乙</li></ul>') !== -1 && blocks.indexOf('<ol><li>一</li><li>二</li></ol>') !== -1)

const inline = renderMarkdown('**粗体** 和 *斜体* 与 `a < b`')
check('md inline code and emphasis', inline.indexOf('<strong>粗体</strong>') !== -1 && inline.indexOf('<em>斜体</em>') !== -1 && inline.indexOf('<code class="ai-inline-code">a &lt; b</code>') !== -1)

if (failed > 0) {
  console.error('FAILED ' + failed)
  process.exitCode = 1
} else {
  console.log('ALL PASS')
}
```

跑到 `FAIL sse crlf split boundary` 说明解析器没正确挂起跨块的 CR；不要放宽断言，修 `sse.js` 后复跑。探针里出现的 `MODULE_TYPELESS_PACKAGE_JSON` 只是 Node 对无 `type` 字段 `.js` 的模块探测提示，退出码和最终汇总才是判据。
