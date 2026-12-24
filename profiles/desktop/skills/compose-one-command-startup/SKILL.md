---
name: compose-one-command-startup
description: docker compose 一条命令起全套时加载：三条验收（起得来/二次幂等/缺配置拒启）的判定口径、日志禁用词清单、already exists NOTICE 的隐含依赖与先查后建解法、${VAR:?} 与 lifespan 两层 fail-fast、.env.example 三条硬约束、up -d 同步 build 撞 timeout 的坑。
whenToUse: 要把「一条命令起全套」（api + PG + Redis）做成可验收的交付时；或写/审 docker-compose.yml、判二次启动幂等、判缺配置是否拒绝启动时。
tags: docker, compose, pgvector, fastapi, qa
---

# compose 一条命令起栈：三层验证 + 幂等判定

适用于让 `docker compose up -d` 一条命令起全套（api + PG + Redis），并要在 CI / QA 里判「起来了吗」「二次起来会不会炸」「缺配置会不会静默启动」。

## 三条验收的判定口径（先定标尺，再写实现）

| 验收类型 | 判定依据 | 常见误判 |
|---|---|---|
| 起得来 | `GET /api/health` 返回 200 **且** body 里每个依赖字段都是 `ok` | 只看 200 → redis 没起也过（health 常把依赖失败降级成 `down` 而不抛） |
| 二次幂等 | `down`（**不带 -v**）→ `up -d` → 扫日志禁用词 | 用 `down -v` → 每次都全新库，幂等根本没被验到 |
| 缺配置拒绝启动 | `up -d` 退出码 ≠ 0 **且** stderr/日志里出现**具体变量名** | 只看退出码 → 分不清「配置缺失」和「镜像拉不到」 |

## 幂等的日志禁用词清单

二次启动后 `docker compose logs --tail 200` 里不该出现：

- `duplicate key value`（种子重灌撞唯一键）
- `already exists`（**最容易漏的一条**，见下）
- `migration failed`
- `ERROR: relation`

### `already exists` 这个坑

`CREATE EXTENSION IF NOT EXISTS vector` 在扩展已存在时，PostgreSQL 回的是：

```
NOTICE:  extension "vector" already exists, skipping
```

字面量正好命中 `already exists`。**它现在不炸，只因为 asyncpg 在无 log listener 时丢弃 NoticeResponse**：

```python
# asyncpg/connection.py
if not self._log_listeners:
    return
```

这是隐含依赖。谁给 engine 加 log listener、或开 `echo=True` 透传，日志扫描立刻假失败。

**解法：先查后建。**

```python
async def ensure_vector_extension(engine: AsyncEngine | None = None) -> bool:
    target = engine or get_engine()
    if target.dialect.name != "postgresql":
        return False
    async with target.begin() as conn:
        exists = await conn.scalar(
            text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
        )
        if exists:
            return True
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    return True
```

第二次启动只发 `SELECT`，连 NOTICE 都不产生。返回值语义不变（postgres 恒 True / 非 postgres 恒 False）。

`create_all` 那边不用管：`checkfirst` 默认就是 `CheckFirst.ALL`（`sqlalchemy/sql/schema.py`，docstring 明写「Conditional by default, will not attempt to recreate tables already present」），已存在的表不发 DDL。

## fail-fast 要两层，不是一层

| 层 | 在哪 | 覆盖什么 | 特性 |
|---|---|---|---|
| ① compose 插值 `${VAR:?文案}` | 命令解析阶段 | 只覆盖走 compose 的路径 | 毫秒级，早于拉镜像；stderr 直呼变量名 |
| ② 容器内 lifespan 校验 | 应用启动时 | 覆盖 `docker run` / k8s / 裸 uvicorn | 要等容器起来；需 ENV 写对才触发 |

```yaml
DASHSCOPE_API_KEY: ${DASHSCOPE_API_KEY:?DASHSCOPE_API_KEY 未配置：请在 .env 中填写百炼 Key}
```

只留 ①：非 compose 路径静默启动。只留 ②：首次要等镜像拉完才报错，且 `ENV` 写错就永不触发（很多项目只在 `production` 才校验，`.env` 写 `local` 等于关掉这层）。

### 已知副作用（写进交接，别让运维踩）

变量为空时 **`docker compose down` / `logs` / `ps` 也同样 EXIT=1** —— 插值在命令解析阶段执行。收尸用：

```bash
DASHSCOPE_API_KEY=x docker compose down -v
```

## `.env.example` 的三条硬约束

如果 QA 用例是「原样 `cp .env.example .env` 然后要求服务起来」，示例文件必须满足：

1. **占位符非空**。写 `DASHSCOPE_API_KEY=` 会让 `${VAR:?}` 在第一条用例就拦下 → 用例 fail。写 `sk-REPLACE_ME_WITH_YOUR_KEY` 才对。
2. **`DATABASE_URL` 里的密码与 `POSTGRES_PASSWORD` 一致**。不一致时服务照起，但 `health.db=down`。
3. **`ENV=production`**（或项目认的任意生产值）。写 `local` 会让容器内那层 fail-fast 永不触发。

## 三种「起不来」的区分

| 报错 | 层 | 处置 |
|---|---|---|
| `error while interpolating services.x.environment.Y: required variable Y is missing a value` | 插值 | 补 `.env` |
| `failed to connect to the docker API at npipe://...` | daemon | 启动 Docker Desktop |
| `TimeoutExpired`（不是断言失败） | 镜像未构建 | **先 `docker compose build`**，见下 |

## 差点踩的坑：`up -d` 会同步 build

`up -d` 发现镜像不存在会**同步 build**。若 Dockerfile 要装 60+ 依赖（几分钟），会撞用例自己的 `timeout=300`，抛的是 `TimeoutExpired` 而不是断言失败 —— 排查成本高一个数量级。

**交接口径写死**：跑 QA 用例前必须先 `docker compose build`。Dockerfile 按「依赖层在前、源码层在后」分层，改源码二次 build 只要几秒。

## 一条免 daemon 的 CI 用例（强烈建议加）

```bash
docker compose config --quiet          # .env 齐全 → EXIT=0
DASHSCOPE_API_KEY= docker compose config --quiet   # → EXIT=1 且 stderr 含变量名
```

不需要 daemon，能在任何 CI 跑，把 fail-fast 的插值层变成常态回归。**注意不能挂依赖 `docker info` 的 fixture**（很多 compose 用例的 `compose_ready` fixture 强制 `docker info`），要独立写。

## 环境版本参考（实测通过）

- Docker 29.7.2 / docker compose v5.5.1
- 三容器全 healthy + `/api/health` 三 ok：**2.3s**（90s 预算）
- `down` → `up -d` 二次起来到三 ok：约 10s
