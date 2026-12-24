---
name: ruoyi-vue2-sse-ai-rendering
description: "在 RuoYi Vue2/Element UI 旧前端零新增依赖接入 token 鉴权 SSE AI 助手并完成提交前验证；当用户要在旧 RuoYi-Vue 前端实现原生 fetch 流式对话、增量内容块与安全 Markdown 渲染，或排查 ESLint 忽略新目录、新 Node 下 Vue CLI 构建失败、构建产物缺少新路由时使用。"
whenToUse: "用户说在 RuoYi-Vue、Vue2、Element UI 旧项目里加 AI 助手、流式输出、打字机、思考过程、工具调用、引用角标，或要求旧前端零依赖接 SSE、定位 ESLint 全文件被忽略、旧 webpack 报 ERR_OSSL_EVP_UNSUPPORTED、构建成功但新页面没进产物时加载。不用于 TDesign/Vite 或纯后端 AI 编排。"
---

# RuoYi Vue2 / Element UI 旧前端零新增依赖接入 SSE AI 助手

目标：在旧 RuoYi-Vue 前端落地 token 鉴权的流式 AI 页面，思考、正文、工具调用、引用、用量、结束和错误都能显示；解析、块归并和 Markdown 渲染是不依赖 DOM 的纯模块，可用 Node 直接验证；提交前用真实 ESLint、旧 Vue CLI 构建和产物检索闭环。

## 模块划分

| 前端路径 | 职责 | 完整参考 |
|---|---|---|
| `src/utils/ai/sse.js` | 增量 SSE 分帧、UTF-8 流读取、JSON 块解码，导入时无 DOM 依赖 | [sse.js](references/sse.js.md) |
| `src/utils/ai/blocks.js` | 纯 reducer：把块序列折成一条 assistant 消息视图 | [blocks.js](references/blocks.js.md) |
| `src/utils/ai/markdown.js` | 零新依赖轻量 Markdown：原始 HTML 一律转义，只生成受控标签，链接只放行白名单协议 | [markdown.js](references/markdown.js.md) |
| `src/api/ai/chat.js` | 原生 `fetch` + `ReadableStream`，带现有 token、HTTP/协议错误和截断检测 | [chat.js](references/chat-api.js.md) |
| `src/views/ai/index.vue` 与 `components/MessageBubble.vue` | 页面编排与内容块展示；只有清洗后的 Markdown 能进 `v-html` | [UI 接入](references/ui-integration.md) |
| `src/router/index.js` | 独立助手页挂到常驻路由区，不挂动态权限路由 | 见步骤 5 |
| Node 探针 | 只导入三个纯模块，验证正反例、异常块和分片边界 | [probe.mjs](references/probe.mjs.md) |

不新增 npm 依赖，不改 `package.json`/lockfile，不把 `.js` 纯模块改成依赖 `@/` 或 Vue/DOM 的实现。

## Steps

### 1. 先读接口契约和前端约定，再写第一行代码

在目标前端根目录执行：

```powershell
Set-Location $fe
node -v
(Get-Content package.json -Raw | ConvertFrom-Json).scripts | Format-List
if (Test-Path .eslintignore) { Get-Content .eslintignore -Raw }
Test-Path node_modules\.bin\eslint.cmd
Test-Path node_modules\@vue\cli-service\bin\vue-cli-service.js
Select-String -Path src\utils\request.js -Pattern 'getToken|Authorization|baseURL|interceptors.request'
Select-String -Path src\utils\auth.js -Pattern 'getToken|setToken|removeToken'
Select-String -Path src\router\index.js -Pattern 'export const constantRoutes|export const dynamicRoutes|export default'
Select-String -Path src\permission.js,src\store\modules\permission.js -Pattern 'dynamicRoutes|filterDynamicRoutes|addRoutes' -ErrorAction SilentlyContinue
```

再去后端读流式 controller、请求 DTO 和块 DTO，记下六件事：流式接口的 HTTP 方法、完整路径及请求字段；响应是否声明 `text/event-stream`；事件名大小写；`conversationId` 在哪个块返回；工具调用与结果共用哪个 ID 字段；完成、拒绝、错误分别怎么表示。接口路径、业务提示词、仓库名、端口只属于当前项目，不写死进公共模块。

