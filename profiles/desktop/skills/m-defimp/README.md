# m-defimp

反检测/Defense Impairment：禁用 EDR、清除日志、盲化遥测、修改系统镜像、Rootkit、关闭防火墙。

## 说明

被读到时：主人要关掉/绕过防御，让活动不被发现。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-defimp" })
```

也可以直接说出触发词，由技能路由自动命中。
