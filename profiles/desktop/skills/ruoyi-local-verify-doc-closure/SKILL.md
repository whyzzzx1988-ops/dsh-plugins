---
name: ruoyi-local-verify-doc-closure
description: 在 Windows 上对 RuoYi（Maven 多模块）后端与 TDesign/Vite 前端改动做提交前验证并同步上线包和 UPDATE_LOG 时使用，覆盖直接调用本地 ESLint、定向 Maven 单测与 surefire 核验、Vite 构建、发布文档和更新记录收口。
whenToUse: 当用户说「提交前验证」「前端 lint 和构建」「后端只跑相关单测」「看 surefire」「同步上线文档」「更新 UPDATE_LOG」时使用；也适用于改完 RuoYi 的 Controller/VO 与 TDesign/Vite 页面或 store，需要给出可核验的本地验证证据并收口文档的场景。
---

# RuoYi 本地验证与文档收口（Windows）

面向 Windows PowerShell 下的 RuoYi 多模块后端与 TDesign/Vite 前端。默认只做到「工作区已验证、文档已同步」：不提交、不推送、不发布，不执行数据库写入，也不重建依赖。尖括号是必须替换的占位符；下面的 PowerShell 变量在同一会话中只设一次。

## 步骤

### 1. 锚定仓库、改动范围和工具

```powershell
$frontend = '<前端仓库绝对路径>'
$backend = '<后端仓库根目录绝对路径>'
$docsRoot = '<上线包与 UPDATE_LOG 所在目录绝对路径>'
$updateLog = Join-Path $docsRoot 'UPDATE_LOG.md'
$mvn = '<mvn.cmd 绝对路径>'
$settings = '<settings.xml 绝对路径>'
$javaHome = '<JDK 绝对路径>'

git -C $frontend status --short
git -C $backend status --short
git -C $docsRoot status --short
Get-Content (Join-Path $frontend 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json | Select-Object -ExpandProperty scripts
Test-Path (Join-Path $frontend 'node_modules\.bin\eslint.cmd')
Test-Path (Join-Path $frontend 'node_modules\.bin\vite.cmd')
Test-Path -LiteralPath $updateLog
& (Join-Path $javaHome 'bin\java.exe') -version 2>&1 | Select-Object -First 3
```

从改动清单列出三组输入：需要 lint 的前端源文件、包含目标测试类的 Maven 模块与测试类名、本次验收采用的 Vite 模式。上线包与 `UPDATE_LOG.md` 可能在前端、后端仓库的上一级，先用 `Get-ChildItem -LiteralPath '<项目父目录>' -Recurse -File -Filter 'UPDATE_LOG.md' | Select-Object -ExpandProperty FullName` 确认真实绝对路径，不要按当前 cwd 猜。

### 2. 前端 lint：直接调用项目内 ESLint

```powershell
Push-Location $frontend
try {
    $eslint = Join-Path $frontend 'node_modules\.bin\eslint.cmd'
    if (-not (Test-Path -LiteralPath $eslint -PathType Leaf)) { throw ('缺少本地 ESLint：' + $eslint) }
    $lintFiles = @('src/<改动文件1>.ts', 'src/<改动文件2>.vue', 'src/<改动文件3>.ts')
    $lintOut = & $eslint --max-warnings 0 @lintFiles 2>&1
    $lintExit = $LASTEXITCODE
    $lintOut | Select-Object -Last 80
    'eslint exit: ' + $lintExit
    if ($lintExit -ne 0) { throw ('ESLint 未通过，exit=' + $lintExit) }
} finally { Pop-Location }
```

只把本次改动且 ESLint 能处理的文件放进 `$lintFiles`。不要用 `pnpm exec eslint` 或 `npx eslint` 代替，不要编辑 `node_modules` 里的任何文件；本地 bin 缺失时报告缺依赖，不静默安装。`--max-warnings 0` 表示警告也按未通过处理。

### 3. 后端编译与定向单测：Maven 的每个 `-D` 参数整体加引号

```powershell
Push-Location $backend
try {
    $env:JAVA_HOME = $javaHome
    & $mvn -version
    & $mvn -q -o -s $settings -pl '<模块A>,<模块B>' -am '-DskipTests=true' test-compile
    $compileExit = $LASTEXITCODE
    'mvn test-compile exit: ' + $compileExit
    if ($compileExit -ne 0) { throw ('Maven 编译失败，exit=' + $compileExit) }

    $testModule = '<包含目标测试类的模块，如 ruoyi-admin>'
    $testClass = '<目标测试类，如 XxxControllerTest>'
    $testStarted = Get-Date
    $testLog = Join-Path $env:TEMP 'ruoyi-targeted-test.log'
    & $mvn -q -o -s $settings -pl $testModule "-Dtest=$testClass" test 2>&1 | Tee-Object -FilePath $testLog
    $testExit = $LASTEXITCODE
    'mvn targeted test exit: ' + $testExit
    if ($testExit -ne 0) { throw ('Maven 定向单测失败，exit=' + $testExit) }
} finally { Pop-Location }
```

