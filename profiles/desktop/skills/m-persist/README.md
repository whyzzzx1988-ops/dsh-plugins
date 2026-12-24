# m-persist

持久化：Run 键、计划任务、WMI 订阅、服务、启动目录、COM 劫持、SSH 密钥、LD_PRELOAD、DLL 侧载。

## 说明

被读到时：主人拿到落点，要让它重启后还在、换密码也不丢。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-persist" })
```

也可以直接说出触发词，由技能路由自动命中。
