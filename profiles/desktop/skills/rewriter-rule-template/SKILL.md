---
name: rewriter-rule-template
description: "把可复用的提示词改写规则模板实例化为具体场景的规则段。当用户要为 dsh-prompt-rewriter 插件生成或适配某个场景（Vue/React 前端、Java/Node 后端等代码审查）的增强规则，说「用模板生成规则」「按场景生成规则段」「套用规则模板」「弹窗让我填占位符」「把规则沉淀成 skill」时使用。触发后必须先弹出必填占位符表单，收齐后直接输出该场景的规则正文。"
---

# 改写规则模板 · 场景实例化

把 `references/rule-template.md` 的 12 条模板，按用户选择的场景实例化成一份可直接粘进 dsh-prompt-rewriter 的规则正文。

## 资产

- `references/rule-template.md`：12 条规则正文，含 12 个占位符（唯一正文来源，不许改写条款）。
- `references/presets.md`：Vue 代码审查 / Java 后端代码审查 / 通用代码审查三套预设值。
- `scripts/render.py`：可选渲染脚本，校验 12 个占位符全部非空后替换，输出规则正文。

## 流程（按顺序，不许跳步）

### 1. 弹出必填表单（生成之前必须做）

- 在生成任何规则正文之前，必须先调用 `ask_user_question`（宿主提供的阻塞提问工具），把 12 个占位符**一次性全部弹出**让用户填写。
- 禁止不问就按预设/示例直接生成；禁止从对话上下文里猜占位符的值；禁止把示例值当成用户答案。
- 所有占位符都是**必填项**：用户跳过、留空、答非所问的都不算填完。
- 若 `ask_user_question` 不可用（工具缺失或宿主拒绝），改用 `ui_render` 的 Form 组件：12 个 text 字段全部 `required: true`，`submitLabel` 写「生成规则段」，并在表单上方说明提交后即生成；等用户提交后再执行第 3 步。

`ask_user_question` 调用形态（12 个问题一次给全，id 用占位符原名）：

```
ask_user_question({
  questions: [
    { id: "TARGET_SCENE", header: "目标场景", question: "规则用于什么场景？（必填）", options: [...] },
    { id: "TECH_STACK", header: "技术栈", question: "技术栈名称？（必填）", options: [...] },
    { id: "TECH_STACK_ITEMS", header: "技术栈清单", question: "草稿里允许沿用哪些技术栈与版本信息？（必填）", options: [...] },
    { id: "TECH_STACK_PENDING_LABEL", header: "待确认标注", question: "草稿没写版本时用什么标注？（必填）", options: [...] },
    { id: "REVIEW_TYPES", header: "审查类型", question: "要覆盖哪些审查类型？（必填）", options: [...] },
    { id: "REVIEW_TARGET_FIELDS", header: "审查对象字段", question: "审查对象必须补齐哪些定位字段？（必填）", options: [...] },
    { id: "RELATED_CONTEXT_FIELDS", header: "相关上下文", question: "还要补齐哪些相关上下文材料？（必填）", options: [...] },
    { id: "HARD_CONSTRAINTS", header: "硬约束", question: "硬约束包括哪些？（必填）", options: [...] },
    { id: "REVIEW_DIMENSIONS", header: "审查维度", question: "该技术栈的审查维度至少覆盖哪些？（必填）", options: [...] },
    { id: "LOCATION_FORMAT", header: "问题定位格式", question: "问题定位写到什么粒度？（必填）", options: [...] },
    { id: "PRESERVE_IDENTIFIERS", header: "须保留标识", question: "哪些标识符必须逐字保留？（必填）", options: [...] },
    { id: "FORBIDDEN_FABRICATION_ITEMS", header: "禁止编造项", question: "哪些事实绝对不得虚构？（必填）", options: [...] }
  ]
})
```

- 每题的 `options`：读 `references/presets.md`，给该占位符在 Vue / Java / 通用三套预设里的值——`label` 用「Vue 预设」「Java 预设」「通用预设」，`description` 放实际值；用户也可以自定义输入，自定义输入原样采用。
- 用户的答案若是预设标签（如「Vue 预设」），取 `presets.md` 对应值；若是其他文本，按用户原文使用。

### 2. 校验（缺一不可）

- 收齐答案后逐项检查 12 个占位符：为空、被跳过、仍含 `{{` / `}}` 的，只对缺失项再次调用 `ask_user_question`，直到 12 项全部非空。
- 不得用示例、默认值或预设替代用户没有确认的项。
- 只有用户明确选择某预设时，才取该预设整组值。

### 3. 生成（填完直接输出，不再确认）

- 读 `references/rule-template.md`，把 12 个占位符替换为第 2 步得到的值；保留模板原有措辞、编号、标点与顺序，不改写条款、不增删条款。
- 替换后若仍含 `{{` 或 `}}`，说明还有占位符未填，回到第 2 步补齐，不许带占位符输出。
- 输出格式：**只输出规则正文**——`1.` 到 `12.` 十二条、每条一行，不加标题、前言、解释、冲突分析、填写记录、代码围栏；不复述插件输出契约。默认直接发在对话里；用户要求保存文件时，写入其指定路径并只回报路径。
- 可选：用 `python scripts/render.py --values <answers.json> --template references/rule-template.md` 生成并校验，再原样输出脚本结果。
