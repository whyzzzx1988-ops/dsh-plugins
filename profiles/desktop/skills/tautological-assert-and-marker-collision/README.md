# tautological-assert-and-marker-collision

看板卡要求「改强断言」或「放开短路后 answer 变成 prompt 回声」时加载：恒真断言（or 右侧永远为真）的三种形态与识别口径、split(marker,1) 被 SYSTEM_PROMPT 正文截胡改 rsplit 的修法与防回归用例、_Session 替身 _Result 接口不全导致假失败、逐步自验顺序。

## 说明

看板卡要求「改强断言」或「放开短路后 answer 变成 prompt 回声」时加载。适用于 FastAPI + LangGraph + EchoLLM 这类离线兜底实现的项目。

症状：CI 全绿但验收不成立。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "tautological-assert-and-marker-collision" })
```

也可以直接说出触发词，由技能路由自动命中。
