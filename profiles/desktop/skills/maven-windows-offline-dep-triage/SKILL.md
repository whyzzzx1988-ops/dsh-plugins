---
name: maven-windows-offline-dep-triage
version: 1.0.0
description: Windows 上 Maven 多模块仓新增模块后的依赖解析排障与编译验证流程，当编译报 dependency version is missing、私服 Connection refused、本地仓库只有 .lastUpdated 空壳、或需要 mvn -o 离线编译跑绿时使用。
whenToUse: 触发词包括「编译报缺 version」「私服连不上」「okhttp/hutool 拉不下来」「.lastUpdated」「离线编译」「-rf 续编」「本地仓库核验」。不覆盖通用调试顺序（用 m-dev）与提交前 lint/单测/前端构建收口（用 ruoyi-local-verify-doc-closure）。
scope: Maven 多模块仓的依赖解析排障与编译验证；不包含业务代码修复、单元测试、打包发布。
out-of-scope: 改父 pom 公共依赖管理；修改私服/Nexus 服务端配置；依赖降级引入的业务行为回归。
---

# Maven Windows 多模块依赖排障与离线编译验证

核心纪律：**先读报错原文分类根因，再扫实际生效的本地仓库核验版本真伪，最后用一次完整 clean compile 拿干净证据**。不凭猜测改 pom，不拿分段续编结果当完成。

## Steps

1. **定位 JDK 与 Maven**。`java`/`mvn` 不在 PATH 时不要猜，先探安装目录：
   ```powershell
   Get-ChildItem "D:\Program Files\Java" -Directory -ErrorAction SilentlyContinue
   Get-ChildItem "D:\maven" -Directory -ErrorAction SilentlyContinue
   ```
   然后用绝对路径显式注入环境并验证版本：
   ```powershell
   $env:JAVA_HOME = "<JDK安装目录>"
   & "$env:JAVA_HOME\bin\java.exe" -version
   & "<Maven安装目录>\bin\mvn.cmd" -version
   ```
   核对 JDK 大版本与项目根 pom 的 `<java.version>` 匹配（如 java.version=11 配 JDK 11），再确认 `mvn -version` 显示的 Java version 与之一致。同时读 `%USERPROFILE%\.m2\settings.xml` 的 `<localRepository>`——真实本地仓库可能不是默认 `~/.m2/repository`。

2. **跑编译并读报错原文**。全量编译失败时截取错误块（`mvn clean compile -P<profile> 2>&1 | Select-Object -Last 60`），把根因分成三类，分别走第 3/4/7 步：
   - `'dependencies.dependency.version' for <g>:<a>:jar is missing` → 依赖版本声明缺失（第 3 步）
   - `Connect to <私服地址> failed: Connection refused` / `Could not transfer artifact ... from/to <repo>` → 依赖拉取失败（第 4 步）
   - `COMPILATION ERROR` + 源码位置 → 编译错误，属业务代码问题，不在本技能范围

3. **缺版本声明：先查父 pom 管辖范围，再照邻居写**。对报错的 `groupId:artifactId`：
   ```powershell
   Select-String -Path "<根>\pom.xml" -Pattern "<artifactId>" -Context 2,2
   ```
   确认它在父 pom 的 `dependencyManagement` 或某个 BOM（如 `hutool-bom`）的管辖范围。**BOM 常只管细分模块，不管聚合包**——例如 hutool-bom 管住 hutool-crypto/http 等子模块，但 `hutool-all` 聚合包不在其中；fastjson 这类则通常在父 pom 有显式 dependencyManagement。然后 grep 一个能编译过的邻居模块，照它的写法补版本（BOM 管住的不写 version，没管住的显式写 `${<属性>}`，属性必须已存在于父 pom `<properties>`，不新增、不猜版本）。改完重编验证。

4. **拉取失败：扫实际生效的本地仓库，用文件齐全度判定版本真伪**。对报错的依赖，列出真实 localRepository 对应目录下的所有版本：
   ```powershell
   Get-ChildItem "<localRepository>\<groupId路径>\<artifactId>" -Directory | Select-Object -ExpandProperty Name
   ```
   对目标版本列文件清单：
   ```powershell
   Get-ChildItem "<localRepository>\<groupId路径>\<artifactId>\<version>" | Select-Object Name,Length
   ```
   判定规则：**只有 jar + pom + 各自 .sha1 四件齐全才算可用**；目录里只有 `*.pom.lastUpdated` 或 `*.jar.lastUpdated` 是上次拉取失败的标记（空壳），不是真包。注意别把其他仓库（如默认 `~/.m2/repository`）的缓存当成事实——settings.xml 指到哪个目录就核哪个。

