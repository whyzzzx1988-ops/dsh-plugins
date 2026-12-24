# UI 接入参考：常驻路由、页面流式编排与安全气泡

## 1. 路由挂载位置

在 `src/router/index.js` 的 `constantRoutes` 末尾追加（不是会被后端菜单过滤的 `dynamicRoutes`）：

```javascript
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

`Layout` 通常已在文件顶部导入。页面根节点使用稳定的 `.ai-page` 类，组件名用 `AiAssistantPage`，子路由名用 `AiAssistant`；这些字符串用于产物核对。路由在权限上线前应先用现有菜单/权限配置确认谁能访问，不能靠动态路由兜底。

## 2. 页面骨架与流式编排

`src/views/ai/index.vue` 的模板骨架：

```html
<template>
  <div class="ai-page">
    <header class="ai-toolbar">
      <span class="ai-title">AI 助手</span>
      <el-button size="mini" :disabled="sending" @click="newConversation">新对话</el-button>
    </header>
    <div ref="scroller" class="ai-messages">
      <div v-if="messages.length === 0" class="ai-empty">可以开始提问。</div>
      <MessageBubble v-for="item in messages" :key="item.id" :message="item" />
    </div>
    <footer class="ai-composer">
      <el-input
        v-model="draft"
        type="textarea"
        :rows="3"
        resize="none"
        placeholder="输入问题，Ctrl+Enter 发送"
        @keydown.native="onComposerKeydown"
      />
      <el-button type="primary" :loading="sending" :disabled="!draft.trim()" @click="sendMessage">发送</el-button>
    </footer>
  </div>
</template>
```

页面的核心逻辑（`streamPath` 与 `makeRequestPayload` 是项目接入参数：前者设为后端 controller 的真实流式映射，后者按项目请求 DTO 把文本与会话号映射为对象；本技能不固定业务字段名）：

```javascript
import MessageBubble from './components/MessageBubble.vue'
import { streamAiChat } from '@/api/ai/chat'
import { applyChunk, createAssistantState } from '@/utils/ai/blocks'

export default {
  name: 'AiAssistantPage',
  components: { MessageBubble },
  data() {
    return {
      messages: [],
      draft: '',
      sending: false,
      conversationId: '',
      nextId: 1,
      streamPath: ''
    }
  },
  created() {
    // 把 streamPath 设为后端流式接口的实际路径，例如从项目自己的 API 常量读取。
    // 若改为路由 props 或配置文件注入，保持路径只来自后端 controller 的真实映射。
    this.streamPath = this.resolveStreamPath()
  },
  methods: {
    resolveStreamPath() {
      return this.$route && this.$route.meta && this.$route.meta.streamPath ? this.$route.meta.streamPath : this.streamPath
    },
    makeRequestPayload(text) {
      // 由项目的请求 DTO 适配器实现：返回后端要求的字段，例如把 text 与会话号映射到对应键名。
      // 不要把业务字段写进通用 SSE 解析器。
      return this.buildChatPayload(text, this.conversationId)
    },
    buildChatPayload(text, conversationId) {
      // 该方法由项目的 API 适配层实现；此处调用同一个方法，便于在页面外统一维护 DTO。
      return this.$options.buildChatPayload(text, conversationId)
    },
    onComposerKeydown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault()
        this.sendMessage()
      }
    },
    async sendMessage() {
      const text = this.draft.trim()
      if (!text || this.sending) {
        return
      }
      if (!this.streamPath) {
        this.appendLocalError('未配置流式接口路径，请检查后端 controller 映射')
        return
      }
      this.sending = true
      this.draft = ''
      this.messages.push({ id: 'user-' + this.nextId, role: 'user', content: text })
      this.nextId += 1
      const assistantIndex = this.messages.length
      this.messages.push(Object.assign({ id: 'assistant-' + this.nextId, role: 'assistant' }, createAssistantState()))
      this.nextId += 1
      this.scrollToBottom()
      try {
        const payload = this.makeRequestPayload(text)
        await streamAiChat({
          path: this.streamPath,
          payload: payload,
          onChunk: (chunk) => {
            const current = this.messages[assistantIndex]
            const next = applyChunk(current, chunk)
            this.$set(this.messages, assistantIndex, next)
            if (next.conversationId !== '' && next.conversationId !== null && next.conversationId !== undefined) {
              this.conversationId = next.conversationId
            }
            this.scrollToBottom()
          }
        })
      } catch (error) {
        const current = this.messages[assistantIndex]
        if (current && !current.error) {
          const next = applyChunk(current, {
            type: 'ERROR',
            code: error.code || error.status || 'REQUEST_FAILED',
            message: error.message || '请求失败'
          })
          this.$set(this.messages, assistantIndex, next)
        }
      } finally {
        this.sending = false
        this.scrollToBottom()
      }
    },
    appendLocalError(message) {
      this.$message ? this.$message.error(message) : console.error(message)
    },
    newConversation() {
      if (this.sending) {
        return
      }
      this.messages = []
      this.conversationId = ''
      this.draft = ''
      this.nextId = 1
    },
    scrollToBottom() {
      this.$nextTick(function () {
        const box = this.$refs.scroller
        if (box) {
          box.scrollTop = box.scrollHeight
        }
      })
    }
  },
  buildChatPayload(text, conversationId) {
    // 在页面外通过 API 适配模块维护；这里保持最小占位调用返回可序列化对象。
    return { text: text, conversationId: conversationId === '' ? undefined : conversationId }
  }
}
```

上面最后两个 `buildChatPayload` 是集成点示例：真实项目应按后端请求 DTO 改键名（通常由 `src/api/ai/chat.js` 的调用方或项目适配器提供），不要照抄示例键名当后端契约。若项目使用路由注入，`resolveStreamPath` 同样应返回实际映射。

## 3. 安全 MessageBubble

`src/views/ai/components/MessageBubble.vue`：

```vue
<template>
  <div class="ai-row" :class="rowClass">
    <template v-if="isUser">
      <div class="ai-user-bubble">{{ message.content }}</div>
    </template>
    <template v-else>
      <div class="ai-avatar">AI</div>
      <div class="ai-body">
        <div v-if="message.thinking" class="ai-thinking">
          <div class="ai-thinking-head" @click="showThinking = !showThinking">
            <span class="ai-thinking-arrow">{{ showThinking ? '−' : '+' }}</span>
            <span>思考过程</span>
          </div>
          <pre v-if="showThinking" class="ai-thinking-body">{{ message.thinking }}</pre>
        </div>

        <div v-if="message.tools && message.tools.length" class="ai-tools">
          <div v-for="tool in message.tools" :key="tool.id" class="ai-tool">
            <div class="ai-tool-head">
              <span class="ai-tool-name">{{ tool.name || '工具调用' }}</span>
              <span class="ai-tool-status">{{ toolStatus(tool.status) }}</span>
            </div>
            <pre v-if="hasValue(tool.input)" class="ai-tool-pre">{{ pretty(tool.input) }}</pre>
            <pre v-if="hasValue(tool.result)" class="ai-tool-pre ai-tool-result">{{ pretty(tool.result) }}</pre>
          </div>
        </div>

        <div v-if="message.text" class="ai-markdown" v-html="renderedText"></div>
        <div v-if="message.refusal" class="ai-alert ai-alert-warn">模型未回答该请求。</div>
        <div v-if="message.error" class="ai-alert ai-alert-error">{{ message.error.code }}：{{ message.error.message }}</div>
        <div v-if="message.status === 'streaming'" class="ai-streaming">正在生成</div>

        <div v-if="message.citations && message.citations.length" class="ai-citations">
          <div class="ai-citations-title">引用</div>
          <div v-for="(citation, index) in message.citations" :key="citationKey(citation, index)" class="ai-citation">
            <a v-if="citationHref(citation)" :href="citationHref(citation)" target="_blank" rel="noopener noreferrer">{{ citationLabel(citation, index) }}</a>
            <span v-else>{{ citationLabel(citation, index) }}</span>
          </div>
        </div>

        <div v-if="message.usage" class="ai-usage">用量：{{ usageText }}</div>
      </div>
    </template>
  </div>