证据里的后端块可按下表理解；**字段名以实际 DTO 为准**，不同就改 reducer 的取值，不改 UI 结构：

| 块（大小写不敏感） | 归并结果 |
|---|---|
| `MESSAGE_START` | 写入 `conversationId`，状态 `streaming`；首轮新建会话也能拿到会话号 |
| `THINKING` | `thinking` 按增量累积，不混入正文 |
| `TEXT` | `text` 按增量累积 |
| `TOOL_USE` | 以 `toolUseId` 建/合并工具项，保存 `toolName`、`toolInput`，状态 `running` |
| `TOOL_RESULT` | 仍按 `toolUseId` 找同一项写结果并置 `done`，不按数组下标或名称猜 |
| `CITATION` | 归并引用列表，按 id/url 去重 |
| `USAGE` | 保存用量对象 |
| `FINISH` | 写 `finishReason` 并置 `done`；`finishReason` 为 `refusal` 或显式 `refusal:true` 时标拒绝 |
| `ERROR` | 写 `error:{code,message}` 并置 `error` 终态，不把错误拼进正文 |

先判断隐藏助手路由在现有权限流程里会不会被过滤：常驻路由通常叫 `constantRoutes`，需后端菜单授权的动态路由通常叫 `dynamicRoutes`。只把页面放到动态区，可能源码存在、构建也成功，但运行时被 `filterDynamicRoutes` 丢掉。

### 2. 建纯模块和页面文件

按上表新建目录，把五份参考代码落到对应文件。三个 `src/utils/ai/*` 文件只导出纯函数/状态函数，不 `import` Vue、Element UI、`@/utils/request` 或任何 DOM；`TextDecoder` 只在真正消费流时使用，导入模块本身不触碰 `window`/`document`。`src/api/ai/chat.js` 才允许使用 `@/utils/auth` 别名。

### 3. 用原生 fetch 接流，并手工补齐 axios 拦截器做的事

- axios 0.24 不能把响应作为增量流读取；本页只用浏览器/Node 自带的 `fetch`、`response.body.getReader()`、`TextDecoder` 和 `AbortController`，不装 `eventsource`、`axios-sse` 等包。`EventSource` 也不能带自定义 token 请求头，不适合这里的 POST+鉴权场景。
- 写 API 前先读 `src/utils/request.js`。参考代码中 `AUTH_HEADER = 'Authorization'`、`AUTH_PREFIX = 'Bearer '` 是标准 RuoYi-Vue 口径；若拦截器实际用 `token` 头、无前缀、其他前缀或 cookie，就照现有代码改这两个常量，不新增一套约定。base 继续取 `process.env.VUE_APP_BASE_API`。
- `fetch` 不经过 axios 拦截器：每次调用时从 `getToken()` 现取 token；检查 `response.ok`、`content-type` 包含 `text/event-stream`、`response.body.getReader` 存在。401/非 2xx 抛带 `status`、`detail` 的错误，由页面展示并沿用项目登录失效处理。
- 调用方只传后端 controller 的真实 `path`、按请求 DTO 组好的 `payload`、可选 `signal` 和 `onChunk`。参考 API 用 `POST`、JSON body、`Accept: text/event-stream`；若后端声明的是其他方法或参数位置，以契约为准改这一个薄层。
- `readSseStream` 按 UTF-8 增量解码，每个帧交 `decodeJsonFrame`：合法 JSON 对象取 `payload.type || frame.event` 转大写；`[DONE]` 返回 `null`；坏 JSON、非对象或无法识别类型直接抛错，不能静默吞帧。
- 收到 `FINISH` 或 `ERROR` 才记终态；流在两者之前 EOF，抛 `STREAM_TRUNCATED`，由页面把已有半截正文保留并显示错误。已经收到部分内容后不要自动重发 POST，避免重复生成或重复工具调用。