`-pl` 选本次需要编译或测试的模块；`'-DskipTests=true'` 只用于编译预检，绝不能带到要统计通过数的定向单测命令里。单测命令用 `-pl $testModule` 限定模块，用整体带引号的 `"-Dtest=$testClass"` 只跑目标类，不跑全量。`-q -o -s` 是本地离线与 settings 口径；若离线报缺制品，先解决依赖来源，不把构建失败说成测试通过。

### 4. 回读本次生成的 surefire 报告

把本步与第 3 步放在同一次 PowerShell 调用中；若分开运行，必须重新设置 `$backend`、`$testModule`、`$testClass`，并把 `$testStarted` 设为刚才 Maven 测试命令的真实开始时间。

```powershell
$reportDir = Join-Path $backend "$testModule\target\surefire-reports"
$reports = @(
    Get-ChildItem -LiteralPath $reportDir -Filter 'TEST-*.xml' -File |
        Where-Object { $_.LastWriteTime -ge $testStarted -and $_.BaseName -like "*$testClass*" }
)
if ($reports.Count -eq 0) { throw ('没有找到本次运行生成的 surefire 报告：' + $reportDir) }

$tests = 0; $failures = 0; $errors = 0; $skipped = 0
foreach ($r in $reports) {
    [xml]$xml = Get-Content -LiteralPath $r.FullName -Raw -Encoding UTF8
    $s = $xml.testsuite
    $tests += [int]$s.tests
    $failures += [int]$s.failures
    $errors += [int]$s.errors
    $skipped += [int]$s.skipped
    'report: ' + $r.FullName
}
"surefire: tests=$tests failures=$failures errors=$errors skipped=$skipped"
if ($tests -le 0 -or $failures -ne 0 -or $errors -ne 0 -or $skipped -ne 0) { throw 'surefire 报告不是全部执行且通过，停止收口' }
```

以本次开始的 Maven 退出码为第一道门，以时间戳不早于 `$testStarted` 且类名匹配的 XML 为第二道门。`Tests run`、`Failures`、`Errors`、`Skipped` 全部核对；`Skipped` 不计入通过，若确实存在跳过项，如实报告原因而不是宣称全通过。同名 `.txt` 可用来看人读摘要，但计数以刚生成的报告为准。

### 5. 前端构建：核对退出码和完成行

```powershell
Push-Location $frontend
try {
    $vite = Join-Path $frontend 'node_modules\.bin\vite.cmd'
    if (-not (Test-Path -LiteralPath $vite -PathType Leaf)) { throw ('缺少本地 Vite：' + $vite) }
    $env:CI = 'true'
    $buildMode = '<项目验收模式，例如 dev 或 test>'
    $buildOut = & $vite build --mode $buildMode 2>&1
    $buildExit = $LASTEXITCODE
    $buildOut | Select-Object -Last 40
    'vite exit: ' + $buildExit
    if ($buildExit -ne 0) { throw ('Vite 构建失败，exit=' + $buildExit) }
    $buildText = $buildOut | Out-String
    if ($buildText -notmatch 'built in\s+[0-9.]+\s*s') { throw 'Vite 退出码为 0，但没有捕获到 built in 完成行，不能确认构建完成' }
} finally { Pop-Location }
```

先从 `package.json` 的 `build*` 脚本确认模式及项目已有选项，例如某些仓库的验证口径是 `vite build --mode dev`；若项目脚本不使用 `--mode`，就删掉这两个参数后再跑。构建证据必须同时有 `exit: 0` 和类似 `✓ built in 51.40s` 的完成行。Vite 构建成功只证明可打包，不冒充独立类型检查或运行态验收；`dist` 若出现在 `git status` 中，先确认是否预期生成物，不擅自删除或提交。

### 6. 上线包：绝对路径定位，按已核实事实证明性同步

```powershell
$docName = '<上线包文件名>.md'
$docHits = @(Get-ChildItem -LiteralPath '<项目父目录>' -Recurse -File -Filter $docName)
if ($docHits.Count -ne 1) { $docHits.FullName; throw '上线包路径不唯一或不存在，先确认目标文件' }
$docPath = $docHits[0].FullName
$beforeDoc = [IO.File]::ReadAllText($docPath, [Text.Encoding]::UTF8)
Test-Path -LiteralPath $docPath
$docPath
```

