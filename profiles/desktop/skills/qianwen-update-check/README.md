# qianwen-update-check

Check for qianwen-ai updates and notify the user when a new version is available. TRIGGER when: user asks to check for updates, check version, asks 'is there a new version', 'latest version', 'update skills', 'check update', or any other qwen skill delegates to this skill, or user explicitly invokes this skill by name (e.g. use qianwen-update-check). DO NOT TRIGGER when: non-update-related tasks, general version questions about other software.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `version.json`
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwen-update-check" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
