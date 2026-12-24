---
name: dsh-plugin-diagnosis
description: DSH 插件诊断与修复：设置页红字 waiting for activation、plugin_health 各类报警、插件装了不生效、断链 junction、影子副本、多 profile 僵尸插件体检
whenToUse: 设置页出现「插件未能完成同步 / client-modules: xxx is waiting for activation」红字、plugin_health 报 plugin-incompatible / package-dir-broken / residue / bundle-missing、插件装了但功能没出现、升级宿主后插件崩溃、node_modules 里同名多份或断链 junction、要卸载/降级插件、要体检多个 profile 的僵尸插件时
tags: dsh, plugin, troubleshooting, plugin_health, junction, profile
---

# DSH 插件诊断与修复（本机实测）

> 全部命令与结论都在 Windows + DSH 0.2.2-rc.5 上实跑过。插件问题的特点是**症状长得像、病因完全不同**：同样是"设置页一条红字"，可能是客户端 fiber 卡死、可能是版本越界、也可能只是磁盘上多了一份没人引用的副本。先分类再动手。

## 铁律三条

1. **先读 health，再动手。** `plugin_health` 是唯一能一次看全的错误清单，它给的 `kind`（`plugin-incompatible` / `package-dir-broken` / `residue` / `bundle-missing` / `profile-drift`）直接决定用哪套修法。跳过这步就会像无头苍蝇一样试。
2. **plugin_health 扫的是磁盘，不是 loader。** 它遍历各 profile 的 `node_modules` 和 `~/.dsh/plugins` 下所有 `package.json`，**包括从来没被启用过的包**。所以一条 warning 不等于功能坏了——先确认这个包到底进没进 `dsh.profile.bundles`、在不在 `plugin_manager list_plugins` 里。很多"警告"清掉之后用户根本感觉不到差别，因为那个插件本来就没加载。
3. **删之前先证明没人要它。** 任何删除动作前，同时核对四处：`package.json` 的 `dependencies` / `devDependencies`、`dsh.profile.bundles`、`cordis.patch.yml`、`pnpm-lock.yaml`。四处都 0 命中才叫孤儿。删掉的先 `Move-Item` 到隔离区或 `Copy-Item` 到备份目录，不要 `Remove-Item -Recurse` 一把梭。

## 概览：症状 → 病因 → 修法

| 症状 | 病因 | 修法 |
|---|---|---|
| 设置页红字 `client-modules: X is waiting for activation` | 客户端 `inject` 声明了宿主不提供的服务，fiber 永远 pending | 改 `lib/client.js`：删掉未知服务、改运行时探测；改不动就卸载 |
| `plugin-incompatible` warning | 插件 `peerDependencies` 要求比宿主新 | 降级到兼容版 / 卸载 / 开 exact-version 豁免（有崩溃风险） |
| `package-dir-broken` | 包目录没有 `package.json`，或 junction 指向已被删的目录 | `cmd /c rmdir <链接>`（只断链接）；确认孤儿后删副本 |
| `residue` | 插件管理器的 `cordis.patch.yml.bak-plugin-<时间戳>` 残留 | `Move-Item` 到隔离目录 |
| `bundle-missing` | `dsh.profile.bundles` 声明了但 `node_modules` 里没有 | `dsh plugin --profile <p> add <pkg>@<version>` |
| `profile-drift`（info） | 不同 profile 装的东西不一样 | **不用修**，这是 profile 隔离的设计 |
| 同一个包在 `node_modules` 里出现两三个同名目录 | 手工拷贝 / 硬链接 / 改名留下的影子副本 | 比对 inode 和 SHA256 确认同源，删多余副本 |
| 插件装了但功能没出现 | 进了 `dependencies` 却**没进** `dsh.profile.bundles` | 加进 bundles 或重装让管理器写入 |

## 诊断顺序

### 第 0 步：只读扫描

跑本技能带的脚本，一次看全所有 profile：

```powershell
pwsh -File "$env:USERPROFILE\.dsh\skills\dsh-plugin-diagnosis\scripts\scan-profiles.ps1"
# 只扫指定几个
pwsh -File "...\scan-profiles.ps1" -Profiles desktop,web
```

它查四类：断链 junction、残留 `.bak-plugin-*` 文件、声明了却没装的 bundle、顶层目录名与包名不一致（影子副本的信号）。输出 `problem signals: 0` 才算干净。

