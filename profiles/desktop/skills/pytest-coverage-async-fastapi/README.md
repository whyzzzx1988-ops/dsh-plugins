# pytest-coverage-async-fastapi

FastAPI/SQLAlchemy async 项目补 pytest 覆盖率时加载：六个实测踩过的坑（全局 asyncio patch 炸 shield、函数内 import 的 patch 点、lifespan 副作用、aiosqlite 线程警告、.pytest_cache ACL 死锁、xfail 钉缺陷）与可复用的假件范式

## 说明

来自 P8（t-65e25910）实测：126 passed / 89.62% → 177 passed / 93.88%，六个缺口全部一次打穿。 下面每条坑都是**实际跑炸过**才写的，不是推测。

逐行读 missing 列表，按**可达性**分三类：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "pytest-coverage-async-fastapi" })
```

也可以直接说出触发词，由技能路由自动命中。
