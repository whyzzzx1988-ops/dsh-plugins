---
name: studio-shell-case-false-defect
description: 看板 shell 用例判 fail（尤其超时）时，如何区分假缺陷与真缺陷：timeoutMs 落库的扁平/嵌套差异、update 改不动 shell 的唯一绕法、pytest addopts 自带 -q 的坑、假缺陷卡收口流程。
whenToUse: 看板 shell 用例报「退出码 1（期望 0）」或「超时」时加载；或准备登记一条耗时超过 30 秒的 shell 用例前加载。
tags: studio, qa, pytest, timeout, false-defect
---

# 平台 shell 用例超时 / 假缺陷判定配方

> 来源：BUG-003（t-dcf0d791）测试环节实战。本卡 7 条用例全绿，过程中踩了两个必踩的坑，代价是三张假缺陷卡 + 两轮重跑。照着做可以一次过。

## 一、唯一判据：什么算真缺陷

**不改一行产品代码，只用正确的命令重跑，能不能绿？**

- 能绿 → **假缺陷**（缺陷在你的用例定义里）
- 还是红 → 真缺陷，开卡派研发

这条判据能解决 90% 的「用例判 fail」争议。跑平台用例时判 fail，**先别急着 @开发**，先用原生命令行把同一条命令跑一遍看退出码。

## 二、坑 1：扁平字段登记的 shell 用例，timeoutMs 会被静默丢弃

### 症状

用例本地实测 52 秒，平台上跑 30034ms 报：

```
超时：超过 30000ms 被杀掉（调大 shell.timeoutMs，最大 120000）；输出里没有「184 passed」
```

你在登记时明明写的是 `timeoutMs: 120000`。

### 根因（实测确认）

| 写入路径 | `timeoutMs` 命运 |
|---|---|
| `studio_task_add_cases`（case 顶层扁平字段） | **被静默丢成 30000**，有时连 `shell` 都不落（跑起来报「http / shell 都是空的」） |
| `studio_task_case(action=add)`（嵌套 `shell: {...}` 对象） | **原样保留**（实测 92600 / 120000 均正常） |

扁平形态的字段推断不可靠，两次同样的写法结果都不一样。**唯一可靠路径是 `studio_task_case(action=add)` 带嵌套 `shell:{}`。**

### 正确登记形态

```json
{
  "title": "R-1 全套回归 184 条全绿、零 xfail、exit 0（A3）",
  "tier": "unit",
  "shell": {
    "command": "cmd /c \"C:\\path\\to\\qa\\run_backend_pytest.cmd\" --no-cov",
    "cwd": "C:\\Users\\wangh\\dsh-workspace",
    "timeoutMs": 120000,
    "expectExit": 0,
    "expectContains": "184 passed"
  }
}
```

登记完**必须 `studio_task_get` 回读** `cases[].shell.timeoutMs`，确认不是 30000。

### 平台上限

`timeoutMs` 最大 **120000**（2 分钟）。超过 2 分钟的工作必须拆用例，拆不了就写 test_plan 说明。

## 三、坑 2：`studio_task_case(action=update)` 改不了 shell

回「已更新」，但卡面一字未动。**唯一修复路径**：

1. `studio_task_case(action=remove)` 删掉旧用例
2. `studio_task_case(action=add)` 用嵌套 `shell:{}` 同标题重建
3. `studio_test_run(caseId=...)` 单跑，**看耗时**：秒级 = 真跑；73~77ms = 秒退（没改成）

## 四、坑 3：pytest 项目自带 `-q`，用例命令不能再加

`backend/pyproject.toml` 里 `addopts = "-q -p no:cacheprovider"` 已经带了 `-q`。用例命令再加 `-q` 会叠成 `-qq`，**pytest 就不打印 `N passed` 了**，`expectContains: "184 passed"` 必然挂。

先看项目的 pytest 配置再决定加不加。

## 五、必加 `expectContains`（防假绿）

只写 `expectExit: 0` 不够。如果 `-k` 拼错了，pytest 收集到 0 条用例也是 exit code **5**（好在不是 0），但如果用了 `--no-header` 之类，某些情况会静默。**所有 shell 用例都写 `expectContains`**：

- 单测：`"3 passed"`
- 全量：`"184 passed"`
- 覆盖率：`"Total coverage: 93."`

## 六、退出码语义（pytest）

| 码 | 含义 |
|---|---|
| 0 | 全通过 |
| 1 | 有断言真不成立 |
| 2 | 被中断 |
| 3 | 内部错误 |
| 4 | usage error（命令写错） |
| 5 | **未收集到用例**（`-k` 拼错、路径错） |

看到 5 不要当「通过」。

## 七、假缺陷卡怎么收口

平台规则是「用例判 fail 自动开缺陷卡，不许手工建」。所以超时误判会**自动**炸出假缺陷卡，你躲不掉，只能收口：

1. 在假缺陷卡上发评论：平台报什么 → 真相是什么 → **判据命令与退出码** → 定性
2. `studio_task_update(status="done", override="假缺陷收口，非产品缺陷：<根因> + <重跑证据> + 不派研发")`
3. 在原卡上发一条汇总评论，把几张卡的根因一次讲清
4. **不要手工重建、不要派研发**

## 八、不要用「切片」绕开时限

184 条拆成几片各自 ≤30s 当然能绕开限制，但会**丢掉「全套一起跑」这个验收口径**。如果验收条件原文写的是「全套 `pytest -q` 仍 exit 0」，切片就不能算数。**先解决 timeoutMs 落库，别降级验收标准。**

## 九、别指向需要外部服务的 QA 套件

如果项目里有 `qa/` 这类独立测试套件，其 `conftest.py` 往往「服务没起就 skip 不 fail」——**skip 在平台上会显示成通过**，这是最危险的假绿。要么确保服务起来，要么不登记这类用例。