### 第 1 步：读官方体检

```json
// plugin_health 调用时传 json:true 更好加工
{ "profile": "desktop", "json": true }
```

重点看三处：`summary`（error/warn/info 各几条、几条能自动修）、每条的 `kind`、`scannedPlugins.total`。**`total` 的变化能反推你删干净没有**——删掉一个包它应该减一。

### 第 2 步：确认"到底加载了没有"

这是最容易被跳过、又最能省时间的一步：

```json
// 分页读，limit 100，注意翻页
{ "action": "list_plugins", "limit": 100, "offset": 0 }
```

在返回里搜包名。**搜不到 = 这个包根本没进 loader，功能上不存在**，那它报什么 warning 都只是磁盘卫生问题，跟用户看到的功能无关。

同时看 `package.json` 的 `dsh.profile.bundles`：

```powershell
$pkg = Get-Content "$env:USERPROFILE\.dsh\profiles\desktop\package.json" -Raw | ConvertFrom-Json
$pkg.dsh.profile.bundles            # 这是**数组**，不是对象
$pkg.dsh.profile.bundles -contains 'some-package'
$pkg.dependencies.somepackage
```

进 `dependencies` 但没进 `bundles` 的包——装了、但不能用。这是最常见的"僵尸插件"来源。

### 第 3 步：按 kind 分诊

见下面各节。

## 病一：客户端插件 waiting for activation

症状是设置页一条红字，两条信息：

```
本页面的插件未能完成同步；服务端的启用状态保持不变。
dsh-skills-anywhere: client-modules: dsh-skills-anywhere is waiting for activation
```

### 根因

客户端插件的 `inject` 数组声明"我要用这些服务"，宿主在启动模块图时逐个满足依赖。**如果声明的服务在宿主里根本不存在，这个 fiber 永远等不到，永久停在 pending**，于是 reconcile 阶段报 `waiting for activation`。

这条文案来自 `@deepseek-ai/dsh-api-remotes/lib/client.js`：

```js
failures.push({ id, message: `client-modules: ${id} is waiting for activation` })
```

判定条件是 fiber.state 不是 ACTIVE。

### 真实案例：`settingsScope` 在 0.2.2-rc.5 里不存在

`dsh-skills-anywhere@0.19.0` 的 `lib/client.js` 静态声明：

```js
const inject = ["slots", "locale", "settingsScope"];
// ...
scope: ctx.settingsScope.bind({ namespace: SETTINGS_NAMESPACE })
```

而在 0.2.2-rc.5 的 asar 里**全库搜 `settingsScope` 命中 0 次**。宿主这一代改用了 `configForms`：

```js
ctx.configForms.get('<loader-entry-id>')  // 返回 { getSnapshot, subscribe, set, mutate }
```

`dsh-image-gen` 的源码注释把这件事说得很清楚：

> The settings form reader is deliberately absent: DSH 0.1.7 serves it as `configForms` (keyed by the Loader entry id) while 0.1.5/0.1.6 expose `settingsScope` (keyed by the legacy namespace), so it is probed at runtime in `apply`. **A static inject of either name would park this fiber forever on hosts from the other generation — the issue #55 failure.**

所以正确写法是**不静态 inject 任何一个**，运行时探测：

```js
const inject = ["slots", "locale"];   // 不含 settingsScope，也不含 configForms

function degradedScope() {
  return {
    getSnapshot: () => ({ value: void 0, writable: false, status: "unavailable" }),
    subscribe: () => () => {},
    set: async () => false,
    mutate: async () => false,
  };
}

function probeScope(ctx) {
  const configForms = ctx.get("configForms");
  if (configForms !== void 0) {
    try {
      const form = configForms.get(NS);
      if (form !== void 0 && typeof form.getSnapshot === "function") return form;
    } catch {}
  }
  const legacy = configForms === void 0 ? ctx.get("settingsScope") : void 0;
  if (legacy !== void 0 && typeof legacy.bind === "function") {
    try { return legacy.bind({ namespace: NS }); } catch {}
  }
  return degradedScope();   // 探测不到也不抛错，让卡片静默隐藏
}

function apply(ctx) {
  const scope = probeScope(ctx);
  // ...
}
```

