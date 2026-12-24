---
name: studio-architect-card-design-flow
description: 作为架构师被派单处理看板 design 列卡片时加载：方案落地全流程 + 平台五个必踩坑（mention 被派单会话挡住、artifact update 缺 id、lark-cli 缺 sync 噪音、grep 验证文档声称、探针实测代替推理）。
whenToUse: 收到看板 design 列的派单、要出技术方案并推进到 dev_ready 时；或 studio_task_mention / studio_task_artifact 报错查原因时。
tags: studio, architect, design, handoff
---

# 看板卡在派单会话里做架构方案：三个必踩的坑

适用：作为 architect 被派单处理一张 `design` 列的卡，需要在同一轮里出方案、登记设计稿、登记交付物、写评论、推进卡片。

## 坑 1：`studio_task_mention` 会被自己的派单会话挡住

**现象**：

```
Error: 这张卡已经有一轮在跑（studio-t-<cardId>-architect · architect）：等它结束再派，或先在卡上点「停止」
```

**原因**：本轮的派单会话用 `<cardId>` 占着这张卡的并发位（`dispatch.state="running"`，`sessionId="studio-t-<cardId>-architect"`）。`studio_task_mention` 需要新开一轮，抢不到位。

**不要怎么办**：不要重试第二次。第二次必然同样失败（验证过）。

**怎么办**：
1. 别指望在同一轮里 @ 到别人。把「需要谁做什么」写进 `studio_task_comment` 正文（带 `@专家名` 文本也算留痕），人能看到。
2. 在最终回答 / 评论里明确写「请在面板上以人的身份下 `approved`，或等本轮结束后重新派一次」。
3. 推进卡片用 `studio_task_update` —— 这个不需要并发位，能直接执行。

## 坑 2：`studio_task_artifact` 的 `action=update` 必须同时给 `id`（task id）

**现象**：

```
Error: no task undefined
```

**原因**：`update` / `remove` 走的是「按 task 找 artifact」的路径，只给 `artifactId` 不给 `id`（task id）时 task 解析成 `undefined`。而 `add` 只需要 `id`。

**正确写法**（更新时三件都给）：

```json
{
  "action": "update",
  "id": "t-33de0ac9",          // ← 漏了它就报 no task undefined
  "artifactId": "a1-15a6",
  "title": "...", "ref": "...", "content": "...",
  "kind": "design", "stage": "design", "status": "delivered", "by": "架构师"
}
```

## 坑 3：`sync` 默认 true，没有 lark-cli 时每次登记都带一条 error

**现象**：artifact 的 `doc.error` 里挂一条

```
服务器上没有可用的 lark-cli（'lark-cli' is not recognized as an internal or external command,）
```

**这不是失败**——artifact 已经进卡了，只是云端副本没生成。判断依据：看返回里有没有 `artifactId`，有就是成功了。

**处理**：
- 这台机器没 lark-cli 时，登记时传 `"sync": false` 省掉这条噪音。
- 但**必须把这件事写进 handoff 的 risks 或评论**，否则人以为云端有副本，去飞书找不到。
- `docs.weknora.apiKeySet=false` 时 weknora 同步同样为零动作，同理记账。

## 坑 4（软件工程侧，不是平台侧）：别把"文档里有"当成"代码里有"

这次最值钱的发现：主方案 `design.md` 写了 `sweep_stale()`、信号量 `INGEST_CONCURRENCY=2`、advisory lock + 409 `DOC_STATE_CONFLICT`，**代码里一个都没有**。

**验证手法**（比读文档可靠）：

```powershell
# 逐个符号在全仓 app/ 下 grep，零命中即坐实"文档声称、代码没有"
Select-String -Path "app\*.py","app\**\*.py" -Pattern "sweep_stale|Semaphore|advisory|DOC_STATE_CONFLICT|unlink"
```

**推论纪律**：文档写的并发保障、清理机制、状态码，全部要 grep 一遍才能当事实用。写进方案时分成「文档说 / 实际是 / 后果 / 本卡怎么处理」四列表，别混在一段话里。

## 坑 5：把"推理"当"实测"写进方案会被打回

方案初稿写「SQLite 下 `PRAGMA foreign_keys` 默认 OFF → FK 级联不生效」，依据是 grep + 常识。后来补了探针，结论**成立但精确度错了**——原方案说"三层保障"，实测只有两层。

**探针写法**（跑完即删，不进仓库）：

```python
# backend/_probe_fk.py
import asyncio, os, tempfile
d = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///" + os.path.join(d, "t.db").replace("\\", "/")
os.environ["DASHSCOPE_API_KEY"] = ""
os.environ["JWT_SECRET"] = "x"

from sqlalchemy import text
from app.db.models import Chunk, Document, User, new_id, utcnow
from app.db.session import get_session_factory, init_models

async def main():
    await init_models()
    f = get_session_factory()
    # 建 user → document → chunk，然后分别用裸 SQL 和 ORM 删 document，数孤儿
    ...

asyncio.run(main())
```

**关键**：`Chunk.token_count` 是 NOT NULL 且只有 Python 侧 `default=0`，**裸 SQL insert 不填它就 `IntegrityError`**。写探针要么走 ORM 建数据，要么记得给 `token_count`。

**实测结果（本项目）**：

```
PRAGMA foreign_keys = 0
after raw SQL delete documents -> orphan chunks = 1     ← FK 级联确实没生效
after ORM session.delete      -> orphan chunks = 0     ← ORM cascade 兜住了
```

→ 应用真实删除路径（显式 `delete_document_chunks` + ORM `cascade="all, delete-orphan"`）是两层，FK 那层是空的。孤儿只在「后台任务在删除之后才 insert」的竞态窗口出现。

## 顺序建议（一次打通不返工）

1. `studio_task_get` 读全卡（清单 / 历史评论 / 已有 design / artifacts）
2. 读代码 + grep 验证文档声称（坑 4）
3. 必要时写探针拿实测数字（坑 5），跑完即删
4. 写方案正文到 `docs/<REQ>/design-pN.md`
5. `studio_task_design` 两稿 + `chosenId` + `status=pending`
6. `studio_task_artifact` 登记（`sync: false`，坑 3）+ 记录失败原因
7. `studio_task_comment` 写检索结论 / 结论 / 偏差 / 缺口 / 待拍板 / AC 映射
8. `studio_task_update` 推列 + handoff 五段（decision/assumptions/openQuestions/risks/impactScope）
9. **不勾 checklist**——那是研发和测试在对应列做的事，架构越位勾等于替他们签字
10. 最终回答里写清「评审需要人补，@ 被派单会话挡住了」（坑 1）

## 验收自检

- [ ] 方案 8 个必答项齐全（现状与边界 / 数据模型与迁移 / 接口契约 / 失败回滚 / 并发一致性 / 性能容量 / 兼容灰度 / 备选与取舍），缺项写「不适用」+理由
- [ ] 每条 AC 标了 unit / integration / e2e 三条线，验不了的写理由
- [ ] 每个技术判断都能指到文件行号或实测输出
- [ ] handoff 五段没有空字段
- [ ] 知道哪几条 checklist 该由别人勾
