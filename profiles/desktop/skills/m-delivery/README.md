# m-delivery

投递/Delivery：钓鱼邮件、HTML 走私、QR 码、USB drop、watering hole、OneNote 附件、Vishing 落地。

## 说明

被读到时：主人要把载荷送到目标手里，选载体、做落地、统计打开率。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-delivery" })
```

也可以直接说出触发词，由技能路由自动命中。
