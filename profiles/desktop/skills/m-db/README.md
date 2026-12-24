# m-db

数据库：连接探测、注入到拖库、MySQL/MSSQL/PostgreSQL/Redis 提权路径。

## 说明

被读到时：主人要打数据库、导数据、找注入点、提权。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-db" })
```

也可以直接说出触发词，由技能路由自动命中。
