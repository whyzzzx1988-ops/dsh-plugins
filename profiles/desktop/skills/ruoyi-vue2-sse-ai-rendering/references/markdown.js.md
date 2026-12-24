# 参考实现：`src/utils/ai/markdown.js`

零新依赖。原始模型文本从不直接进入 HTML：每个文本片段在拼接前经 `escapeHtml`，标签只由白名单扫描器生成。默认纯文本代码块，不依赖 highlight.js；需要已有高亮时也只能装饰已转义代码。

```javascript
/* global URL */
/**
 * 轻量安全 Markdown 渲染器。
 * 不解析任何模型原始 HTML；只生成受控标签；链接只放行 http/https/mailto。
 */
export function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 31 || code === 127) {
      return true
    }
  }
  return false
}

/**
 * 仅允许绝对 http://、https://、mailto: 链接。
 * 不合格返回 null，调用方只显示文字，不输出 href。
 */
export function safeUrl(raw) {
  const url = String(raw === null || raw === undefined ? '' : raw).trim()
  if (!/^(https?:\/\/|mailto:)/i.test(url)) {
    return null
  }
  if (hasControlChars(url)) {
    return null
  }
  try {
    const parsed = new URL(url)
    if (['http:', 'https:', 'mailto:'].indexOf(parsed.protocol) === -1) {
      return null
    }
    return url
  } catch (error) {
    return null
  }
}

function renderInline(source, allowLinks) {
  const src = String(source === null || source === undefined ? '' : source)
  let out = ''
  let buf = ''
  let i = 0

  function flush() {
    if (buf) {
      out += escapeHtml(buf)
      buf = ''
    }
  }

  while (i < src.length) {
    const ch = src.charAt(i)

    if (ch === '`') {
      const end = src.indexOf('`', i + 1)
      if (end !== -1) {
        flush()
        out += '<code class="ai-inline-code">' + escapeHtml(src.slice(i + 1, end)) + '</code>'
        i = end + 1
        continue
      }
    }

    if (ch === '[' && allowLinks) {
      const mid = src.indexOf('](', i + 1)
      if (mid !== -1) {
        let depth = 0
        let end = -1
        let k = mid + 1
        while (k < src.length) {
          const c = src.charAt(k)
          if (c === '(') {
            depth += 1
          } else if (c === ')') {
            depth -= 1
            if (depth === 0) {
              end = k
              break
            }
          }
          k += 1
        }
        if (end !== -1) {
          const label = src.slice(i + 1, mid)
          const url = safeUrl(src.slice(mid + 2, end))
          flush()
          if (label && url) {
            out += '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + renderInline(label, false) + '</a>'
          } else if (label) {
            out += renderInline(label, false)
          }
          i = end + 1
          continue
        }
      }
    }

    if (ch === '*' || ch === '~') {
      let marker = ''
      if (ch === '*' && src.charAt(i + 1) === '*') {
        marker = '**'
      } else if (ch === '*') {
        marker = '*'
      } else if (ch === '~' && src.charAt(i + 1) === '~') {
        marker = '~~'
      }
      if (marker) {
        const end = src.indexOf(marker, i + marker.length)
        if (end !== -1 && end > i + marker.length) {
          flush()
          const tag = marker === '**' ? 'strong' : (marker === '*' ? 'em' : 'del')
          out += '<' + tag + '>' + renderInline(src.slice(i + marker.length, end), false) + '</' + tag + '>'
          i = end + marker.length
          continue
        }
      }
    }

    buf += ch
    i += 1
  }
  flush()
  return out
}

export function renderMarkdown(source) {
  const input = String(source === null || source === undefined ? '' : source).replace(/\r\n?/g, '\n')
  const lines = input.split('\n')
  const out = []
  let paragraph = []
  let listType = ''
  let listItems = []
  let i = 0

  function flushParagraph() {
    if (paragraph.length === 0) {
      return
    }
    out.push('<p>' + paragraph.map(function (line) { return renderInline(line, true) }).join('<br>') + '</p>')
    paragraph = []
  }

  function flushList() {
    if (!listType) {
      return
    }
    out.push('<' + listType + '>' + listItems.map(function (item) {
      return '<li>' + renderInline(item, true) + '</li>'
    }).join('') + '</' + listType + '>')
    listType = ''
    listItems = []
  }

  while (i < lines.length) {
    const line = lines[i]
    const fence = /^```\s*([A-Za-z0-9_+#.-]{0,24})\s*$/.exec(line)

    if (fence) {
      flushParagraph()
      flushList()
      const lang = fence[1]
      const code = []
      i += 1
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        code.push(lines[i])
        i += 1
      }
      if (i < lines.length) {
        i += 1
      }
      const cls = lang ? ' class="language-' + lang + '"' : ''
      out.push('<pre class="ai-pre"><code' + cls + '>' + escapeHtml(code.join('\n')) + '</code></pre>')
      continue
    }

    if (/^\s*$/.test(line)) {
      flushParagraph()
      flushList()
      i += 1
      continue
    }

    const heading = /^(#{1,6})\s+(.*\S)\s*$/.exec(line)
    if (heading) {
      flushParagraph()
      flushList()
      const level = heading[1].length
      out.push('<h' + level + '>' + renderInline(heading[2], true) + '</h' + level + '>')
      i += 1
      continue
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flushParagraph()
      flushList()
      out.push('<hr>')
      i += 1
      continue
    }

    const ul = /^\s{0,3}[-*+]\s+(.+)$/.exec(line)
    if (ul) {
      flushParagraph()
      if (listType && listType !== 'ul') {
        flushList()
      }
      listType = 'ul'
      listItems.push(ul[1])
      i += 1
      continue
    }

    const ol = /^\s{0,3}\d+[.)]\s+(.+)$/.exec(line)
    if (ol) {
      flushParagraph()
      if (listType && listType !== 'ol') {
        flushList()
      }
      listType = 'ol'
      listItems.push(ol[1])
      i += 1
      continue
    }

    flushList()
    paragraph.push(line)
    i += 1
  }

  flushParagraph()
  flushList()
  return out.join('')
}
```

安全性质：`<img onerror>`、`<script>`、围栏代码里的 `</code><img>` 只会成为实体文本；危险协议的链接标签只留下纯文本标签，URL 被丢弃；围栏语言只允许正则列出的字符，不能逃出 `class` 属性。