配 `degradedScope()` 的意义：卡片侧通常是 `snapshot.status !== "ready"` 就不渲染，给个降级对象能让它**安静地不显示**，而不是整个 fiber 崩掉。

### 改完怎么生效（关键）

`@deepseek-ai/dsh-client-modules` 的 README 写得很硬：

- `Initial publication and HMR derive per-plugin revisions from the entry's mtimeMs, ctimeMs, and size, without hashing artifact contents`
- `a reconciliation that finds the same manifest and bundle metadata publishes nothing and reads no bundle bytes`
- `A manifest edit alone is not observed — the Host reads a package manifest when its Loader entry starts or restarts`

**改文件本身不生效。** 必须让那个 Loader 条目重启：

```json
// 先拿到 exact entryId，不能只写包名
{ "action": "list_plugins", "limit": 100 }
// 找到 entryId，比如 include:some-plugin

{ "action": "set_plugin", "target": "include:some-plugin", "enabled": false }
{ "action": "set_plugin", "target": "include:some-plugin", "enabled": true }
```

`set_plugin` 的 `target` **必须传 exact entryId**，传包名会返回 `unknown-plugin`。返回 `{"changed":true,"application":"applied"}` 才算上。

### 想验证又验不了的时候

web 端点一律要页面的 launch token，`/api/client/modules`、`/api/health`、根页全 401，文案是 `dsh web authentication required`。`ego-browser` 打开 `127.0.0.1:<port>` 也是同一个 401。日志里的 `?token=` URL 属于**别的端口实例**，不能挪用。

所以：**改完只能说"补丁已落盘、条目已重启、但没有在浏览器侧确认"**。不要声称修好了。这种情况的正确收尾是告诉用户「刷新页面看红字还在不在；若还在就重启宿主」。

### Node 侧冒烟（可选，成本低）

想确认补丁没写坏，可以伪造 `window.__ModuleLoader__` 直接调 `apply`：

```js
// 核心思路
globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def; } } };
// 用假 react / react/jsx-runtime 满足 require，然后：
captured.exports.apply(fakeCtx);   // 不抛错即可
```

它能证明"补丁语法和直接调用没问题"，**不能**证明 fiber 在真实宿主里 ok。别把冒烟的通过当成修好。

### 什么情况下别修了

- 包的 `dsh.compatibility.dshReleases` 只声明了很老的版本（如只有 `0.1.5-rc.1`）
- npm 上 latest 就是这个坏版本，没有更新的
- 宿主这一代的服务名字全换了，等于整个插件要重写

这时候**卸载比修划算**，而且用户往往也这么说（"修不了就卸了吧"）。卸载见下文。

## 病二：版本不兼容（plugin-incompatible）

`plugin_health` 原文：

```
Plugin @linxin666/dsh-client-ui-skill-explorer@0.4.22 is incompatible with dsh 0.2.2-rc.5:
requirements {"@deepseek-ai/dsh":">=0.2.3-alpha.2"}.
Running it may cause crashes or data loss.
```

三条路，按优先级：

### 路 1：降级到兼容版本（首选）

先查宿主能到哪：

```powershell
npm view @deepseek-ai/dsh version
npm view @deepseek-ai/dsh dist-tags --json
# {"next":"0.2.2-rc.5","latest":"0.2.2-rc.5","alpha":"0.2.3-alpha.2"}
```

`alpha` 不算"能用"——如果插件要 `>=0.2.3-alpha.2` 而正式线还停在 `0.2.2-rc.5`，上 alpha 是拿整个宿主冒险，不划算。

再去插件的历史版本里找兼容的：

```powershell
npm view <pkg> versions --json | ConvertFrom-Json | Select-Object -Last 12
npm view <pkg>@<candidate> peerDependencies --json
```

实测：`@linxin666/dsh-client-ui-skill-explorer` 0.4.21 要求 `>=0.2.2-rc.3`（兼容 rc.5），0.4.22 要求 `>=0.2.3-alpha.2`（不兼容）。差一个小版本就是分水岭。

降级步骤（顺序不能反）：

```json
{ "action": "remove_bundle", "target": "@linxin666/dsh-client-ui-skill-explorer" }
{ "action": "install_bundle", "target": "@linxin666/dsh-client-ui-skill-explorer@0.4.21" }
```

直接 `install_bundle` 带低版本会返回 `{"code":"already-installed"}` —— **必须先 remove**。

