# qianwen-find-skills

Discover, compare, and optionally install published Agent Skills from QianWen. TRIGGER when: user asks to find or recommend a skill, asks whether a skill exists for a task, wants to browse skills by category, wants to compare candidates, asks to install a discovered skill, or explicitly invokes this skill by name (e.g. use qianwen-find-skills). DO NOT TRIGGER when: user already selected an installed skill and only wants to run it, or the request is unrelated to skill discovery or installation.

## 说明

Chinese installation approval: 即将下载并安装 {slug}（{version}）到 {target}。目标当前{不存在/已存在}；该操作会写入本地文件{并可能更新或覆盖现有内容}。是否确认执行？

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 11 个 markdown 文档

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwen-find-skills" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
