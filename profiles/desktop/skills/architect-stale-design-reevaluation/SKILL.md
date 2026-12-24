---
name: architect-stale-design-reevaluation
description: 看板方案卡被从 dev_ready 推回 design、或接手一份「上一棒写的」技术方案时加载：用实测复核旧方案的技术前提是否已失效，避免研发照过时结论返工。
whenToUse: 收到 design 环节派单且卡上已有历史方案（history 里出现过 dev_ready 又回到 design），或 handoff/artifact 指向的方案正文提到具体数字（覆盖率、用例数、行数）与函数名。
tags: studio, architect, design, pytest, coverage, stale
---

# 方案卡复评：先用实测打掉旧方案的前提

## 何时用

- 卡的 history 出现 `design → dev_ready → design`（被推回）。
- 卡上已有 `studio_task_artifact(kind=design)` 或 `handoff.decision` 里写着具体数字（13%、7 passed、缺口 689 stmts）或具体函数名（`set_llm_override`、`FakeLLM`）。
- 派单要求「先读历史同类方案，不凭空设计」。

**核心判断：旧方案的数字是「当时那一版代码」的快照。代码在被别人推进，方案不会自动跟着更新。** 先花十分钟实测，比照旧稿写八要素便宜得多。

## 七步复核（每步都留命令与输出）

### 1. 先读旧方案，把它拆成「可证伪的断言」

不要通读记要点，要在旧方案里挑出**能一条命令判真假的句子**。典型形态：

| 旧方案里的断言 | 怎么证伪 |
|---|---|
| 「覆盖率 13%，缺口 689 stmts」 | 重跑覆盖率命令看 TOTAL |
| 「DI 靠 `app/deps.py` 的 `set_llm_override` 注入 Fake」 | `Select-String -Pattern "override" app\api\deps.py` |
| 「复用 `app/rag/llm_client.py` 的 FakeEmbedding」 | `Test-Path app\rag\llm_client.py` |
| 「回滚 = `git checkout -- <dir>`」 | `git log --oneline` 看有没有 commit |
| 「保留现有 `tests/test_xxx.py` 的 7 条」 | `Get-ChildItem tests -Recurse -Filter *.py` |
| 「目标 <60s」（没写实测值） | 跑一遍记墙钟 |

### 2. 实测基线（一次跑完，别分多次）

```powershell
cd backend
$sw=[Diagnostics.Stopwatch]::StartNew()
uv run pytest -q --no-header -p no:cacheprovider `
  --cov=app --cov-report=json:cov.json --cov-report=term
$sw.Stop(); echo "[wall] $([math]::Round($sw.Elapsed.TotalSeconds,1))s [exit=$LASTEXITCODE]"
```

`--cov-report=json` 是关键：term 报告按文件列，**按包汇总必须解析 json**，肉眼加总容易错、也说不清是哪个口径。

### 3. 按包汇总覆盖率（term 报告不够用）

写个临时脚本读 `cov.json`：`totals` 拿全局，逐 `files` 的 `summary` 累加 `num_statements`/`missing_lines`，按路径前缀（`app/api/`、`app/memory/`、`app/rag/`）分组算 pct。**验收里写「某模块 ≥70%」时，判据就是这个包级 pct，不是该包内最低文件的 pct**——这两者经常差 20 个点（例：`app/memory` 包级 87.5%，但包内 `checkpointer.py` 只有 65.1%，仍达标）。

跑完把 `cov.json` 与脚本都记进「待清理」，别留在仓库里。

### 4. 逐个低分文件定性：可补 / 不可达

对每个 miss 行区间打开源码看它是什么分支，分成三类：

| 类别 | 特征 | 处置 |
|---|---|---|
| **真缺口** | 业务分支、错误路径、外部客户端 | 补用例，写进开工包 |
| **环境不可达** | `if is_postgres:` / 连接池 / 容器内分支 | 明确写「不补」+ 理由（补它要起容器，越界成部署卡） |
| **已标注** | 行尾有 `# pragma: no cover` | 数一下总共有几处；>3 处要怀疑是凑数 |

