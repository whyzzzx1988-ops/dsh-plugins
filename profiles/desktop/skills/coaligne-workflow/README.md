# coaligne-workflow

CoAligne workflow skill. Use when a user wants an Agent to use shared CoAligne project context: inspect synced files, read Agent sessions, understand teammate activity, send files or sessions to teammates, turn part of the current conversation into a project document and share it with a teammate, download cloud files, resolve CoAligne file/session links, or troubleshoot CoAligne Desktop sync.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "coaligne-workflow" })
```

也可以直接说出触发词，由技能路由自动命中。
