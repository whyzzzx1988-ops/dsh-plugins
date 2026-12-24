# m-protocol

协议逆向：抓包、结构还原、重放改包、protobuf、伪造客户端。

## 说明

被读到时：主人要搞懂一个自研协议、抓包、重放、改包、伪造客户端。

不认代理的进程：Proxifier，或 WinDivert 透明转发。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-protocol" })
```

也可以直接说出触发词，由技能路由自动命中。
