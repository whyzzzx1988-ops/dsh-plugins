# dsh-remote-events-non101

DSH Remote 网关 degraded / eventsOk false / 事件流 non-101 的定位与修复：先分清面板误报、cookie 失效、路径废弃三种假象，再用 /diagnostics 的 apiFlavor 定死因（探测超时太窄导致永远 unknown），含两处 gateway.cjs 补丁与验收命令

## 说明

DSH Remote（dsh-remote-plugin）网关 `/health` 返回 `status: degraded`、`readiness.eventsOk: false`，`events.mux/host` 的 `connected: false` 且 `lastError` 形如 `Received network error or non-101 status code.`，但设备其实能连上、能看会话。

网关上「连不上」有四种完全不同的成因，必须先分清，否则会修错地方。

设置页/控制台里那句 `连不上 DSH：<message>` 来自 **dsh-console-hm** 面板，不是网关。查：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "dsh-remote-events-non101" })
```

也可以直接说出触发词，由技能路由自动命中。