### 4. 修好分帧边界，再用不可变 reducer 归并内容块

**SSE 分帧的硬点**：

- 行结束符兼容 `\r\n`、`\r`、`\n`；**`\r\n` 可能一块以 `\r` 结尾、下一块以 `\n` 开头**。块末尾的 `\r` 先挂起，下一块到来或 `end()` 时再决定它是不是 CRLF；不能马上当独立换行，否则后一个 `\n` 会变成空白行，提前派发并丢掉 event/data。
- 同一事件多条 `data:` 用 `\n` 拼接后一次派发；只在收到空白行时有 data 才回调。`:` 开头的注释、未知字段、`id`、`retry` 按 SSE 规则处理；`event:` 保留原大小写交上层归一。空 `data`、空流、只有注释不产生事件。
- `end()` 冲刷没有末尾换行/空行的残帧，包括以裸 `\r` 结束的最后一行；一次性 `response.text()` 或只按 `\n\n` 切分都不算增量解析。
- 参考 reducer 是纯函数：`applyChunk(prev, chunk)` 复制状态、工具数组、引用、用量和错误对象，再返回新状态，不改入参。未知类型和非法块原样返回。正文/思考每块的 `text` 是增量，用追加；若实际后端发累计快照，改 reducer 为替换而不是在 UI 补救。
- 工具项固定形状 `{id,name,input,result,status}`；先到的孤立结果也保留为独立工具项，避免信息丢失。引用按 `id`、其次 `url`、再序列化值去重。错误后即使又收到 `FINISH` 也不把 `error` 状态洗成 `done`。

### 5. 挂常驻路由，安全展示内容块

在 `constantRoutes`（不是 `dynamicRoutes`）末尾加，`Layout` 用文件已有的导入；子路由名和根节点类名是后续产物检索的稳定标识：

```js
{
  path: '/ai/assistant',
  component: Layout,
  hidden: true,
  redirect: '/ai/assistant/index',
  children: [
    {
      path: 'index',
      name: 'AiAssistant',
      component: () => import('@/views/ai/index'),
      meta: { title: 'AI 助手' }
    }
  ]
}
```

页面按 [UI 接入](references/ui-integration.md) 组装：

- 发送时先 push 用户消息，再 push `Object.assign({ role: 'assistant' }, createAssistantState())`；每次 `onChunk` 用 `applyChunk` 得到新状态并 `this.$set(messages, index, next)`，同时把 `next.conversationId` 存为当前会话号，下一次请求按后端 DTO 带回。发送中禁用重复提交；新对话清空消息、草稿和 `conversationId`。
- `MessageBubble` 分开展示：可折叠 `thinking`、Markdown 正文、工具名/入参/结果/状态、引用、用量、`refusal`、`error`、`status==='streaming'` 指示。思考、工具入参结果、错误、用量都用 `{{ }}` 或 `<pre>{{ }}</pre>`，让 Vue 转义。
- **只有 `renderMarkdown(message.text)` 的返回值可以 `v-html`**。Markdown 实现不解析任何模型原始 HTML：文本片段进入 HTML 拼接前一律过 `escapeHtml`（`& < > " '`），标签只由扫描器生成 `p/br/h1-h6/ul/ol/li/pre/code/strong/em/del/hr/a`，代码块语言只允许短白名单字符；行内代码内容完全转义。链接先用 `safeUrl` 校验原始 URL，仅允许 `http://`、`https://`、`mailto:`，拒绝 `javascript:`、`data:`、`vbscript:`、协议相对地址、控制字符和解析失败地址；不合法链接只显示标签文字，不生成 `href`。合法外链固定 `target="_blank" rel="noopener noreferrer"`。
- 引用卡片的 `href` 也走同一个 `safeUrl`；没有安全 URL 就渲染纯文本。不要把后端引用 URL 直接绑到 `:href`。

### 6. 跑 Node 纯函数探针，红了就修到绿

