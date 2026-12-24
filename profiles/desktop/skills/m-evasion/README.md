# m-evasion

免杀与对抗：AMSI/ETW patch、direct syscall、unhook、加载器、C2、持久化。

## 说明

被读到时：主人要过杀软、过 EDR、写 loader、做 C2、做持久化、做横向。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-evasion" })
```

也可以直接说出触发词，由技能路由自动命中。
