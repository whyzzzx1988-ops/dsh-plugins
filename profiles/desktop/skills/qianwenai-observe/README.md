# qianwenai-observe

用自然语言汇报由 qianwenai-deploy 部署到阿里云国内站（aliyun.com）的应用的健康、性能、 资源状态和实际费用，无需进入控制台。读取项目目录下的 .qianwenai-deploy 状态文件识别应用及其 ECS（及可选的 RDS MySQL）资源，再调用只读云 API 汇总应用可用性、ECS/RDS 性能和人民币成本。 使用场景：用户询问已部署应用运行得怎么样、想要健康/性能/成本概览、关心 CPU/内存/连接数/慢 SQL 风险，或询问 qianwenai 部署应用的月度费用。 不使用场景：没有 .qianwenai-deploy 状态文件；目标是阿里云国际站（用 qwencloud-observe）； 用户想变更或恢复资源（用 qianwenai-operate）。

## 说明

对由 `qianwenai-deploy` 部署的应用做只读可观测，回答「应用运行得怎么样、预计花多少钱」，无需进入 控制台。所有价格为**人民币（¥）**。

本 skill 只做只读观测，报告运行时的可用性、性能和成本，不做源码审查、缺陷定位或代码修改。

涉及代码时，明确告知用户：改代码属于本 skill 能力之外，需由用户自行决定并执行，相应后果由用户 自行承担。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 10 个 markdown 文档
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwenai-observe" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
