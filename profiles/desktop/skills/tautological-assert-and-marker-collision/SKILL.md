---
name: tautological-assert-and-marker-collision
description: 看板卡要求「改强断言」或「放开短路后 answer 变成 prompt 回声」时加载：恒真断言（or 右侧永远为真）的三种形态与识别口径、split(marker,1) 被 SYSTEM_PROMPT 正文截胡改 rsplit 的修法与防回归用例、_Session 替身 _Result 接口不全导致假失败、逐步自验顺序。
whenToUse: 看板卡出现「断言空转」「改强断言」「CI 全绿但验收不成立」，或放开短路后 answer 变成 prompt 回声、marker 解析取错段时。
tags: pytest, assertion, langgraph, echo-llm, debugging
---

# 恒真断言识别与 prompt marker 截胡排查

看板卡要求「改强断言」或「放开短路后 answer 变成 prompt 回声」时加载。适用于 FastAPI + LangGraph + EchoLLM 这类离线兜底实现的项目。

## 一、先找恒真断言：`or` 右边是不是永远为真

症状：CI 全绿但验收不成立。

```python
assert body["facts_used"], "带事实的对话必须回报 facts_used"
assert "林舟" in body["answer"] or body["facts_used"]   # ← 非空 list 恒真，整条退化
```

第二行等价于第一行，answer 里有没有关键字根本不看。

**识别口径（三种恒真形态）**：

| 形态 | 例子 | 为什么恒真 |
|---|---|---|
| 非空容器 | `or facts_used` / `or body["citations"] is not None` | 空 list `[]` 也是非 None；非空 list 恒真 |
| 非空字符串 | `or answer` | 无命中文案也是非空串 |
| 默认值兜底 | `assert x in answer or True` 的变体 | 右侧短路求值永远命中 |

**修法**：拆成两条独立断言，去掉 `or`。

```python
assert body["facts_used"]
assert "林舟" in body["answer"]
```

**必做的验证步骤**：改完断言先跑一次，**必须变红**。仍然全绿说明断言没改到位，缺陷会被再次掩盖。这一步是整个流程的支点，不能跳。

对「删除后不再召回」这类用例，还要补**删除前的前置断言**，否则删除前本来就不召回，删没删都过：

```python
before = await client.post("/api/chat/messages", json={"content": "我叫什么？"})
assert "林舟" in before.json()["answer"]   # 前置：证明本用例有意义
# ... DELETE ...
after = await client.post("/api/chat/messages", json={"content": "我叫什么？"})
assert "林舟" not in after.json()["answer"]
```

## 二、`system.split(marker, 1)` 被 SYSTEM_PROMPT 正文截胡

症状：放开无命中短路后，answer 变成 prompt 回声，且「（无）」判空失效。

真实回显：
```
'根据知识库资料，回答如下：。资料里没有的内容不要编造；确实没有时直接说明知识库中没有。

回答可以展开，分层说明关键结论与依据，总长度不超过 800 字。

使用简体中文回答。'
```

根因：`SYSTEM_PROMPT` 正文里自己写着「回答必须严格依据【检索到的资料】」，`split(marker, 1)` 命中的是**第一处**——在 SYSTEM_PROMPT 里，取到的是 prompt 剩余正文。

**修法：`rsplit` 取最后一段。**

```python
FACTS_MARKER = "【已记住的用户事实】"
CONTEXT_MARKER = "【检索到的资料】"
EMPTY_CONTEXT = "（无）"


def _section(system: str, marker: str) -> str:
    if marker not in system:
        return ""
    tail = system.rsplit(marker, 1)[1]
    return tail.split("【", 1)[0].strip()
```

取完之后还要**排除空占位**，否则 `（无）` 会被当成有内容：

```python
context = _section(system, CONTEXT_MARKER)
if context == EMPTY_CONTEXT:
    context = ""
```

**防回归用例**：system 里故意写两处 marker + 「（无）」，断言不被截胡。

```python
async def test_echo_llm_takes_last_marker_section() -> None:
    system = (
        "回答必须严格依据【检索到的资料】。\n\n"      # 第一处：SYSTEM_PROMPT 正文
        "【检索到的资料】\n（无）\n"                    # 第二处：真正的段
    )
    answer = await EchoLLM().complete(
        [{"role": "system", "content": system}, {"role": "user", "content": "问"}]
    )
    assert not answer.startswith("根据知识库资料，回答如下：")
    assert "当前没有可引用的资料" in answer
```

## 三、`_Session` 替身的 `_Result` 接口要写全

写 persist 类单元用例时，`add_fact` 内部会查库。替身只实现 `scalars()` 和 `all()` 会抛：

```
'_Result' object has no attribute 'scalar_one_or_none'
'_Result' object has no attribute 'scalar_one'
```

更坑的是：这个异常**会被 `persist_node` 的 `except Exception` 吞掉**（它是容错设计），于是断言「陈述句应该写库」**假失败**，看起来像代码 bug，实际是替身不全。

必须实现：`scalars` / `all` / `first` / `scalar` / `one_or_none` / `scalar_one_or_none` / `scalar_one` / `__iter__`。

## 四、多行 Python 不能用 `uv run python -c`

pwsh 下会报：

```
uv.exe: ScriptBlock should only be specified as a value of the Command parameter.
```

手验脚本必须落成 `.py` 文件再跑，跑完删掉，别留在仓库里。

## 五、注册接口未必返回 token

手验脚本第一版常死在这里。先读一遍 auth 路由的 `ResponseModel`：

```python
class RegisterOut(BaseModel):
    id: str
    email: str          # ← 没有 token
```

必须再 `POST /api/auth/login` 拿 `access_token`。

## 六、实现顺序（每步独立自验）

```
0  基线 commit（仓库零 commit 时 `git checkout --` 跑不通，必须先提交）
1  改强断言 → 跑，期望 FAILED（证明断言能红）
2  只改第一处逻辑 → 跑，期望仍 FAILED 但失败原文变化（证明第二处独立存在）
3  改第二处 → 跑，期望部分转绿
4  改第三处 → 跑，期望全绿
5  全量回归
6  端到端手验（不看测试，看真实响应）
```

第 2 步是关键：**失败原文发生变化**这件事本身，是「存在第二个独立障碍」的硬证据，不是推测。

## 七、基线 commit 前先补 .gitignore

`git add -A --dry-run` 数行数，检查有没有这两类：

- `*.egg-info/` — 打包产物，会跟着项目名变化
- `_runtime/` 或 `*.db` — 测试残留的 sqlite，动辄几百 KB

不挡掉就进基线，后面每次 diff 都脏。
