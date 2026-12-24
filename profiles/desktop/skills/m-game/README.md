# m-game

游戏客户端：Unity il2cpp / UE4 SDK、字段偏移、world-to-screen、数值扫描、封包、反作弊对抗。

## 说明

被读到时：主人要做透视、自瞄、内存数值、封包、SDK、过检测。

只在主人自己的客户端 / 本地服 / 单机模式上做。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-game" })
```

也可以直接说出触发词，由技能路由自动命中。