`install_bundle` 成功后返回里带 `version` 和 `application:"applied"`，还会**自动把这个包写进 `dsh.profile.bundles`**。这点很重要：很多包之前只装在 `dependencies` 里没进 bundles，所以从来没加载过；走一遍 remove+install 才真正启用。

### 路 2：卸载（最干净）

```json
{ "action": "remove_bundle", "target": "<package-name>" }
// → {"stage":"remove","changed":true,"application":"applied","warnings":[],"packageResult":{"exitCode":0,...}}
```

它会跑 pnpm 把这个包从 `dependencies` 和 `bundles` 里摘掉，同时删 `node_modules` 里的目录。返回里的 `logPath` 指向 pnpm 原始日志，出问题看那里。

### 路 3：exact-version 豁免（不推荐）

```json
{ "action": "set_version_exemption", "target": "<pkg>@<version>", "runtimeVersion": "0.2.2-rc.5", "enabled": true }
```

这是"我知道不兼容，但我就是要跑"。插件要的是新 API，宿主没有，豁免只是让警告闭嘴，崩溃风险原样存在。**只在能用 alpha 试错的环境里开，且要跟用户确认过风险。**

## 病三：孤儿包 + 影子副本 + 别名 junction

这一组经常同时出现，是手工拷包、改名、删源头留下的烂摊子。

### 症状组合

`plugin_health` 报 `package-dir-broken: Package directory has no package.json: <name>`，或者同一个 warning 出现两三次（同一个包被扫到多份）。

### 排查：先数份数

```powershell
$nm = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules"
Get-ChildItem $nm -Directory -Force | Where-Object { $_.Name -like '*liquid*' } | ForEach-Object {
  [PSCustomObject]@{
    Dir      = $_.Name
    LinkType = $_.LinkType
    Target   = if ($_.Target) { ($_.Target -join ',') } else { '' }
    HasPkg   = Test-Path (Join-Path $_.FullName 'package.json')
    Files    = (Get-ChildItem $_.FullName -Recurse -File -Force -ErrorAction SilentlyContinue).Count
  }
} | Format-Table -AutoSize
```

**注意 `LinkType` 这一列**——如果它显示 `Junction`，这个目录里根本没有实体文件，`Files` 会是 0，`HasPkg` 会是 False。别把它当成"包没装好"，它是个链接。

### 判断多份是不是同一份

```powershell
# 硬链接看 inode
fsutil hardlink list $p1
# 内容是否一致看 SHA256
(Get-FileHash "$p1\cordis.patch.yml" -Algorithm SHA256).Hash
(Get-FileHash "$p2\cordis.patch.yml" -Algorithm SHA256).Hash
```

实测一组 4 份同名包的 `cordis.patch.yml` SHA256 全是同一个值，`ino` 相同 —— 是同一份内容的硬链接/多份拷贝。

### 判断它是不是孤儿

四处都要查，缺一处就可能删错：

```powershell
$profiles = 'desktop','web','bili-duty','dshnext','headless'
foreach ($p in $profiles) {
  $f = "$env:USERPROFILE\.dsh\profiles\$p\package.json"
  if (-not (Test-Path $f)) { continue }
  $raw = Get-Content $f -Raw
  "  $p : reference=$($raw -match [regex]::Escape('<package-name>'))"
}
# lockfile
Select-String -Path "$env:USERPROFILE\.dsh\profiles\desktop\pnpm-lock.yaml" -Pattern '<package-name>' -SimpleMatch
# patch
Select-String -Path "$env:USERPROFILE\.dsh\profiles\desktop\cordis.patch.yml" -Pattern '<package-name>' -SimpleMatch
```

全部 0 命中 + 不在 `bundles` 里 + 不在 `list_plugins` 里 = 孤儿。可以删。

### 删链接和删目录是两件事

**junction / symlink 必须用 `cmd /c rmdir`**，它只拆链接不动目标：

