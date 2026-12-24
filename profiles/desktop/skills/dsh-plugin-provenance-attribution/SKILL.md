---
name: dsh-plugin-provenance-attribution
description: >-
  对 DSH 界面上的开关、按钮或胶囊逐字识别后，交叉核对运行时插件清单、当前 profile 的依赖与 bundles、cordis 补丁挂载条目、已安装包 manifest/README 及 DSH 本体安装层，判定该控件是本体内置、第三方独立插件还是桥接上游能力的第三方插件，并给出启用状态与证据位置；当用户问某个控件是否内置、是否需额外安装、来自哪个插件，或要求审计控件来源归属时使用。
whenToUse: >-
  用户说“这个开关/按钮是内置的吗”“哪个是内置实验插件”“是不是还要额外装”“这两个控制项有什么区别/来自哪个插件”，或需要复核已安装 DSH 插件的来源、机制与生效状态时。
---

# DSH 控件来源归属审计

目标：把界面上的一个开关、按钮或胶囊，沿「文案 → 运行时条目 → profile 声明 → 实际安装包 → 补丁挂载 → 包内实现/上游」逐层落到证据，回答它是否内置、是否额外安装、当前是否生效。全程只读取证；除非用户另行要求，不安装、不卸载、不改配置。

结论不是从控件文案、作者名、包名或安装目录单独推出来的。下面三类必须分清：

| 来源归类 | 判据 |
|---|---|
| 本体内置 | 组件由当前 DSH 安装本体提供，并由本体或预置配置挂载；当前 profile 没有把它当作额外安装项。必须与 DSH 安装层核对，不能因为名称像官方、或出现在运行时列表里就判定。 |
| 第三方独立插件 | 在当前 profile 的 `package.json` 依赖与 `dsh.profile.bundles` 中声明，实体安装在该 profile 的 `node_modules` 下，有自己的 manifest、说明与补丁挂载，并自己承载服务端或后端能力。 |
| 第三方桥接上游能力的插件 | 同样是额外安装的第三方插件，但包本身主要是 carrier bundle，即补丁或挂载层；它把 DSH 本体自带的桥接组件挂到上游项目或工具上，能力来自上游与桥。归属要同时写包装插件和上游项目；用了本体桥不等于控件属于本体内置。 |

证据不足以归入任何一类时，写“未判定”并列出缺口，不硬凑结论。

## Steps

1. **逐字锁定控件，先抄字再查包。** 从用户截图、视觉转写或可复制的界面文本里原样记录控件完整文字、语言、当前开关状态、同屏说明及所在页面或标签。OCR 不确定就放大重读或请用户粘贴原文；不要先把“电脑操控”改写成 `computer-use` 再反查。逐个控件建立记录，两个控件文案相似也要分开取证。

2. **固定当前运行实例和 profile。** 在 Windows PowerShell 读取运行环境并原样记录输出：
   ```powershell
   $env:DSH_PROFILE
   $env:DSH_PROFILE_DIR
   $env:DSH_INSTALL_DIR
   $env:DSH_HOME
   ```
   用宿主运行时查版本，避免把别的安装当成当前实例：
   ```text
   cordis_inspect(query={"platform":"host","provider":"Runtime","method":"getVersion"})
   ```
   需要核对版本兼容信息时再调 `plugin_manager(action=list_version_exemptions)`，记录 `runtimeVersion`、`warnings`。后续只读 `DSH_PROFILE_DIR` 指向的 profile；不要用全局默认目录替换它。

3. **枚举运行时实际加载的条目。** 调 `plugin_manager(action=list_plugins, limit=100)`；输出被截断就按工具支持的方式扩大或翻页。为候选插件记录 `entryId`、`moduleName`、`enabled`、`fiberPhase`，有 `readOnlyReason` 等字段也一并保留。这是运行时视角，能证明条目已登记及当前阶段，不能单独证明包来自本体还是 profile 额外安装。