</template>

<script>
import { renderMarkdown, safeUrl } from '@/utils/ai/markdown'

export default {
  name: 'AiMessageBubble',
  props: {
    message: { type: Object, required: true }
  },
  data() {
    return { showThinking: false }
  },
  computed: {
    isUser() {
      return this.message.role === 'user'
    },
    rowClass() {
      return this.isUser ? 'is-user' : 'is-assistant'
    },
    renderedText() {
      return renderMarkdown(this.message.text || '')
    },
    usageText() {
      return JSON.stringify(this.message.usage)
    }
  },
  methods: {
    hasValue(value) {
      return value !== null && value !== undefined && value !== ''
    },
    pretty(value) {
      return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
    },
    toolStatus(status) {
      if (status === 'running') {
        return '执行中'
      }
      if (status === 'error') {
        return '失败'
      }
      return '已完成'
    },
    citationRaw(citation) {
      if (citation && typeof citation === 'object') {
        return citation.url
      }
      return typeof citation === 'string' ? citation : ''
    },
    citationHref(citation) {
      return safeUrl(this.citationRaw(citation))
    },
    citationLabel(citation, index) {
      if (typeof citation === 'string') {
        return citation
      }
      if (!citation || typeof citation !== 'object') {
        return '引用 ' + (index + 1)
      }
      return citation.title || citation.url || citation.id || ('引用 ' + (index + 1))
    },
    citationKey(citation, index) {
      if (citation && typeof citation === 'object') {
        return citation.id || citation.url || ('citation-' + index)
      }
      return String(citation || index)
    }
  }
}
</script>
```

关键约束：

- 只有 `renderMarkdown` 的输出进入 `v-html`；`thinking`、工具输入输出、错误、用量、用户输入都使用插值或 `<pre>` 插值，交给 Vue 转义。
- 引用的 `href` 也走 `safeUrl`；没有安全协议就显示无链接文字。不要将 `citation.url` 直接绑定到 `href`。
- 生成中的 `message.text` 每次被新状态整体替换：`renderedText` 会随新的 `message.text` 重新计算，未闭合围栏会被渲染成代码块，不会把后续内容当原始 HTML 注入。
- `thinking` 默认收起，点击展开；工具卡片按 `tool.id` 渲染，状态用文字徽标。发送期间 `sending` 禁止再次提交；新对话重置本地消息、草稿和会话号。
- 样式建议：`.ai-page` 用纵向 flex 占满内容区，`.ai-messages` 滚动，`.ai-markdown` 对 `pre/code/h1-h6/ul/ol/a` 设基础排版；全局 `a` 仅由 `safeUrl` 生成。可用 Element UI 的 `el-button`、`el-input`，无需新增组件包。
