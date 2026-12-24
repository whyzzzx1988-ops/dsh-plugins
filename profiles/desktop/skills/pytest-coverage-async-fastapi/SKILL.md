---
name: pytest-coverage-async-fastapi
description: FastAPI/SQLAlchemy async 项目补 pytest 覆盖率时加载：六个实测踩过的坑（全局 asyncio patch 炸 shield、函数内 import 的 patch 点、lifespan 副作用、aiosqlite 线程警告、.pytest_cache ACL 死锁、xfail 钉缺陷）与可复用的假件范式
whenToUse: 给 FastAPI + SQLAlchemy async 项目补 pytest 覆盖率、打穿 async 后台任务分支、修 PytestUnhandledThreadExceptionWarning、处理 .pytest_cache 无法删除、或要用 xfail 钉住范围外的缺陷时
tags: pytest, coverage, fastapi, sqlalchemy, asyncio, quality-gate
---

# FastAPI + SQLAlchemy async 项目的 pytest 补覆盖率配方

来自 P8（t-65e25910）实测：126 passed / 89.62% → 177 passed / 93.88%，六个缺口全部一次打穿。
下面每条坑都是**实际跑炸过**才写的，不是推测。

## 1. 覆盖率定位：先看 missing 行号，再决定补不补

```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -q --no-header -p no:cacheprovider \
    --cov=app --cov-report=term-missing --cov-fail-under=70
```

逐行读 missing 列表，按**可达性**分三类：

| 类型 | 特征 | 处置 |
|---|---|---|
| 真缺口 | 业务分支，SQLite 下可达 | 补用例 |
| 天然不可达 | Postgres 专有（`pool_size`、`<=>` 向量算子、`ensure_vector_extension`） | **不补**，写进 handoff 说明。为它起容器会越界成部署卡的活 |
| 死代码 | 全仓 grep 无调用点 | 不补，另开清理卡 |

**单文件跑覆盖率会骗人**：`pytest tests/x.py --cov=app.api.y` 只报 64%，因为别的分支在别的文件里。判断得分必须 `--cov=app` 跑全套。

## 2. ★ 最大的坑：monkeypatch `asyncio` 模块会炸 SQLAlchemy

想接住 `asyncio.create_task(_run_ingest(...))` 这种后台任务时，**不要**这么写：

```python
# ✗ 炸：改的是全局 asyncio 模块
monkeypatch.setattr(documents_mod.asyncio, "create_task", catcher)
```
```
TypeError: An asyncio.Future, a coroutine or an awaitable is required
  at sqlalchemy/ext/asyncio/base.py:59 in _run_to_completion
     result = await asyncio.shield(task)
```
SQLAlchemy 的 `AsyncSession.__aexit__` 会调 `asyncio.shield()`，`create_task` 被你换掉后它返回的不是 Future，当场炸。

**正解**：替换「模块里那个 asyncio 名字」，而不是 asyncio 模块本身。

```python
class _AsyncioShim:
    @staticmethod
    def create_task(coro, *args, **kwargs):
        return catcher(coro)          # 只收进 list，不真调度

monkeypatch.setattr(documents_mod, "asyncio", _AsyncioShim)
```

配套的 catcher 让后台任务变成**确定性**执行，不靠 `sleep` 也不会 flaky：

```python
class _TaskCatcher:
    def __init__(self): self.coros = []
    def __call__(self, coro): self.coros.append(coro); return None
    async def drain(self):
        while self.coros:
            await self.coros.pop(0)
```

## 3. ★ 函数内 import 的模块，patch 点要打它自己的模块

代码写成这样时：
```python
def persist_node(state, session):
    from app.memory.extract import extract_facts   # ← 函数内 import
    for item in extract_facts(state.content): ...
```

```python
monkeypatch.setattr(graph_mod, "extract_facts", boom)        # ✗ 找不到，graph 模块里没这个名字
monkeypatch.setattr("app.memory.extract.extract_facts", boom) # ✓ 要打原模块的属性
```
同一条规则适用于 `from app.rag.embedding import DashScopeEmbedding` 这类延迟导入。

## 4. 假件范式：按序返回 + 记录调用

```python
class _FakeResponse:
    def __init__(self, payload, status_code=200, exc=None):
        self._payload, self.status_code, self._exc = payload, status_code, exc
    def json(self): return self._payload
    def raise_for_status(self):
        if self._exc is not None: raise self._exc
        if self.status_code >= 400: raise RuntimeError(f"HTTP {self.status_code}")

class _FakeClient:
    """按序返回；脚本用尽后重复最后一个。calls 留下 url/json/headers 供断言。"""
    def __init__(self, responses): self._responses, self.calls = responses, []
    async def post(self, url, json=None, headers=None):
        self.calls.append({"url": url, "json": json, "headers": headers})
        return self._responses[min(len(self.calls) - 1, len(self._responses) - 1)]
```

断言要落到**具体字段**上，别只断言「没抛异常」：
```python
assert client.calls[0]["url"].endswith("/chat/completions")
assert client.calls[0]["headers"]["Authorization"] == "Bearer sk-test-key"
assert client.calls[0]["json"]["max_tokens"] == 256
```

## 5. lifespan / startup 分支：把副作用全换掉再测