```powershell
cmd /c "rmdir `"$linkPath`""
# exit 0 表示成功；删完 Test-Path 应为 False
```

**不能用 `Remove-Item -Recurse`** —— 它会穿透链接把目标里的真实内容一起清掉。这个坑很难看回来。

实体目录才用 `Remove-Item -Recurse -Force`，并且删之前先备份：

```powershell
Copy-Item $srcPath $backupPath -Recurse -Force
```

### 判断 junction 是否断了：别用 Test-Path

**这是本节最容易踩的坑。** junction 的 `Target` 可能是相对路径：

```
@local\tech-stack-picker -> ..\..\..\..\plugins\tech-stack-picker
```

`Test-Path $_.Target` 会按**当前 PowerShell 工作目录**解析这个相对路径，于是好链接被报成断链。改用能实际枚举的判定：

```powershell
function Test-DirReachable($Path) {
  try { $null = [System.IO.Directory]::GetFileSystemEntries($Path); return $true }
  catch { return $false }
}
```

能枚举出条目（空目录也算可达）就是通。实务上这个判据纠回过一个假断链：同一个 desktop profile，两种判法一个报 1 个断链、一个报 0 个。

## 病四：残留备份文件（residue）

症状：`plugin_health` 报 `kind: "residue"`，路径形如

```
C:\Users\<user>\.dsh\profiles\<profile>\cordis.patch.yml.bak-plugin-20261124054239
```

这是插件管理器在做 patch 手术时留的现场备份。功能上无害，但会让体检一直报 warn。

处理：**移到隔离目录，不要删**——万一 patch 手术出过问题，这些是唯一能回滚的东西。

```powershell
$q = Join-Path $env:USERPROFILE "dsh-plugin-quarantine-$(Get-Date -Format yyyyMMdd)\<profile>"
New-Item -ItemType Directory -Force -Path $q | Out-Null
Get-ChildItem $profileDir -Filter '*.bak-plugin-*' -File | Move-Item -Destination $q
```

移完重跑 health，`residue` 应该清零，`scannedPlugins.total` 不变（它不是插件）。

## 病五：声明了但没装（bundle-missing）

```
kind: "bundle-missing"
Declared bundle is not installed: dshmarket
expected: ...\profiles\dshnext\node_modules\dshmarket\package.json
```

意思是 `dsh.profile.bundles` 里有这个名字，磁盘上没有包。

**别急着判断这是配置错误**——DSH 的基础包（`@deepseek-ai/dsh-base`、`dsh-web-app` 等）由宿主运行时从 asar 提供，本来就不会落在 `node_modules` 里。只有第三方包才需要真的装上。

判定办法：看 `node_modules` 里实际有什么，再对比 bundles：

```powershell
$b = (Get-Content "$p\package.json" -Raw | ConvertFrom-Json).dsh.profile.bundles
$b | ForEach-Object {
  $ok = Test-Path (Join-Path "$p\node_modules\$_" 'package.json')
  "{0,-45} {1}" -f $_, $(if ($ok) { 'OK' } else { 'MISS' })
}
```

实测 dshnext 的 10 项里 9 项 MISS，只有 `dsh-connect-workbuddy` 在盘上——那 9 个大部分是官方包，正常；真正要补的是第三方那个。

修复用 CLI（比 plugin_manager 更适合装缺的包）：

```powershell
dsh plugin --profile dshnext add dshmarket@1.84.1
# + dshmarket 1.84.1 / Packages: +4 / exit 0
```

`dsh plugin` 就是转发给 profile 目录里的 pnpm：

> `manage a profile's plugins by forwarding the remaining arguments to pnpm in the profile directory`

**版本怎么挑**：对齐其他 profile 里已经在跑的版本，不要直接 `@latest`。实测别的 profile 里是 `dshmarket 1.84.1`，npm latest 是 1.84.2 —— 选 1.84.1 才能和其他 profile 行为一致。

装完验证四处：`dependencies` 有它、`bundles` 还有它、磁盘有 `package.json`、版本号对。

## 病六：profile-drift（info，别修）

```
kind: "profile-drift"
```

意思是 desktop / web / bili-duty / headless 这些 profile 装的插件集不一样。**这是 profile 隔离的设计目的**，不是病。看到它不要动手，动手只会把隔离破坏掉。

## 工具速查

