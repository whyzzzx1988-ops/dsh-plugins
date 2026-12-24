<#
  scan-profiles.ps1 — DSH profile 插件体检（只读，不改任何东西）

  用法：
    pwsh -File scan-profiles.ps1                       # 扫全部 profile
    pwsh -File scan-profiles.ps1 -Profiles desktop,web  # 只扫指定几个

  查四类问题：
    1. 断链 junction / symlink —— node_modules 里指向已不存在目录的链接
    2. 残留备份文件 —— cordis.patch.yml.bak-plugin-<时间戳>
    3. 声明了但没装的 bundle —— package.json 的 dsh.profile.bundles 有条目，磁盘没有包
    4. 装错地方的包 —— node_modules 顶层目录名与 package.json 里 name 字段不一致

  设计要点（都是踩过的坑）：
    - 判断链接是否可达 **不能用 Test-Path $_.Target**：junction 的 Target 可能是
      相对路径（如 ..\..\..\..\plugins\tech-stack-picker），Test-Path 会按当前工作
      目录解析，报出根本不存在的"断链"。这里改用 .NET 枚举目标目录，能枚举即可达。
    - 有些 profile 根本没有 node_modules 目录（纯 package.json），这不是错误。
#>

[CmdletBinding()]
param(
  [string[]]$Profiles
)

$ErrorActionPreference = 'Continue'
$root = Join-Path $env:USERPROFILE '.dsh\profiles'

if (-not (Test-Path $root)) {
  Write-Output "FATAL: profiles root not found: $root"
  exit 1
}

if (-not $Profiles -or $Profiles.Count -eq 0) {
  # profiles 根目录下可能有 node_modules / cache 这类非 profile 目录，必须排除，
  # 否则会被当成一个"缺 package.json 的 profile"报出来。
  $skip = @('node_modules', 'cache', '.plugin-manager', '.dsh-market')
  $Profiles = Get-ChildItem $root -Directory |
    Where-Object { $_.Name -notin $skip -and -not $_.Name.StartsWith('.') } |
    Select-Object -ExpandProperty Name
}

function Test-DirReachable {
  param([string]$Path)
  if (-not $Path) { return $false }
  # 目录存在且能枚举出条目（空目录也算可达）才算通
  try {
    $null = [System.IO.Directory]::GetFileSystemEntries($Path)
    return $true
  } catch {
    return $false
  }
}

function Get-RealTarget {
  param($Item)
  # junction 的 Target 数组可能带 \\?\ 前缀，去掉便于打印
  $t = $Item.Target
  if ($null -eq $t) { return '' }
  if ($t -is [array]) { $t = $t[0] }
  return ([string]$t) -replace '^\\\\\?\\', ''
}

$totalProblems = 0