直接跑 `lifespan` 会执行 `ensure_vector_extension()` / `init_models()`，把全局引擎缓存搞脏、后面的用例全跟着受害。

```python
@pytest.fixture
def side_effects(monkeypatch):
    calls = {"ensure": [], "init": [], "dispose": []}
    monkeypatch.setattr(main_mod, "ensure_vector_extension", lambda *a, **k: calls["ensure"].append(1))
    monkeypatch.setattr(main_mod, "init_models",            lambda *a, **k: calls["init"].append(1))
    monkeypatch.setattr(main_mod, "dispose_engines",        lambda *a, **k: calls["dispose"].append(1))
    return calls

# settings 也不要用真环境变量，直接换 get_settings
monkeypatch.setattr(main_mod, "get_settings", lambda: Settings(env="prod"))

async with main_mod.lifespan(None):
    ...   # 正常路径
```
fail-fast 的关键断言是**副作用一个都没跑**：
```python
with pytest.raises(RuntimeError, match="缺少必填环境变量"):
    async with main_mod.lifespan(None): pass
assert side_effects == {"ensure": [], "init": [], "dispose": []}
```
再加个 `clean_env` fixture 先 `delenv` 掉必填项，免得宿主机环境变量把断言搅黄。

## 6. ★ aiosqlite 全套跑才出现的线程警告，修在 conftest

症状：单文件跑干净，**全套串跑**出十几条挂在下一条用例头上：
```
PytestUnhandledThreadExceptionWarning: Exception in thread Thread-N (_connection_worker_thread)
RuntimeError: Event loop is closed
```
原因：只把 `_engine/_session_factory` 等全局引用置空不够，aiosqlite 的连接工作线程还活着，下次往已关闭的 loop post 结果就炸。

修法（不能改 `app/**` 时）：
```python
@pytest.fixture(autouse=True)
async def _dispose_engines_after_test(app_env):
    yield
    from app.db.session import dispose_engines
    await dispose_engines()
```
实测 18 条 → 0 条。这条必须在**修在 conftest 而不是业务代码**时说明理由，否则评审会问「为什么不在 session.py 里修」。

## 7. `.pytest_cache` 目录 ACL 死锁

八种删法全被拒（`rd /s /q`、`Remove-Item -Recurse`、`Move-Item`、`[System.IO.Directory]::Delete`、`Get-Acl`、`icacls /reset`、`takeown`、`Get-ChildItem -Recurse` 全部 `Access is denied`），
属性 `16`（纯 Directory）、无残留进程、账号无管理员权限 → 需管理员 `takeown /F <dir> /A /R`。

**绕过**（不影响用例语义，cacheprovider 只缓存 nodeids 加速）：
```toml
[tool.pytest.ini_options]
addopts = "-q -p no:cacheprovider"
```
顺带把 `PytestCacheWarning: [WinError 183]` 也消干净了。

## 8. 用 xfail 钉住「发现了但不在本卡修」的缺陷

范围受限时最实用的一招：既让覆盖率上去（分支被执行），又不用改业务代码，还把缺陷钉成可执行的验收条件。

```python
@pytest.mark.xfail(strict=True, reason="graph.py:151-155 只置 no_hit/citations，漏了 state.answer = answer；已开缺陷卡 t-xxxx，修好后本用例应转绿并删除 xfail 标记")
def test_blank_answer_must_return_no_hit_wording(...):
    assert state.answer == no_hit_answer()
```
`strict=True` 很重要：修好之后**不删标记会变成 XPASS 失败**，逼着下一个人处理。
另配 1-2 条**只断言当前确定行为**的用例（分支被走到、字段被置位），这类不依赖缺陷是否修好，不用跟着改。

## 9. 配置驱动 vs 依赖注入：a3 类「断网全绿」怎么证明

「跑绿了」不算证据。真正的证明是：
1. 所有 HTTP 都被假件截住（`_FakeClient.calls` 长度对得上预期调用次数）
2. 离线/在线的切换点本身被断言到

```python
settings_with_key = ...  # dashscope_api_key="sk-test", dashscope_base_url="http://127.0.0.1:9/mock"
assert isinstance(deps.get_embedding(), DashScopeEmbedding)
assert not isinstance(deps.get_embedding(), HashEmbedding)

# 以及依赖注入的替换点本身
app.dependency_overrides[deps.get_embedding] = lambda: sentinel
```
`base_url` 指死端口（`127.0.0.1:9`）是很省事的手法：真有漏网的真实调用会立刻连接失败，不会静默出网。

## 10. 收尾检查清单

- [ ] `pytest -q` exit 0（数清 passed / xfailed，xfailed 单独说明来源）
- [ ] `--cov=app --cov-fail-under=70` exit 0，且**每个闸门包**单独核过 pct
- [ ] 死端口 `DASHSCOPE_BASE_URL=http://127.0.0.1:9/definitely-not-running` 重跑 exit 0
- [ ] QA 侧套件（若有）跑过，`skip` 的原因说清楚
- [ ] `git status` 确认没有 `_tmp.txt` / `_cov.txt` 这类跑测试留的垃圾文件
- [ ] 回滚手段写进 handoff（零 commit 仓库尤其要留快照路径）
- [ ] 数字掉了就不勾清单，不凑绿；不为让文本扫描类判据变绿而写关键词注释或加 pragma