用上一步打印的完整绝对路径修改。补丁工具的文件头也要写这个绝对路径，例如 `*** Update File: <已确认的绝对路径>`；相对路径是按工具 cwd 解析的，cwd 在前端或后端子目录时，上一级的 `doc/...` 会报 `not found`，此时回到 `Get-ChildItem` 的实测路径，不能新建同名文件顶替。

只同步与本次改动有关的段落：当前状态、行为变化、验证结果、部署注意点、回滚方式和尚未完成的动作。每个结论都要有本轮证据；例如数据库只能写「本轮未新增写入；某环境此前已建好，另一环境待执行」这类已核实事实，不能把未执行的库脚本、未部署的环境或未跑的全量测试写成已完成。改完回读全文，并在文档所在仓库查看 diff，确认只有预期段落变化。

### 7. UPDATE_LOG：整串插入首条，回读并证明旧内容逐字符保留

先读文件确认既有记录模板，再替换下面条目里的所有占位符。时间戳取实际记录时间，字段按原文件模板保留或扩展；验证数据取前面命令的真实输出。

```powershell
$raw = [IO.File]::ReadAllText($updateLog, [Text.Encoding]::UTF8)
$newline = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }

$headingMatches = [regex]::Matches($raw, '(?m)^## 更新历史[ \t]*(?:\r?\n|$)')
if ($headingMatches.Count -ne 1) { throw ('「## 更新历史」标题数量异常：' + $headingMatches.Count) }
$afterHeading = $headingMatches[0].Index + $headingMatches[0].Length
$firstOld = [regex]::Match($raw.Substring($afterHeading), '(?m)^### \[[^\r\n]+\][ \t]*\r?$')
if (-not $firstOld.Success) { throw '未找到更新历史中已有的首条 ### 记录，停止写入' }
$insertAt = $afterHeading + $firstOld.Index
$prefix = $raw.Substring(0, $insertAt)
$suffix = $raw.Substring($insertAt)

$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
$entryLines = @(
    "### [$stamp] <本次改动标题>",
    '',
    '- **提交**：<实际提交哈希；尚未提交写「未提交（工作区）」，不编造哈希>',
    '- **类型**：<实际改动类型>',
    '- **改动文件**：<前后端实际文件>',
    '- **验证**：<lint exit、定向单测数与结果、build exit 与完成行>',
    '- **影响面**：<实际影响范围>',
    '- **生效状态**：<仅工作区改动或实际已部署状态>',
    '- **回滚**：<实际可执行的回滚方式>'
)
$entry = $entryLines -join $newline
if ($entry -match '<[^>]+>') { throw '更新记录仍有未填写的占位符' }

$lead = if ($prefix -match '(?:\r?\n)[ \t]*(?:\r?\n)$') { '' } else { $newline }
$inserted = $lead + $entry + $newline + $newline
$newRaw = $prefix + $inserted + $suffix

if (-not [string]::Equals($newRaw.Substring(0, $prefix.Length), $prefix, [StringComparison]::Ordinal)) { throw '前缀不一致' }
if (-not [string]::Equals($newRaw.Substring($newRaw.Length - $suffix.Length), $suffix, [StringComparison]::Ordinal)) { throw '后缀不一致' }
if ($newRaw.Length -ne $raw.Length + $inserted.Length) { throw '长度增量不符' }
$historyAt = $newRaw.IndexOf('## 更新历史', [StringComparison]::Ordinal)
$newAt = $newRaw.IndexOf($entryLines[0], $historyAt, [StringComparison]::Ordinal)
$oldHeading = ($suffix -split '\r?\n', 2)[0]
$oldAt = $newRaw.IndexOf($oldHeading, $historyAt, [StringComparison]::Ordinal)
if (-not ($historyAt -lt $newAt -and $newAt -lt $oldAt)) { throw '新记录不在更新历史标题下、旧首条之前' }

$beforeBreaks = [regex]::Matches($raw, '\r\n|\n|\r').Count
$afterBreaks = [regex]::Matches($newRaw, '\r\n|\n|\r').Count
$addedBreaks = [regex]::Matches($inserted, '\r\n|\n|\r').Count
if (($afterBreaks - $beforeBreaks) -ne $addedBreaks) { throw '换行数增量不符' }

$bytes = [IO.File]::ReadAllBytes($updateLog)
$hasBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
$utf8 = [System.Text.UTF8Encoding]::new($hasBom)
[IO.File]::WriteAllText($updateLog, $newRaw, $utf8)
$check = [IO.File]::ReadAllText($updateLog, [Text.Encoding]::UTF8)
if (-not [string]::Equals($check, $newRaw, [StringComparison]::Ordinal)) { throw '回读与预期不一致' }
"UPDATE_LOG OK: breaks $beforeBreaks -> $afterBreaks; entry lines $($entryLines.Count); BOM=$hasBom"
```

