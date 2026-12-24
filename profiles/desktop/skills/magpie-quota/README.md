# magpie-quota

Check how much is left of the user's AI subscriptions, coding plans and API key balances through magpie (usemagpie.ai) — each usage window's percent used and when it resets, each key's balance, and which account answered last. Use when the user asks how much quota, usage, credit or allowance is left, before starting a long or expensive task, when a request fails with a rate limit or quota error, or to wait until a subscription has allowance again.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "magpie-quota" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
