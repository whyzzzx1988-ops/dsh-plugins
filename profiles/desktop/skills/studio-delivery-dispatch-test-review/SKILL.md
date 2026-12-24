---
name: studio-delivery-dispatch-test-review
description: 看板卡在派单、测试、复核三种角色间交接时加载：并发位挡住 mention 的绕法、用例覆盖率口径（draft 不算覆盖）、需求变更后 invalidated 卡的复核顺序与评论写法、三条门禁 blocker 谁能解、requirement_comment 不认 by 等工具坑。
whenToUse: 接到「把这批卡派下去 / 跑一轮测试 / 复核这几张卡 / 门禁怎么还不过」这类跨角色协作任务时加载；单卡写 shell 断言改走 studio-shell-case-authoring。
tags: studio, dispatch, testing, review, gate
---

# 派单 → 测试 → 复核：跨角色交接的实操口径

一张卡从「派下去」到「门禁放行」要过三道手：派单方派、测试方跑、复核方点。每道手都有自己的并发位、工具限制和一句话说不清的坑。这篇把三道手的边界和踩过的坑写死，照做不用试错。

> 配套（不重复，按需分别加载）：
> - 架构师在 design 列出方案 → `studio-architect-card-design-flow`
> - 怎么写 shell 用例 → `studio-shell-case-authoring`
> - 用例判 fail 怎么分真假 → `studio-shell-case-false-defect`

---

## 一、三种手，各自的权限与禁止事项

| 角色 | 能做的 | **不能做** | 为什么 |
|---|---|---|---|
| 派单方 | 建卡、挂需求、派活、写 handoff、推进列 | 替别人勾 checklist | 勾了等于代签，出了问题查不到人 |
| 测试方 | 写用例、跑用例、改 result、写测试计划 | 手工建缺陷卡 | 平台用例 fail 会自动开卡，手工建会重复 |
| 复核方 | 读证据、复核变更、**以人的身份签字** | 让 AI 代签 | 产品定义第 3 条：AI 只写草稿，人做审稿 |

**AI 签字会被门禁直接驳回**，原文：

```
需求验收签字是 AI 写的（菲菲）：交付前要人签（产品定义第 3 条：AI 只把草稿写好，人做审稿）
```

`studio_requirement_signoff` 调用是成功的（返回「已给 REQ-xxx 签字」），但 `progress.gate.blockers` 里这条纹丝不动。**不要重试，重试还是这条。** 正确动作：把签字内容写好放那儿，在评论里点名请人补。

---

## 二、派单：并发位是最大的拦路虎

### 坑 1：`studio_task_mention` 被自己的派单会话挡住

```
Error: 这张卡已经有一轮在跑（studio-t-<cardId>-<role>）：等它结束再派，或先在卡上点「停止」
```

**不要重试第二次**，必然同样失败（已实测）。

绕法按优先级：
1. **在当前轮里直接做**——多数情况下你就是要自己干，不需要 @ 自己。
2. 真要别人接手：把「谁做什么」写进 `studio_task_comment` 正文（`@专家名` 作为文本也算留痕），人能看到并手动派。
3. 最终回答里明写「本轮结束后重新派一次」，别假装已经派成功了。

`studio_task_update` **不受并发位限制**，推进列随时可用。

### 坑 2：一次派一张，不要并行塞多张

平台按卡算并发位。同一轮里连派三张，第二张起都可能撞。要批量推进用 `studio_task_update` 逐张改列，不要连发三次 mention。

---

## 三、测试：从「没有用例」到「覆盖 100%」

### 门禁第一条 blocker 的原文

```
这条需求下没有任何跑过的用例：交付没有可复现的证据
```

### 解除条件（缺一不可）

1. 至少一条用例 `result=pass`，且**真的被平台跑过**（有 `lastRun`）。
2. 草稿（只有 title、无断言）**不算覆盖**，`progress.coverage.draft` 会单独计数。
3. 三条线（unit / integration / e2e）要么有可执行用例，要么 `studio_task_test_plan` 写明某层不适用 + 理由。

### 覆盖率怎么看

```json
"coverage": { "executable": 28, "draft": 0, "rate": 1.0 }
```

`rate=1.0` 且 `draft=0` 才算真的满。`rate` 高但 `draft>0` 说明还有空壳混在里面。

### 跑法

- 单卡：`studio_test_run(id=<taskId>)`
- 批量：`studio_test_suite(taskIds="t-a,t-b,...", concurrency=4)`
- **一次最多 20 个 taskIds**，超了分批；漏掉的单跑补。

批量跑完回读每张卡的 `metrics.cases`（pass/fail 计数）和「开缺陷 N 张」。`开缺陷 0 张` 是硬指标，非 0 说明有用例真红了，去逐条看。

### 用例判 fail 时

**先别 @ 开发**。用原生命令把同一条命令在本机跑一遍看退出码：
- 本机能绿 → 假缺陷，按 `studio-shell-case-false-defect` 收口
- 本机也红 → 真缺陷，平台已经自动开了卡，直接派研发

---

## 四、复核：需求变更后的连锁反应

### 最容易漏的一条 blocker