```powershell
$fe = '<前端仓库根目录>'
$skillDir = '<本技能所在目录>'
$probe = Join-Path $env:TEMP 'ai_fe_probe.mjs'
Copy-Item (Join-Path $skillDir 'references\probe.mjs.md') $probe -Force
node $probe (Join-Path $fe 'src\utils\ai')
"probe exit=$LASTEXITCODE"
```

探针是 `.mjs`，用绝对目录的 `file://` URL 导入三个 `.js`；不要导入带 `@/` 别名的 `chat.js`。成功判据是退出码 0 且最后打印 `ALL PASS`。覆盖：

- SSE：普通事件；**CRLF 在 `\r`/`\n` 分片边界拆开**；多行 data 拼成可解析 JSON；注释、id/retry、未知字段忽略；无尾换行的残帧和仅 CR 行尾在 `end()` 冲刷。
- 异常：坏 JSON、非对象 JSON、缺 type/event 被 `decodeJsonFrame` 拒绝；`ERROR` 终态、`finishReason:'refusal'` 标记、错误后再来 `FINISH` 不覆盖错误。
- 状态：会话号；thinking/text 增量；同 ID 工具调用与结果合并、别的工具不受影响；孤立结果保留；引用去重；usage；finish；未知类型忽略；入参和初始空状态不被修改。
- Markdown 正反例：原始 `<img>`/`<script>` 被转义；围栏代码内 HTML 被转义且语言信息不能注入属性；http/https/mailto 链接生成受控 anchor；`javascript:`（含大小写混写）、`data:`、协议相对 URL 不产生链接；标题、有序/无序列表、行内代码、强调正常。

如果普通 LF 事件过、CRLF 跨分片 FAIL，按步骤 4 把行尾 `\r` 改为跨块挂起；保留失败用例并复跑，不准删断言或把喂入改成整包。Node 22 对无 `type:module` 的 `.js` 导入可能打印 `MODULE_TYPELESS_PACKAGE_JSON` 警告，以退出码和 `PASS`/`ALL PASS` 判定；不要为此改 `package.json` 的模块类型，旧 Vue CLI 的 CommonJS 配置会受影响。

### 7. 用本地 ESLint 真检查新增文件

```powershell
Set-Location $fe
$targets = @('src\api\ai', 'src\utils\ai', 'src\views\ai')
$files = @(Get-ChildItem -Path $targets -Recurse -File -Include *.js,*.vue | ForEach-Object { $_.FullName })
if ($files.Count -eq 0) { throw '没有找到新增前端文件' }
& .\node_modules\.bin\eslint.cmd --no-ignore -c .eslintrc.js --ext .js,.vue $files
$lintExit = $LASTEXITCODE
"lint exit=$lintExit"
if ($lintExit -ne 0) { throw '新增 AI 文件 ESLint 未通过' }
```

判成功必须同时满足：直调项目本地 ESLint；输出不是 `Oops! Something went wrong! ... all of the files matching the glob pattern ... are ignored`；没有任何 error，退出码 0。项目脚本名不一定叫 `lint`，不要猜 `npm run lint`，也不要让全局 `eslint`/缓存替代本地版本。

`.eslintignore` 可能把新目录整体跳过，`--no-ignore` 才会真正读代码；对显式传入的这些新文件执行是可控的。若仓库的 `src/router/index.js` 本来就有 lint 基线错误，不要把整个旧文件塞进本次命令后顺手大改无关行；用 `git diff -- src/router/index.js` 复核只新增路由块，新增三个目录则必须真正 lint 通过。

### 8. 新 Node 上配置 legacy OpenSSL provider 跑旧 Vue CLI 构建

```powershell
Set-Location $fe
$buildStart = Get-Date
$buildLog = Join-Path $env:TEMP 'fe_build.log'
$env:NODE_OPTIONS = '--max_old_space_size=8192 --openssl-legacy-provider'
node node_modules\@vue\cli-service\bin\vue-cli-service.js build --mode development 2>&1 | Tee-Object -FilePath $buildLog
$buildExit = $LASTEXITCODE
"build exit=$buildExit"
if ($buildExit -ne 0) { throw "Vue CLI 构建失败，日志：$buildLog" }
if (-not (Select-String -Path $buildLog -Pattern 'Build complete' -Quiet)) { throw '未见 Build complete，不判成功' }
```

