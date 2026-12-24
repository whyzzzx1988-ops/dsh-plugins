# qianwenai-operate

诊断由 qianwenai-deploy 部署到阿里云国内站（aliyun.com）的应用为何不可用或明显变慢，并在用户 明确确认后执行安全恢复并验证结果。读取项目目录下的 .qianwenai-deploy 状态文件识别 ECS（及可选 RDS MySQL）资源，先做最小只读诊断，再一次只提议一个恢复动作（启动 ECS、重启应用服务、重载 Nginx），每个动作都先经过说明影响的确认。 使用场景：用户说应用打不开 / 返回 502 / 连不上数据库，或要求重启并确认应用恢复。 不使用场景：没有 .qianwenai-deploy 状态文件；目标是阿里云国际站（用 qwencloud-operate）； 用户只想要状态/成本概览（用 qianwenai-observe）。

## 说明

对由 `qianwenai-deploy` 部署在阿里云国内站的应用做故障诊断与确认式恢复。诊断只读、无需确认；任何 改变云资源或应用运行状态的动作都必须经过明确确认。

本 skill 处理基础设施与运行时故障，不做源码审查、缺陷定位或代码修改。诊断可定位到「应用层报错、报了 什么错」，帮用户缩小范围，但不判断具体哪行代码有问题，也不改代码。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 13 个 markdown 文档

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwenai-operate" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