4. **核对 profile 声明与实际安装实体。** 在技能目录运行随附脚本，一次列出 `dependencies`、`dsh.profile.bundles` 以及每个相关包在 profile 的 `node_modules` 里的 manifest 信息：
   ```powershell
   node scripts/profile-inventory.mjs $env:DSH_PROFILE_DIR
   ```
   脚本见 [profile-inventory.mjs](scripts/profile-inventory.mjs)。对每个候选记录 `declaredRange`、`inBundles`、`installedVersion`、`installedManifest`、`manifestError`；再直接读原文件确认结构：
   ```powershell
   Get-Content -LiteralPath (Join-Path $env:DSH_PROFILE_DIR 'package.json') -Raw -Encoding UTF8
   ```
   同时声明在 `dependencies` 和 `dsh.profile.bundles` 是“额外安装并列入 bundle”的强证据；只在依赖里、或只在 bundles 里，要如实记录差异，不能当作同等状态。声明版本与实际版本、`author`、`repository` 都原样记录，作者名不是归属判据。

   候选从运行时 `moduleName`、已安装包 manifest 描述、补丁注释和包内 README/CHANGELOG 的文案命中汇聚。可在 profile 包目录里用逐字文案找候选：
   ```powershell
   $root = Join-Path $env:DSH_PROFILE_DIR 'node_modules'
   Get-ChildItem -LiteralPath $root -Recurse -File -Include *.md,*.json,*.yml,*.yaml,*.js,*.mjs,*.cjs,*.ts,*.tsx,*.jsx |
     Select-String -SimpleMatch -Pattern '逐字控件名','同屏关键说明' -Encoding UTF8 |
     Select-Object -First 80 Path,LineNumber,Line
   ```
   命中只算候选线索。README、变更日志或别的包的说明里出现同一个词，不等于该包绘制或提供了这个控件；还要由补丁挂载、运行时条目、配置项和实现说明把它钉死。

5. **定位 profile 补丁里的挂载条目。** 读当前 profile 的 `cordis.patch.yml`，用候选包名及可能的子路径前缀做字面检索，保留上下文：
   ```powershell
   $patch = Join-Path $env:DSH_PROFILE_DIR 'cordis.patch.yml'
   Select-String -LiteralPath $patch -SimpleMatch -Pattern '候选包名','候选包名/子路径','上游关键词' -Encoding UTF8 -Context 6,18
   ```
   记录实际挂载条目的 `id`、`name`、父级、写入方标记或注释，以及当前行号。也可检查 `cordis.yml` 是否另有覆盖或开关。行号随 profile 更新会漂移，报告时写“文件 + 条目 id/name + 当时行号”，不要把某一行当永久事实。

6. **打开实际安装包，确认来源与实现机制。** 对每个候选列出包目录，读 manifest、README（包括其他语言版本）、包自己的 `cordis.patch.yml` 以及入口/服务文件：
   ```powershell
   $pkgRoot = Join-Path (Join-Path $env:DSH_PROFILE_DIR 'node_modules') '候选包名'
   Get-ChildItem -LiteralPath $pkgRoot -Force | Select-Object Name,Mode
   Get-Content -LiteralPath (Join-Path $pkgRoot 'package.json') -Raw -Encoding UTF8
   Get-Content -LiteralPath (Join-Path $pkgRoot 'cordis.patch.yml') -Raw -Encoding UTF8
   ```
   从 README 找来源声明、上游项目、安装布局和开关说明，再用包内补丁及代码交叉验证：它是否自带并运行 MCP 服务端、PowerShell/UIA 后端等具体实现；还是只有补丁、没有自己的服务，只把本体桥接组件挂到上游。记录上游名称、版本或安装位置（若可读），以及控制显示/功能的配置键当前值。README 是包方陈述，不能单独当运行事实。