```
需求改过（需求明细）：21 张已产出的卡要复核（TEST-021、TEST-020、TEST-019），验收签字已作废
```

**根因**：需求正文被改过（哪怕只补了一段描述），平台判定基线变了，所有已产出的卡标记 invalidated，之前的签字一并作废。

**这条不是 bug，是设计**。别想着怎么绕，按下面处理。

### 处理顺序

1. **先看优先三张**——`blockers` 里括号列出的那几张（通常是最后产出、最靠近验收的）。它们是这次变更最可能影响的。
2. 逐张 `studio_task_get` 读 `history` 里的 `override.reason` 和 `comments`，确认原结论还站得住。
3. 站得住 → 在卡上留一条复核评论，写清「要核什么 / 已有证据 / 怎么复核」，请人点过。
4. 站不住 → 重做该卡。

### 复核评论的写法（照这个结构，人能三分钟看完）

```markdown
【待人工复核 · <卡标题>】

这条是需求变更后被标记 invalidated 的卡之一，<为什么值得优先看 / 或者说明这是常规项>。

**要核什么**
- <一条一条，每条都能指到文件:行号>

**已有证据**
用例 N 条跑过：<关键输出串>，<耗时>ms 通过。

**关键提醒**
<容易误判的地方，比如「后端没改，是前端对齐后端」>

完整上下文见 <文档路径或需求文档名>。
```

**「关键提醒」这一节最值钱**。复核的人最容易在这里走错方向——比如以为后端要改成 `nextApprover`，实际是前端对齐了后端一字未动。这一句能省他半小时。

---

## 五、三条 blocker 的完整解除路径

| blocker | 谁能解 | 怎么解 |
|---|---|---|
| 没有任何跑过的用例 | 测试方（AI 可以） | 写用例 + 跑绿 |
| 验收签字是 AI 写的 | **只能人** | 人点签字，AI 不要重试 |
| 需求改过、卡要复核 | **只能人** | 人逐张点过 |

**规律**：技术性的 blocker AI 能自己解，判断性的 blocker 必须人。分清楚，不要在「签字」上耗时间。

---

## 六、工具级坑（带原始报错，认得出就好办）

### 坑 1：`studio_requirement_comment` 不认 `by`

传 `by` 会被**直接拒绝**（不是静默忽略）。只认 `id` / `body` / `author` / `action` / `commentId`。

注意和 `studio_task_comment` 区分：后者用 `author`。

### 坑 2：`studio_requirement_comment` 可能落地失败但报成功

现象：返回「undefined 需求评论 0 条」，再查 `studio_requirement_get` 确认评论**没进去**。

这不是参数错。改用 `studio_task_comment` 挂到具体卡上，或写进 `studio_requirement_doc` 正文。**不要在 requirement comment 上反复重试。**

### 坑 3：`studio_task_artifact` 的 update 必须同时给 task id

```
Error: no task undefined
```

`action=update` / `remove` 要同时给 `id`（task id）和 `artifactId`。`add` 只需要 `id`。

### 坑 4：`sync` 默认 true，没 lark-cli 就每次挂一条 error

`doc.error` 里出现 `'lark-cli' is not recognized` —— **artifact 已经进卡了，只是云端副本没生成**。判断成功的依据是返回里有 `artifactId`。

这台机器没 lark-cli 时传 `"sync": false` 省掉噪音，但**必须在评论或 handoff 里记账**，否则人以为云盘有副本去飞书找不到。

### 坑 5：绕过准出推 done 要写 override

```json
{ "status": "done", "override": "源码级评审通过（条件放行）：<证据三句话>" }
```

`override` 不是可选装饰，它是后面复核的人唯一能看到的「为什么不按规矩走」。写清：过了什么、凭什么、还差什么。

---

## 七、一次走通的顺序

```
1. studio_requirement_get          —— 看清 gate.blockers 到底剩几条、分别卡在哪
2. studio_task_list(requirementId) —— 拿到全部卡，按 blocker 点名的优先处理
3. 逐张 studio_task_get            —— 读 history / comments / override，别凭标题猜
4. （测试）写用例 → 单条试跑 → 批量 → 回读 coverage
5. （复核）优先级三张先看 → 各留复核评论
6. 门禁还剩人做的项 → 写清请谁做什么，不代做
7. studio_requirement_doc          —— 结论登记成文档，人点开就能读
8. studio_task_artifact            —— 登记交付物（sync 视 lark-cli 而定）
9. 最终回答：交付了什么 / 卡在哪 / 谁要做什么
```

---

## 八、自检清单

- [ ] 派单失败看懂了是不是并发位，没有盲目重试
- [ ] 用例 `rate=1.0` 且 `draft=0`，不是「有 rate 就行」
- [ ] 用例真的跑过（有 `lastRun`），不是只登记没跑
- [ ] 批量跑超过 20 张时做了分批，没有漏卡
- [ ] 复核评论里有「关键提醒」那一节
- [ ] 没有尝试让 AI 签字，也没有在 requirement comment 上反复重试
- [ ] 绕过准出的 `override` 写了理由
- [ ] 评论里写清了「谁要做什么」，不是只写「已完成」
- [ ] 最终回答里没有把「等人签字」说成「已完成」