5. **选完整缓存的替代版本，子 pom 显式覆盖**。在第 4 步列出的版本里挑最接近父 pom 仲裁版本且四件齐全的替代版本；同时在子模块 pom 的 `<dependency>` 上显式写 `<version>`，利用子 pom 声明优先覆盖父 pom 的 dependencyManagement 仲裁。**不动父 pom 的公共配置**——父 pom 是全仓共享的，改动影响所有模块。若临时版本仍缺，同法验证下一个候选版本。改完可先用 `mvn -o -pl <子模块A>,<子模块B> compile` 快速验证新模块。若某模块依赖了新模块，reactor 顺序由 `-pl` 配合 `-am` 或直接靠 `-rf` 处理（见第 6 步）。

6. **私服不通走离线模式，分段续编定位**。私服没起、线上拉不动时，加 `-o` 强制 Maven 只读本地缓存：
   ```powershell
   mvn -o clean compile -P<profile>
   ```
   大仓全量慢时，在失败模块处用 `-rf` 从该模块续编（前提是前面的模块产物已在本轮或上轮构建成功）：
   ```powershell
   mvn -o compile -P<profile> -rf <失败模块目录名>
   ```
   分段续编只用于快速收敛，不算完成（见第 7 步）。注意离线模式下父 pom 仲裁指向空壳版本仍会出 `The POM for ... is missing` WARNING——只要该 artifact 未被实际模块依赖即可继续，若有模块依赖它就会失败，回到第 5 步覆盖。

7. **最后跑一次完整全量编译拿干净证据**。所有报错闭环后，从头执行一次完整的：
   ```powershell
   mvn -o clean compile -P<profile> 2>&1 | Select-Object -Last 60
   ```
   确认输出 `BUILD SUCCESS` 且所有模块（含新增模块）都出现在 Reactor Build Order 并 SUCCESS。**不拿 `-rf` 分段结果当交付**。另跑 `git status` 核对改动只落在预期文件（新增模块 + 各自子 pom），无夹带。

## Pitfalls

- **`java`/`mvn` 不在 PATH 直接开编**：报错会误导成环境全坏。先按安装目录定位并用绝对路径注入 JAVA_HOME/PATH，确认版本匹配项目 `<java.version>` 再编。
- **把「版本目录存在」当「包可用」**：目录里只有 `.lastUpdated` 文件是上次拉取失败的标记（空壳），离线编译照样失败。判定只认 jar+pom+sha1 四件齐全，且必须在 settings.xml 指定的真实 localRepository 里核验。
- **假设父 pom 管了所有版本**：BOM 常只管细分模块不管聚合包（如 hutool-bom 不含 hutool-all），dependencyManagement 也有遗漏。先 grep 父 pom 确认管辖范围，再照邻居模块的写法补，不猜版本。
- **改父 pom 求省事**：为单模块兼容性改父 pom 公共依赖管理会把版本变化扩散到全仓。替代版本一律在子模块 pom 显式声明覆盖。
- **拿 -rf 分段 SUCCESS 当完成**：分段只证明从断点往后能编，不证明全链路干净。必须最后从头跑一次完整 `mvn -o clean compile`，拿到全模块 BUILD SUCCESS 才算交付。
- **三种失败混为一种**：缺 version、私服 Connection refused、源码编译错误是三类根因，处理路径完全不同；先读报错原文分类，不要连续失败后开始凭感觉乱改。

## Verification

1. `mvn -o clean compile -P<profile>` 从根 pom 完整跑完，输出末尾 `BUILD SUCCESS`，Reactor Summary 中全部模块（含新增模块）为 SUCCESS。
2. 新增模块的 `target\classes` 下有编译产物（`.class` 文件数与源文件数一致）。
3. `git status` 显示改动仅限新增模块目录及其子 pom（父 pom 无 diff）。
4. 换一个干净 shell 重跑第 1 条，结果一致（环境注入写进了命令本身，不依赖会话状态）。