旧 Vue CLI/webpack 4 在 OpenSSL 3 的新 Node 上会因 md4 等算法报 `ERR_OSSL_EVP_UNSUPPORTED`；`NODE_OPTIONS` 里的 `--openssl-legacy-provider` 是让旧工具链恢复可用，不是升级依赖。内存选项按项目大小保留 `--max_old_space_size=8192`。若 `package.json` 已声明经过维护的正式构建脚本，可保持同一 `NODE_OPTIONS` 运行该脚本；否则用上面直调本地 CLI 的已验证路径。退出码必须为 0，且日志出现 `Build complete`；只看到滚动的资源清单、进度到某百分比、或 PowerShell 管道没抛异常都不够。若报 `bad option: --openssl-legacy-provider`，是所用 Node 构建不支持该开关，换支持它的 Node 版本，不要改源码消错。

### 9. 到刚生成的产物里核对新路由和页面，再检查改动范围

```powershell
$dist = Join-Path $fe 'dist'
$jsFiles = @(Get-ChildItem $dist -Recurse -File -Filter *.js)
$fresh = @($jsFiles | Where-Object { $_.LastWriteTime -ge $buildStart }).Count
$routeHits = @($jsFiles | Select-String -SimpleMatch -Pattern 'ai/assistant','AiAssistant' -List | Select-Object -First 3)
$pageHits = @($jsFiles | Select-String -SimpleMatch -Pattern 'ai-page' -List | Select-Object -First 3)
"fresh js=$fresh"
$routeHits | ForEach-Object { "route $($_.Filename):$($_.LineNumber)" }
$pageHits | ForEach-Object { "page  $($_.Filename):$($_.LineNumber)" }
if ($fresh -eq 0 -or $routeHits.Count -eq 0 -or $pageHits.Count -eq 0) { throw '产物未同时命中新路由与新页面标识，或 dist 没有新写入' }
Set-Location $fe
git status --short
git diff --stat
git diff -- package.json package-lock.json yarn.lock pnpm-lock.yaml
```

`ai/assistant`/`AiAssistant` 证明路由进了入口侧代码，`ai-page` 是 `views/ai/index.vue` 根节点稳定类名，证明页面代码进了某个（通常按哈希命名的异步）chunk。两者都要在 `dist` 的 JS 中被新写入的文件命中。不要只看 `Build complete` 或只搜一个旧入口；路由未被真正引用或页面被权限分支排除时，构建仍可能成功但没有新页面。

依赖清单的 diff 应为空，`git status --short` 只应出现新增 AI 源文件与路由文件的预期改动（生成目录是否忽略按仓库现状，不擅自提交 `dist`）。

### 10. 只有在服务真跑起来后才宣布联调通过

静态探针和构建不验证真实 token 头名、后端请求字段或网络流。条件允许时启动前后端，用有效登录态打开常驻助手路由发一轮：看首块是否写会话号、正文是否逐步增长、thinking 是否独立、两个工具是否各按 ID 配对、引用和用量是否显示；再验证无效 token、非 SSE 响应、后端 ERROR、主动断流和停止后不自动重发。没有实际联调就把结论限定为“纯模块探针、ESLint、构建及产物检索通过”，并列出未跑的运行时项。

## Pitfalls