7. **与 DSH 本体安装层对照，并处理打包读取失败。** 用步骤 2 的版本与 `$env:DSH_INSTALL_DIR` 确认本体位置。通过 DSH 运行时自己的插件清单或能识别 ASAR 的文件工具读取安装根里的组件/manifest，判断候选是否由本体提供、本体是否已有同名或近似的内置能力。

   直接拿外部 Node 或 PowerShell 去扫 `app.asar` 安装树，可能只得到 Electron/ASAR 包装器代码、找不到预期路径，或因参数错位报 `ENOENT`。这些结果只说明“这条读取路径失败或不可见”，**不是插件不存在、也不是内置不存在的证据**。改用步骤 3 的运行时清单、步骤 4–6 的 profile 声明/实际包/补丁继续取证；某一层确实读不到时，在结论里写“本体安装层未完全验证”，不要用推测补齐。还要特别注意：本体里存在名称相近的 computer-use 类组件，不代表界面上的控件就由它提供；桥接型第三方包调用本体自带的 MCP 客户端桥，也不因此变成本体内置。

8. **把启用状态拆成证据链。** 对每个控件分别写清：
   - **已声明**：在 `dependencies` 和/或 `dsh.profile.bundles` 中，记下原值。
   - **已安装**：profile 的 `node_modules` 中存在 manifest，实际版本与声明相符（或记录不符）。
   - **已挂载**：profile 补丁存在对应条目，包内补丁与运行时 `entryId/moduleName` 能对应上。
   - **运行态**：`plugin_manager` 返回的 `enabled` 与 `fiberPhase` 原值；界面开关或功能键还有独立配置值的，一并记录键名、值和文件位置。
   - **桥接型附加项**：上游工具是否安装、其配置或状态目录是否可见，作为独立一层记录。包装插件已启用只证明载体装好，不自动证明上游已安装或能力可用；读不到就标未验证。

9. **按固定字段出结论。** 每个控件至少给出：界面控件原文（含状态）、来源归类、实际来源（包名/版本，桥接型另列上游）、实现机制、当前启用状态、证据位置。可直接用 [取证报告模板](references/evidence-report-template.md) 组织记录，再把最相关的事实压缩成一张对照表回答用户。证据位置写到具体层，例如运行时条目 id、profile `package.json` 字段、补丁条目与当前行号、已安装 manifest/README 路径；同时单列未验证边界。

## Pitfalls

- 把翻译后的猜测词当搜索起点，容易找到同名但无关的包；先逐字抄界面。
- 只扫 DSH 应用安装目录，会漏掉装在当前 profile 下的额外插件；必须读 `DSH_PROFILE_DIR`。
- 把直接扫描 ASAR 失败的 `ENOENT`、异常包装器输出或“没找到预期文件”写成“插件不存在/本体没有”。这是取证通道失败，改走运行时清单与 profile 实体。
- 临时 Node 脚本里用错 `process.argv` 下标：用临时文件运行时 `argv[1]` 是脚本路径，不是数据路径，会把搜索根拼到临时目录后报 `ENOENT`。随附脚本用位置参数 `argv[2]`，优先传 profile 目录或环境变量。
- PowerShell 内联正则含多层嵌套引号，容易出现 `Select-String: A positional parameter cannot be found` 或路径被截断。用单引号字面量、`-SimpleMatch`、脚本文件或环境变量传值，别在命令里拼复杂转义。
- 包内 README/CHANGELOG 的命中只是候选证据；作者名、包名里的前缀、安装位置都不能单独决定内置或第三方。
- 把“用到 DSH 本体自带的桥”误写成“插件是本体自带的”；桥是共用组件，控件归属看谁声明、安装并挂载了它。
- 把“已启用包装插件”写成“上游能力已可用”；carrier 依赖的上游工具与状态要另查。
- 不要把本次取证的包名、版本号、配置行号写死为通用事实；它们只属于当次运行输出。

## Verification

- 每个界面控件都有逐字原文与状态，且报告里没有把相似名称混成一个结论。
- 非内置结论同时拿到 profile 声明、实际安装 manifest 与挂载证据；内置结论已与当前 DSH 安装层对照，至少说明依据来自哪个版本和哪一层。
- 每个“已启用/已生效”都能回溯到运行时 `enabled/fiberPhase` 与对应配置值；单纯 `dependencies` 或 bundles 命中不算生效证明。
- 桥接型已分开记录包装插件、本体桥、上游安装状态；无法读取的层明确标未验证。
- 引用的版本、条目 id、路径与行号都来自本次工具输出，而不是旧报告或示例。
