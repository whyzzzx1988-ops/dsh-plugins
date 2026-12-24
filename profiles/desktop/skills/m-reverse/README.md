# m-reverse

二进制逆向：PE/ELF/Mach-O/.NET 分析、脱壳识别、函数定位、结构体还原。

## 说明

radare2 一把梭：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-reverse" })
```

也可以直接说出触发词，由技能路由自动命中。