foreach ($p in $Profiles) {
  $pdir = Join-Path $root $p
  if (-not (Test-Path $pdir)) {
    Write-Output "=== $p === (MISSING PROFILE DIR)"
    continue
  }

  Write-Output "=== $p ==="

  $pkgPath = Join-Path $pdir 'package.json'
  $bundles = @()
  $deps = @()
  if (Test-Path $pkgPath) {
    try {
      $pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json
      if ($pkg.dsh -and $pkg.dsh.profile -and $pkg.dsh.profile.bundles) {
        $bundles = @($pkg.dsh.profile.bundles)
      }
      if ($pkg.dependencies) { $deps = @($pkg.dependencies.PSObject.Properties.Name) }
      if ($pkg.devDependencies) { $deps += @($pkg.devDependencies.PSObject.Properties.Name) }
      Write-Output "  package.json: bundles=$($bundles.Count) deps=$($deps.Count)"
    } catch {
      Write-Output "  package.json: PARSE ERROR - $($_.Exception.Message)"
      $totalProblems++
    }
  } else {
    Write-Output "  package.json: MISSING"
  }

  $nm = Join-Path $pdir 'node_modules'
  if (-not (Test-Path $nm)) {
    Write-Output "  node_modules: ABSENT (not an error for a profile that only declares bundles)"
  } else {
    # ---- 1. 链接（含 junction / symlink），含 scoped 包的第二层 ----
    $links = @()
    $top = Get-ChildItem $nm -Force -ErrorAction SilentlyContinue
    foreach ($it in $top) {
      if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { $links += $it }
      elseif ($it.Name -like '@*' -and $it.PSIsContainer) {
        foreach ($sub in (Get-ChildItem $it.FullName -Force -ErrorAction SilentlyContinue)) {
          if ($sub.Attributes -band [IO.FileAttributes]::ReparsePoint) { $links += $sub }
        }
      }
    }

    $broken = @()
    foreach ($l in $links) {
      $tgt = Get-RealTarget $l
      if (-not (Test-DirReachable $l.FullName)) {
        $broken += $l
        $rel = $l.FullName.Substring($nm.Length).TrimStart('\')
        Write-Output "  BROKEN LINK: $rel -> $tgt"
        # 顺手看目标目录是不是被整包删掉了（液体玻璃那次就是这么连带出来的）
        $resolved = $tgt
        if ($tgt -and -not [System.IO.Path]::IsPathRooted($tgt)) {
          $resolved = Join-Path (Split-Path $l.FullName) $tgt
        }
        Write-Output "         target exists: $(Test-Path $resolved -ErrorAction SilentlyContinue)"
        $totalProblems++
      }
    }
    if ($broken.Count -eq 0) {
      Write-Output "  links: $($links.Count) broken: 0"
    } else {
      Write-Output "  links: $($links.Count) broken: $($broken.Count)"
    }

    # ---- 4. 顶层目录名与 package.json name 不一致（多份影子副本的典型症状）----
    # 链接要跳过：别名 junction（如 stream-market -> dsh-stream-market）名字本来就不一样，
    # 那是人有意的别名，不是装错了地方。
    foreach ($it in $top) {
      if ($it.Name -like '@*' -or $it.Name -eq '.bin' -or $it.Name -eq '.pnpm') { continue }
      if (-not $it.PSIsContainer) { continue }
      if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
      $ij = Join-Path $it.FullName 'package.json'
      if (-not (Test-Path $ij)) { continue }
      try {
        $inner = Get-Content $ij -Raw | ConvertFrom-Json
        $innerName = [string]$inner.name
        if ($innerName -and $innerName -ne $it.Name) {
          Write-Output "  NAME MISMATCH: dir '$($it.Name)' contains package '$innerName' v$($inner.version)"
          $totalProblems++
        }
      } catch { }
    }

    # 扫描 node_modules 时只认确有 package.json 的目录，别把裸文件夹当问题
  }

  # ---- 3. 声明的 bundle 是否真的装了（基础包由 asar 提供，不算缺失）----
  $asarProvided = @(
    '@deepseek-ai/dsh-base', 'dsh-web-app',
    '@deepseek-ai/dsh-client-ui-chat', '@deepseek-ai/dsh-client-ui-settings'
  )
  $missing = @()
  foreach ($b in $bundles) {
    if ($asarProvided -contains $b) { continue }
    if ($b.StartsWith('@deepseek-ai/')) { continue }  # 官方包优先由宿主提供，缺了多半是正常
    $candidate = Join-Path $nm $b
    if (-not (Test-Path (Join-Path $candidate 'package.json'))) {
      $missing += $b
    }
  }
  if ($missing.Count -gt 0) {
    Write-Output "  MISSING BUNDLES (declared, not on disk): $($missing -join ', ')"
    Write-Output "         fix: dsh plugin --profile $p add <name>@<version>"
    $totalProblems += $missing.Count
  } else {
    Write-Output "  declared bundles on disk: OK"
  }

  # ---- 2. 残留备份文件 ----
  $residue = Get-ChildItem $pdir -Filter '*.bak-plugin-*' -File -ErrorAction SilentlyContinue
  if ($residue) {
    Write-Output "  RESIDUE FILES: $($residue.Count)"
    foreach ($r in $residue) {
      Write-Output "         $($r.Name)  ($($r.Length) bytes)"
    }
    Write-Output "         fix: move them to a quarantine folder, do not delete"
    $totalProblems += $residue.Count
  } else {
    Write-Output "  residue files: 0"
  }
  Write-Output ""
}

# ---- 全局：.dsh\plugins 下的本地插件目录是否都像插件 ----
$pluginRoot = Join-Path $env:USERPROFILE '.dsh\plugins'
if (Test-Path $pluginRoot) {
  Write-Output "=== $pluginRoot (local plugin sources) ==="
  $dirs = Get-ChildItem $pluginRoot -Directory -Force -ErrorAction SilentlyContinue
  foreach ($d in $dirs) {
    # scoped 目录（@scope）要下钻一层
    if ($d.Name -like '@*') {
      foreach ($sub in (Get-ChildItem $d.FullName -Directory -Force -ErrorAction SilentlyContinue)) {
        $has = Test-Path (Join-Path $sub.FullName 'package.json')
        if (-not $has) {
          $n = (Get-ChildItem $sub.FullName -Force -ErrorAction SilentlyContinue).Count
          Write-Output "  $($d.Name)\$($sub.Name): NO package.json ($n entries) - data dir, not a plugin"
        }
      }
    } else {
      $has = Test-Path (Join-Path $d.FullName 'package.json')
      if (-not $has) {
        $n = (Get-ChildItem $d.FullName -Force -ErrorAction SilentlyContinue).Count
        Write-Output "  $($d.Name): NO package.json ($n entries) - probably a data directory"
      }
    }
  }
  Write-Output ""
}

Write-Output "----"
Write-Output "problem signals: $totalProblems"
Write-Output "note: this script is read-only. Fixes are described in SKILL.md."
