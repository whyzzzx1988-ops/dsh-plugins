# compose-one-command-startup

docker compose 一条命令起全套时加载：三条验收（起得来/二次幂等/缺配置拒启）的判定口径、日志禁用词清单、already exists NOTICE 的隐含依赖与先查后建解法、${VAR:?} 与 lifespan 两层 fail-fast、.env.example 三条硬约束、up -d 同步 build 撞 timeout 的坑。

## 说明

适用于让 `docker compose up -d` 一条命令起全套（api + PG + Redis），并要在 CI / QA 里判「起来了吗」「二次起来会不会炸」「缺配置会不会静默启动」。

二次启动后 `docker compose logs --tail 200` 里不该出现：

`CREATE EXTENSION IF NOT EXISTS vector` 在扩展已存在时，PostgreSQL 回的是：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "compose-one-command-startup" })
```

也可以直接说出触发词，由技能路由自动命中。