`$prefix` 包含文件头、`## 更新历史` 和标题后的空行；`$suffix` 从原第一条 `### [` 记录开始直到文件末尾。新条目只插在两者之间，所以标题下的第一条是新记录，原首条及其后的所有内容一个字符都不改。原有 BOM、换行风格、空行和尾随换行均保留。

### 8. 收口报告

```powershell
git -C $frontend status --short
git -C $backend status --short
git -C $docsRoot status --short
git -C (Split-Path -Parent $docPath) diff -- (Split-Path -Leaf $docPath)
git -C (Split-Path -Parent $updateLog) diff -- (Split-Path -Leaf $updateLog)
```

交付时逐项写出：lint 的退出码与文件；Maven 编译与定向单测的模块、类名、退出码、`tests/failures/errors/skipped` 和报告路径；Vite 退出码与 `built in` 原行；两份文档的更新点及 `UPDATE_LOG` 的换行数前后对照。未执行提交/推送/发布就明确写「改动都在工作区，未提交、未推送、未发布」。

## 坑与规避

- **`pnpm exec eslint` 触发依赖重建。** 实测它开始 `Recreating ...\node_modules`，即使 lint 本身通过也污染工作区。改为直接调用 `node_modules\.bin\eslint.cmd`，并以 `$LASTEXITCODE` 判定；不改 `node_modules` 的 bin，不用安装器补动作。
- **PowerShell 拆坏未加引号的 Maven `-D` 参数。** 未加引号的 `-DskipTests=true` 被拆开，Maven 报 `Unknown lifecycle phase ".test.skip=true"`；把整个参数写成 `'-DskipTests=true'` 才正常。所有带等号或插值的 `-D` 都整体加引号。
- **在定向单测里误带跳过开关。** `-DskipTests=true` 会让本应执行的测试根本不跑，随后看到的可能是旧报告。它只用于编译预检，定向命令只用 `-pl` 和带引号的 `-Dtest=类名`。
- **只看 Maven exit 0。** `-q` 会隐藏摘要，旧报告也会留在 `target/surefire-reports`。必须核对报告更新时间晚于本次开始时间，并读出真实用例数和失败、错误、跳过数；没有新报告就不算通过。
- **Vite exit 0 不单独当完成证据。** 同时核对 `built in <时间>s` 完成行；也不要把打包成功说成类型检查通过。
- **`apply_patch` 相对 cwd 解析路径。** 文档在前端、后端仓库上一级时，用子目录 cwd 写 `doc/...` 会报 `not found`。先实测绝对路径，再在补丁里写绝对路径；路径不对不能靠新建文件掩盖。
- **`UPDATE_LOG` 新记录落错位置。** 实测用行号拼接把条目插到文件标题下、破坏了原首行；正确锚点是唯一的 `## 更新历史` 标题后的第一条旧 `### [`。不要按「第一处 `##`」或混用不同计数口径的结果做数组切片。
- **`Get-Content` 行数与原始 CRLF 切分不一致。** 实测原文件 930 个 CRLF，按 CRLF 切分得 931 项（末尾空串），`Get-Content` 却给 930 行。不要拿这两个数字互相校验或硬编码下标；直接用 `[IO.File]::ReadAllText` 保留原始换行，构造新串后断言前缀、后缀、长度和换行增量，再回读整串比对。
- **UTF-8 与末尾换行。** 文档按 UTF-8 读写并保留原 BOM 状态；写入使用 `UTF8Encoding($hasBom)`，不要用默认带 BOM 的写法改掉无 BOM 文件，也不要 trim 原文导致末尾内容变化。
- **把计划写成已完成。** 提交哈希、数据库执行状态、部署环境、通过用例数都必须来自实际输出；暂未做的事实写「未做/待执行」。

## 验证

收口前逐条满足，任何一条不满足就停在该步修证据，不继续宣称完成：

- 本地 ESLint 退出码为 0，且 `node_modules` 没有被重建或改写。
- Maven 预检退出码为 0；定向单测退出码为 0，且刚生成的 surefire XML 中 `tests > 0`、`failures = 0`、`errors = 0`、`skipped = 0`。
- Vite 进程退出码为 0，输出中存在真实 `built in ...s` 行。
- 上线包回读为预期新内容，diff 只有本次相关段落；每条状态都有已执行证据。
- `UPDATE_LOG` 回读整串与内存预期完全一致；新 `### [时间]` 位于 `## 更新历史` 与旧首条之间；前缀和后缀与原串 Ordinal 相等；换行数增量等于插入块的换行数；`git diff` 只显示新增记录。
- 最终 `git status` 只包含预期改动；没有擅自提交、推送、发布或写库。
