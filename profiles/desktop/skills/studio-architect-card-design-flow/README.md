# studio-architect-card-design-flow

作为架构师被派单处理看板 design 列卡片时加载：方案落地全流程 + 平台五个必踩坑（mention 被派单会话挡住、artifact update 缺 id、lark-cli 缺 sync 噪音、grep 验证文档声称、探针实测代替推理）。

## 说明

适用：作为 architect 被派单处理一张 `design` 列的卡，需要在同一轮里出方案、登记设计稿、登记交付物、写评论、推进卡片。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "studio-architect-card-design-flow" })
```

也可以直接说出触发词，由技能路由自动命中。