| 想干什么 | 用什么 | 注意 |
|---|---|---|
| 一次看全所有错误 | `plugin_health`（`json:true`） | 扫磁盘，含未启用的包 |
| 看某个 profile 装了什么 | `plugin_manager list_plugins` | 分 100/页，要翻页；这是 loader 真值 |
| 看可装卸的 bundle 清单 | `plugin_manager list_bundles` | 返回里带 `rows[].entryId`，重启条目要用 |
| 装 / 卸 / 重启条目 | `plugin_manager install_bundle` / `remove_bundle` / `set_plugin` | `set_plugin` 的 target 必须是 exact `entryId` |
| 装缺的包 | `dsh plugin --profile <p> add <pkg>@<ver>` | 转发 pnpm，能用版本号 |
| 版本豁免 | `plugin_manager set_version_exemption` | 有崩溃风险 |
| 只读体检所有 profile | 本技能 `scripts/scan-profiles.ps1` | 不改任何东西 |

## 陷阱清单

1. **`plugin_health` 的 warning ≠ 功能坏了。** 它扫磁盘。先确认包在不在 loader 里，再决定要不要动手。
2. **`install_bundle` 带版本装不了。** 会返回 `already-installed`，必须先 `remove_bundle`。
3. **`set_plugin` 要 exact entryId。** 传包名 → `unknown-plugin`。entryId 形如 `include:skills-anywhere`。
4. **改 `client.js` 不重启条目等于没改。** 修订号靠 mtime/ctime/size 算，但 combo body 首次 GET 后缓存，必须 disable→enable 或重启宿主。
5. **`Test-Path $_.Target` 会把相对路径 junction 误报成断链。** 用 `GetFileSystemEntries` 枚举判定。
6. **`Remove-Item -Recurse` 会穿透 junction 删掉目标内容。** 链接一律 `cmd /c rmdir`。
7. **删源头目录会连累所有指向它的别名。** 删一个实体目录后，所有指向它的 junction 立刻变断链，且这些断链分布在**多个 profile** 里，要一个个扫。
8. **同一个包可能有三四份。** 一份实体在 `~/.dsh/plugins`，若干份硬链接在 profile 的 `node_modules`，还有别名 junction（如 `dsh-theme` 指向 liquid-glass）。删之前用 inode / SHA256 确认同源。
9. **web 侧没法用 curl 验。** 全端点 401，要页面 launch token。日志里的 `?token=` 是别的实例的，别挪用。改完如实说"没在浏览器侧确认"。
10. **`dsh.profile.bundles` 是数组。** 不是对象，别用 `$pkg.dsh.profile.bundles['x']`。
11. **装了但没进 bundles = 从来没加载过。** 这种包报的 warning 清掉之后，用户感觉不到任何功能变化。别把它说成"修好了某个功能"。
12. **别为了消警告上 alpha 宿主。** 插件要 `>=0.2.3-alpha.2` 而正式线在 rc.5 时，降插件而不是升宿主。

## 验收清单

修完之后逐条过，全部打勾才算完：

- [ ] `plugin_health` 的 `summary.error` 为 0
- [ ] `summary.warn` 为 0，或剩下的每条都有明确的"不修理由"
- [ ] `summary.autoFixable` 为 0（还有可自动修的就说明有活没干）
- [ ] `incompatiblePlugins` 为空
- [ ] 剩的 info 全部是 `profile-drift`（设计如此，不用管）
- [ ] `scannedPlugins.total` 的增减与你的动作一致（删一个包应该少一个）
- [ ] 本技能 `scan-profiles.ps1` 输出 `problem signals: 0`
- [ ] 每个被删的包，四处引用（deps / bundles / patch / lockfile）都是 0 命中
- [ ] 备份或隔离区路径已记下并告知用户
- [ ] 没重启宿主的，明确告诉用户「刷新页面生效」
- [ ] 没能在浏览器侧验证的，如实说没验证，不说"修好了"

## 附带：只读体检脚本

`scripts/scan-profiles.ps1` 一次扫全部 profile，查断链 junction / 残留备份 / 缺包 / 影子副本四类，不改任何东西。

```powershell
pwsh -File "$env:USERPROFILE\.dsh\skills\dsh-plugin-diagnosis\scripts\scan-profiles.ps1"
```

## 收尾：报告怎么写

给用户的报告要包含：**改了什么**（文件/包/版本的确切前后值）、**为什么这么改**（根因一句话）、**怎么验证**（命令 + 结果）、**没做到什么**（验证不了的那部分如实说）、**回滚怎么做**（备份在哪）。

别写"已修复"就完事——插件问题的特点就是"看起来好了"，而真正的验证往往得用户自己刷新页面才知道。
