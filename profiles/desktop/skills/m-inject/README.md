# m-inject

注入与内存：DLL 注入七种方式、内存读写、MinHook/Frida、反调试、驱动与内核。

## 说明

被读到时：主人要做 DLL 注入、内存读写、进程 hook、驱动、反调试、反虚拟机。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-inject" })
```

也可以直接说出触发词，由技能路由自动命中。
