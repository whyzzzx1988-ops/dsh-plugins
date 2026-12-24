---
name: studio-shell-case-authoring
description: 给看板卡写 shell 类型可执行用例时加载：字段必须顶层平铺、命令里不能带中文（平台传参会改写编码）、断言实词不断言行号、update 改不了命令只能 remove+add、先单条试跑再批量。
whenToUse: 收到「给这张卡补可执行用例 / 补齐单元测试 / 让门禁的用例覆盖不为 0」这类任务，且断言对象是源码内容或文件存在性时加载。
tags: studio, testing, shell, case
projects: proj-887d0423
---

# 看板卡 shell 用例：一次写对的口径

给 studio_task_add_cases 写 shell 类型用例时，按本篇写可以一次通过试跑；不按本篇写，前两次必然白跑。

## 1. 字段必须顶层平铺

正确形状：

```json
{
  "title": "断言的业务含义（不是命令本身）",
  "command": "powershell -NoProfile -NonInteractive -Command \"...\"",
  "expectExit": 0,
  "expectContains": "某个稳定输出片段",
  "tier": "unit"
}
```

错误形状（会被判「既没有 path（接口）、command（shell）、db（数据库）也没有 browser」）：

```json
{ "title": "...", "shell": { "command": "...", "expectExit": 0 } }
```

`shell` / `db` / `browser` 是**读到用例后回显时的嵌套结构**，不是写入时的入参。写入只认顶层 `command` / `expectExit` / `expectContains` / `timeoutMs` / `cwd`。

同理 `tier` 也是顶层：`unit` | `integration` | `e2e` | `other`。

## 2. 命令里绝对不能带中文

这是最容易踩的一脚：本地手跑能过，经平台传参后必判 fail。

失败现场：`findstr /C:"v1_3 业务员" file.vue`，本地 `exit=0` 命中，上平台报「输出里没有 v1_3」。

原因：命令字符串经平台传递时编码被改写，中文模式到达 shell 时已经不是原文。

修法两条，推荐第二条：

**① 中文换成 ASCII 锚点**
不要匹配注释里的中文，改匹配它旁边的代码：
```powershell
# 不要： findstr /C:"// v2 流程: v1_3 业务员"
# 改成： 匹配 formKey === 'v1_3' 这段纯 ASCII 代码
```

**② 用 Select-String + 输出计数（首选）**
```powershell
powershell -NoProfile -NonInteractive -Command "$p='D:\path\to\file.vue'; $n=(Select-String -Path $p -Pattern 'formKey === .v1_3.' -Encoding UTF8 | Measure-Object).Count; Write-Output ('V13_HITS=' + $n); if($n -lt 1){ exit 1 }"
```

要点：
- `-Encoding UTF8` 必须给（读中文注释的文件，不给会按 ANSI 解出乱码）。
- 用 `.` 通配引号，避免在 JSON 里转义单引号：`formKey === .v1_3.` 而不是 `formKey === 'v1_3'`。
- 输出形如 `KEY=VALUE` 的稳定串，`expectContains` 断言这个串。
- 判定用计数区间（`-lt 1` / `-eq 1` / `-ne 4`），不要断言「有中文的整行原文」。

**③ 判定放在 powershell 里，不要靠 expectContains 兜**
`if($n -ne 1){ exit 1 }` 让失败走退出码，比字符串比对稳。`expectContains` 只用来给人看回显。

## 3. 断言什么：实词，不是行号

行号会漂，实词不会。

- 好：断言 `taskService.setAssignee(nextTask.getId(), approver);` 这行代码存在。
- 差：断言「在第 252 行」。

一个文件多行时，用多个 `/C:` 或多次 `Select-String`，`expectContains` 挑最稳的一处。

中文提示语（如 `必须指定审批人\`approver\`！`）不能直接进 findstr 的 `/C:`，会被编码改写。改成断言它旁边的代码，或在 powershell 里用 `-Pattern` 配 ASCII 片段。

## 4. 文件存在性用 Test-Path，别用 dir

```powershell
powershell -NoProfile -NonInteractive -Command "$b='D:\root'; $f=@('a\X.java','b\Y.java'); $n=0; foreach($x in $f){ if(Test-Path (Join-Path $b $x)){$n++} }; Write-Output ('FOUND=' + $n); if($n -ne 2){ exit 1 }"
```

比 `dir | find` 稳，且能精确断言个数。

## 5. 改不动就换一条，别硬改

`studio_task_case` action=update **只能改** title / expected / note / result / pointId / acceptanceId / tier，**改不了 command 主体**。

命令写错了的正确动作：
1. `studio_task_case` action=remove（commentId / caseId）
2. `studio_task_add_cases` 重新加一条

不要试图用 update 换命令——它会成功返回但命令没变，白白多一轮。

## 6. 一次挂一条，跑通再挂下一批

`studio_task_add_cases` 写入后会**当场试跑第一条**。第一条挂了，说明口径不对，后面几条同批写进去也是白搭。

正确节奏：
1. 先写 1 条 → 看试跑结果
2. 绿了 → 同口径批量写剩余
3. 全写完 → `studio_test_suite` 并发跑整批（并发 4 合适）

`studio_test_suite` 一次最多带 20 个 taskIds；超过要分批，或单独 `studio_test_run` 补跑漏掉的卡。

## 7. 收尾：门禁认什么

- 用例必须 `result=pass` 且**真的跑过**，草稿（只有 title）不算覆盖。
- 门禁 blocker「这条需求下没有任何跑过的用例」只有跑过才解除。
- 卡上三条线（unit / integration / e2e）需要覆盖，或 `studio_task_test_plan` 写明某层不适用 + 理由。纯静态源码核对的项目，e2e 通常写不适用。

## 8. 快速自检清单

写之前过一遍，全部打勾再送：

- [ ] `command` 在顶层，没有包 `shell:{...}`
- [ ] 命令里没有一个中文字符
- [ ] 路径用绝对路径，Windows 反斜杠在 JSON 里写成 `\\`
- [ ] `powershell -NoProfile -NonInteractive -Command "..."` 前缀给全
- [ ] `-Encoding UTF8` 给全（Select-String / Get-Content）
- [ ] 判定靠 `exit 1`，`expectContains` 只是给人看的稳定串
- [ ] 断言的是实词不是行号
- [ ] 第一条先单独试跑，绿了再批量