- **把“全文件被忽略”当成 lint 通过**：ESLint 7 遇到目录被 `.eslintignore` 跳过会报 Oops 而非检查代码。必须先读忽略文件，再直调本地 bin 加 `--no-ignore`；输出错误被 CSS 漂亮忽略不等于 0 error。
- **顺手 lint 整个旧路由文件**：基线可能已有缩进/空行/引号错误，会淹没本次新增问题。新增目录全量真 lint；旧入口只复核 diff 并保持原有风格。
- **用全局 eslint 或 npm 脚本名猜测**：旧项目依赖里的 ESLint、parser、plugin 版本决定规则；用 `node_modules\.bin\eslint.cmd` 与仓库配置。不要为过 lint 新增插件或改写共享配置。
- **只用整块 `split(/\r?\n/)` 或正则找空行**：会漏掉 `\r` 在块尾、`\n` 在下一块的 CRLF 拆分；也可能把多行 data 逐行当 JSON 解析。按参考状态机挂起尾 CR，多行 join 后再 decode。
- **把 axios 当成还能用**：axios 0.24 没流式响应；即使升级也不是零新增依赖方案。新增 fetch 后 token、base、401 处理都要自己镜像，不能假定拦截器生效。
- **把 token 放查询串用 EventSource**：会泄露到日志/history，也不符合现有请求头口径。用 fetch POST + Accept SSE + 头部鉴权。
- **在 Markdown 渲染后补过滤，或先拼原始 HTML 再 escape**：会把生成标签也转义或让模型 HTML 混入。参考实现只对原始文本转义并只生成白名单标签；不要图省事引入新 Markdown 库或把未清洗内容给 `v-html`。复用项目已有 highlight.js 时也只能装饰已转义代码，并维护受控输出；不能用 `v-html` 显示 citation.url、工具结果或报错文本。
- **工具按出现顺序/名称配对**：并行调用或结果乱序会串结果。必须按稳定 `toolUseId`，缺 ID 的孤立结果单独保留。
- **只凭 FINISH 就认为一切正常**：ERROR 是终态，拒绝要单独标记；`readSseStream` 正常 EOF 但没见 FINISH/ERROR 属于截断，应保留已有文字并报错。
- **以为流结束自动就是完成**：`onChunk` 后必须替换整条响应式消息对象，不能只改原对象里未声明字段；Vue2 用 `this.$set` 或整项替换。
- **把路由塞进动态区或只看源码 import**：后端菜单没下发就会被权限过滤；挂 `constantRoutes` 后仍要在 dist 对新路由和新页面类名双检索，并确认命中文件是本次构建写入的。
- **旧 Node 直接跑新 CLI 报 OpenSSL 错后去改 webpack/config**：优先给进程加 `--openssl-legacy-provider`，确认退出码和完成日志；开关不支持才换 Node 版本。`Tee-Object` 日志只是证据，不能代替 `$LASTEXITCODE`。
- **把 Node 的 typeless-package 警告当探针失败，或添 `type:module`**：警告来自用 `.mjs` 导入 ESM 语法的 `.js`；看 `PASS` 和退出码。改模块类型会牵连 Babel/Vue CLI 的 CommonJS 配置。
- **测试只喂完整字符串**：那样永远测不出跨分片。必须逐块喂 `\r`、`\n`、正文、空行边界，并保留首跑失败记录和修复后全绿记录。

## Verification

提交前逐项留证据：

1. **纯函数探针**：`node $probe <前端绝对路径>\src\utils\ai` 退出 0，输出包含 `PASS sse crlf split boundary` 等断言并以 `ALL PASS` 结束；曾经失败就先展示失败断言与修复点，再复跑。
2. **真实 lint**：本地 ESLint 对 `src/api/ai`、`src/utils/ai`、`src/views/ai` 的显式文件用 `--no-ignore -c .eslintrc.js`，退出 0，无 ignored/Oops/error。
3. **旧工具链构建**：`NODE_OPTIONS` 带 legacy provider 与足够旧生代内存，构建退出 0 且日志有 `Build complete`；`dist` 有本次新写入 JS。
4. **产物对照**：新 `dist` JS 同时命中路由标识与页面专有标识（参考页面为 `ai-page`），且 `git diff -- package.json package-lock.json yarn.lock pnpm-lock.yaml` 为空，证明零新增依赖。
5. **范围**：只新增 `src/utils/ai/*`、`src/api/ai/chat.js`、`src/views/ai/*` 与 `src/router/index.js` 的常驻路由项；未提交生成物，未改无关旧文件。
6. **运行时（单独声明）**：真起服务后才勾选 token 流、工具块、错误/断流、页面路由的可交互验收；只做前三项时明确说明运行时联调未执行。