判「真缺口」的额外一招：在 `tests/` 里 grep 那个类的名字。**grep 结果为 0 说明这个类一次都没被测过**，比看覆盖率百分比更有说服力（例：`DashScopeChat` 覆盖率 53.2% 看着「还行」，但 grep 为 0 说明真实上游客户端从未被执行，这是最该补的一条）。

### 5. 验证「机制」类断言，别验证「行为」类断言

旧方案最容易错的是**它假定的实现机制**，因为没人会去读被假定存在的函数。三种查法：

- 假定存在的函数：`Select-String -Pattern "^def |^async def " app\api\deps.py` 列全部符号，一眼看出有没有。
- 假定存在的文件：`Test-Path`。
- 「离线靠注入」这类：追一遍真实调用链——读 `get_embedding()` / `get_llm()` 的实现，看它是判配置还是判 override 变量。**判配置（`if settings.api_key`) 和判 override 是两种完全不同的测试策略**：前者测试只要 setenv 空值，后者才需要 autouse 清理 fixture。搞错了，研发会去改业务代码加钩子——越界。

### 6. 查 git 能否支撑「回滚」这句承诺

```powershell
git log --oneline -1   # fatal: ... does not have any commits yet → 回滚承诺作废
git status --short | Select-Object -First 5
```

零 commit 仓库里 `git checkout -- <dir>` 对未跟踪文件**什么都不会发生**。换成三条可执行方案：删新增文件 / 开工前 `Copy-Item -Recurse` 快照 / 先 `git add -A && git commit` 建基线。

### 7. 写「差异表」而不是「修订记录」

方案正文开头放一张 **v1 说法 | 实测事实 | 处置** 三列表，每行一条作废断言。这一步的目的不是交代，是**防止研发照旧稿返工**——他看到「`app/rag/llm_client.py` 不存在」就不会去找那个文件。差异表比「本稿已更新」有用一百倍。

## 清单怎么勾（这一步容易做错）

「验收清单是验收判据，不是方案环节工作项」——这句话只在**验收未达成**时成立。若实测四条已全绿，就如实勾，并在 note 里写命令 + 退出码 + 数字；反之不勾并说明。两种都不算假完成，**假完成是把没跑的说成跑了**。

勾完必须补一句：「这是基线，不是终点」——把研发补完后的期望值也写进去（例：`132+ passed` / `Total ≥91%`），否则研发会把「已达标」理解成「不用干了」。

## 坑

- **term 报告加总不可靠**：`--cov=app` 的 term 表按文件列，且 100% 文件可能被省略（`skip_covered` 配置不同），肉眼加总会少算。
- **`PytestCacheWarning: [WinError 183]`** 是 Windows 上 `.pytest_cache` 残留导致的，无害但会刷屏；`-p no:cacheprovider` 消掉，建议写进 `addopts`。
- **markers 未注册**：`qa/` 用了一堆 marker 但 `pyproject.toml` 没有 `markers` 段时，从 `backend/` 触发会刷 `PytestUnknownMarkWarning`。顺手补进开工包，别留成「以后再说」。
- **别为了「让方案看起来在做事」而虚构缺口**。若实测已达标，就写「已达标 + 剩余 X 个真缺口」，比硬凑 15 个文件的补测计划诚实得多，也省研发一周。
- **空壳目录**（`__init__.py` 0B 且全仓 0 引用）是上一棒留下的垃圾，清单里列删除，别让它在树里冒充「模块」。

## 交付检查

- [ ] 旧方案的每条可证伪断言都有实测结论（真/假）
- [ ] 覆盖率有包级 pct，不是文件级
- [ ] 每个低分文件都归了类（真缺口/不可达/已标注）
- [ ] 机制类断言查过源码，不是照抄
- [ ] git 回滚承诺验证过
- [ ] 差异表在正文前部
- [ ] 清单勾选附命令与数字，并写明研发补完后的期望值
