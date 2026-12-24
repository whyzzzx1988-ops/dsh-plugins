# qianwen-ops-auth

Configure authentication (API keys, endpoints). TRIGGER when: setting up QIANWEN_API_KEY, troubleshooting 401/auth errors, when another skill reports missing credentials, or user explicitly invokes this skill by name (e.g. use qianwen-ops-auth). DO NOT TRIGGER when: non-auth Qwen tasks, general API usage questions.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 3 个 markdown 文档

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwen-ops-auth" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
