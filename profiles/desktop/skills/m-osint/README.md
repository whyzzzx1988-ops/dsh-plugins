# m-osint

OSINT 信息收集：子域枚举、邮件收割、Shodan/Censys、GitHub dorking、证书透明性、历史 DNS、社交图谱。

## 说明

被读到时：主人在做侦察，要子域、邮箱、资产、暴露面、员工信息、技术栈。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-osint" })
```

也可以直接说出触发词，由技能路由自动命中。
