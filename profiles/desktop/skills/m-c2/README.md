# m-c2

C2 命令控制：Sliver 部署、生成 beacon、DNS 隧道、Domain Fronting、代理链、多协议回调。

## 说明

被读到时：主人要搭 C2、生成 implant、建隐蔽通道、做代理链。

Sliver 是 BishopFox 维护，100+ 贡献者，v1.7.9（2026-10），活项目。Havoc / Mythic 是备选，也持续维护。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-c2" })
```

也可以直接说出触发词，由技能路由自动命中。
