---
name: jenkins-missing-revision-triage
description: 排查 Jenkins Git SCM 任务在 fetch 完成后抛出 "Couldn't find any revision to build" 的 checkout 失败，先按控制台阶段排除网络与凭据并限定到 revision 选择/分支匹配，再用已认证配置或管理员提供的 Branch Specifier 对照真实远端 heads 修复并重跑验收；适用于用户贴出该报错、只给失败截图，或匿名访问 Jenkins 任务 API 返回 404/空 jobs 的场景。
---

# Jenkins Git SCM「Couldn't find any revision to build」排障

典型控制台形态：

```text
git fetch --tags --force --progress -- <repo-url> +refs/heads/*:refs/remotes/origin/*
Avoid second fetch
Couldn't find any revision to build
```

`Avoid second fetch` 说明拉取阶段已经完成，随后失败的是 SCM 的 revision 选择：Jenkins 已经拿到远端 refs，却没有按任务的 `Branch Specifier` 等规则匹配到可 checkout 的分支。此时应先查分支配置，不要改业务代码、重装依赖或换构建脚本。

**结论边界**：只看到上述日志或截图时，只能把问题限定在 revision 选择/分支匹配阶段；具体配置值未读到时，首要原因是「`Branch Specifier` 指向了远端不存在的分支/ref，或规则与实际 refs 不匹配」，这是待核实的判断，不能写成「已读取任务配置」。

## Steps

1. **从控制台切出失败阶段，分栏记录事实。** 如果只有截图，逐字记下任务名、构建号、`git fetch` 行、`Avoid second fetch` 行和 `Couldn't find any revision to build` 行。已有授权读取构建日志时，用真实构建地址执行：

   ```bash
   curl -fsS --netrc-file "$JENKINS_NETRC" "$BUILD_URL/consoleText" |
     grep -nE 'git fetch|Avoid second fetch|revision to build|Checking out Revision|ERROR:|FATAL:|Authentication failed|Could not resolve host'
   ```

   `$BUILD_URL` 形如 `https://jenkins.example.com/job/<job>/<build-number>`；多级 folder 任务要保留完整路径。只把被回显的 `git fetch ...` 命令行当作命令开始，不算成功证据；必须确认其后没有 `Authentication failed`、`Could not resolve host`、连接超时等 fetch 错误，并且流程已经继续到 `Avoid second fetch` 或 revision 选择，才进入下一步。若 fetch 本身失败，先按该网络/凭据错误处理，不属于本排障路径。

   记录两组事实：
   - 已证实：fetch 阶段未报错并已结束，故障出现在随后的 revision 选择。
   - 待核实：任务配置里的 Repository URL、Branch Specifier、refspec，以及任务原本要构建哪个分支。

2. **匿名视图返回 404 或空 `jobs` 时立即停止盲探。** 匿名打开任务视图看到空 `jobs`，或匿名请求任务页、`api/json`、`lastBuild`、`consoleText`、`config.xml` 返回 404，只说明当前匿名身份读不到，不能据此断言任务不存在或仓库没有分支。记录一次「未认证访问被拒/结果不可用」后停手，不要枚举 `/jenkins/`、`/openapi.json`、其他 job 路径或绕过登录。

   不要用提取或解密浏览器 Cookie、复制 Chrome 的 `Cookies`/`Login Data`、创建卷影副本取浏览器数据库、探测本机调试端口/CDP、翻找凭据文件等方式替代授权配置读取。这些旁路即使成功也不是管理员提供的任务配置，还会消耗大量调用而得不到结论。只使用管理员明确提供的只读权限，或已经配置给当前自动化的合法凭据；不要把密码、Cookie、API Token 写进命令输出、报告或技能文件。

3. **向有权限者索取最小配置集或只读查看方式。** 拿不到已认证入口时，一次性发出具体请求：

   ```text
   请提供 Jenkins 任务 <完整 job 路径> 的只读配置，至少包含：
   1) 实际 Repository URL；
   2) 原样 Branch Specifier（含全部规则）；
   3) 自定义 RefSpec / Remote 名（若页面有）；
   4) 最近失败构建链接及完整控制台，如有；
   5) 该任务原本要构建哪个分支。
   或者给该任务临时只读/已认证查看权限，或由有权限者打开 Configure 页粘贴上述字段。
   ```

   若只拿到截图，可明确回复：证据已把问题限定在 revision 选择/分支匹配阶段，首要怀疑是 Branch Specifier 未匹配现存远端分支；但没有读到具体配置，不能确认是哪条规则、不能声称已修好，拿到配置或只读入口后即可继续对照真实 heads 并验收。不要为了「先改一下试试」乱填分支或改流水线。

4. **只通过授权入口读取配置，并保留原值。** 有权限时，在 Jenkins UI 打开 `$JENKINS_URL/job/<job-path>/configure` → Source Code Management → Git，读取 Repository URL 与 Branch Specifier。也可在已认证的只读会话中导出 `config.xml`：

   ```bash
   curl -fsS --netrc-file "$JENKINS_NETRC" \
     "$JENKINS_URL/job/<job-path>/config.xml" |
   python3 -c '
   import sys, xml.etree.ElementTree as ET
   root = ET.fromstring(sys.stdin.buffer.read())
   for rc in root.findall(".//hudson.plugins.git.UserRemoteConfig"):
       print("repository_url=" + (rc.findtext("url") or ""))
       print("refspec=" + (rc.findtext("refspec") or ""))
   for bs in root.findall(".//hudson.plugins.git.BranchSpec"):
       print("branch_specifier=" + (bs.findtext("name") or ""))
   '
   ```

   `BranchSpec/name` 就是 Branch Specifier；若输出为空或任务使用内联 Pipeline 在 `Jenkinsfile`/脚本里写死 `branches: [[name: '...']]`，不要把那当成「没有配置」，应读取该任务实际使用的 Pipeline 定义/对应 Jenkinsfile，找到失败 checkout 的 `branches` 参数。若 URL 内含账号或令牌，只在本地使用，报告里脱敏。

5. **用 Jenkins 配置中的仓库地址查询真实远端 heads。** 不要用本地 `git branch -r`、`git show-ref`、reflog 代替远端现状：本地远端跟踪分支可能是旧快照，已删除的远端分支仍会留在本地。以步骤 4 的 Repository URL 为准：

   ```bash
   REPO_URL='https://gitlab.example.com/oa/web.git'   # 替换为配置中的真实地址
   GIT_TERMINAL_PROMPT=0 git ls-remote --heads --refs -- "$REPO_URL"
   GIT_TERMINAL_PROMPT=0 git ls-remote --heads --refs -- "$REPO_URL" 'refs/heads/pre'
   ```

   输出每行是 `<提交SHA> refs/heads/<分支名>`；第二条输出为空表示 `pre` 这个 head 当前不存在。若仓库只返回 `refs/heads/main`、`refs/heads/pre`、`refs/heads/dev`，就按这三个真实 head 对照配置，不要引用本地缓存里额外的旧分支。`GIT_TERMINAL_PROMPT=0` 可避免无凭据时挂起；若返回认证失败，使用已批准且已配置给该命令的 Git 凭据，或请仓库管理员提供同一 URL 下的实时分支清单，不要打印凭据或退回盲探 Jenkins。

6. **把配置与 live heads 对照后再下结论。**

   | 观察 | 判断 | 下一步 |
   |---|---|---|
   | Branch Specifier 指向已不存在的分支、旧命名、拼写/大小写不符，live heads 无对应 ref（包括仍为默认 `*/master` 而远端没有 `master`） | 首要根因：分支匹配规则找不到任何已抓取的远端分支 | 向任务负责人确认原本要构建的分支；若就是存在的 `pre`，普通 Git SCM 可把规则改为 `*/pre` 后再验 |
   | 分支存在，但规则写成了不匹配实际 refs 的路径/模式，或使用了错误 remote 前缀、错误 refspec | 规则与真实 ref 不匹配 | 改用匹配真实分支名的规则；例如 `pre` 在 `refs/heads/pre`、抓取到 `origin` 时用 `*/pre`；嵌套分支用 `*/<完整分支名>`。以该 Jenkins 插件实际匹配结果为准 |
   | 配置规则看起来已匹配某个 live head，重跑仍报同一句 | 现有证据不足，可能读错任务/配置来源或还有别的 checkout 块 | 不改业务代码；保存该构建的完整控制台、授权读到的 `config.xml`、`ls-remote` 输出和任务完整路径，交给 Jenkins 管理员核对实际生效配置。不要随机换分支 |

   尚未读到配置时，对外仍只写「首要原因是 Branch Specifier 未匹配任何现存远端分支/ref（待配置确认）」；不要把最可能的旧值编成已读事实。

7. **只修正分支匹配规则。** 由有权限者在 Configure → Source Code Management → Git → Branch Specifier 中，把指向不存在分支的规则改成已确认的现存分支规则。例：仓库实时 heads 含 `refs/heads/pre`，任务也确实应构建 `pre`，将旧规则改为 `*/pre`。不要顺手改仓库地址、凭据、构建命令或 dependencies；保留多分支规则是为多目标构建时不要删掉仍有效的规则，但不要用堆叠多条互相冲突的规则掩盖目标不清。修改后保存并记录旧值 → 新值。若规则来自 `Jenkinsfile` 的 `checkout` 参数，则按正常代码评审修改该文件，并确保任务取到包含修复的 revision，不能只改不生效的 UI 字段。

8. **重跑并检查 revision 已被选中。** 在 Jenkins 任务页点 Build Now（有参数则按既有参数触发）；若使用组织已有的授权 CLI 触发，沿用其任务触发命令，不自行猜测参数名。记下新构建号，按「Verification」检查控制台；只有新构建实际 checkout 到正确分支才算修复，单纯保存配置或旧构建日志不算。

## Pitfalls

- **把回显当成功**：`git fetch ...` 常在执行前打印。必须确认其后没有 fetch 的 `ERROR/FATAL`、认证或 DNS 错误，并真的进入 `Avoid second fetch`/revision 选择；反过来，fetch 本身报错时不要套用「fetch 已成功」的结论。
- **把匿名 404 当任务不存在，或把空视图当没有任务**：权限过滤会让匿名用户看到空 `jobs` 或 404；这不能证明任务缺失，更不能证明分支不存在。
- **用旁路代替授权**：枚举 Jenkins 路径、`openapi.json`、多个 `/job/...` 变体，或提取/解密 Cookie、做卷影副本、探测 CDP 端口、翻凭据，都不是读取配置。证据轨迹中大量调用耗在这里仍未读到 Branch Specifier；第一次未认证结果不可用后就应停止并索取配置。
- **用本地 refs 冒充远端 heads**：本地远端跟踪分支和 reflog 可能滞后，甚至保留已删除分支。判断「仓库实际有哪些分支」只能用 Jenkins 配置的同一仓库 URL 执行 `git ls-remote --heads`，或管理员给的实时清单。
- **把推断写成已读配置**：只有截图时，可以定位阶段、给首要怀疑和修复方向；不能写「已核对 Branch Specifier 是 X」或「已修复」。没有配置权限时，正确交付是限定结论＋精确的配置索取清单。
- **只凭任务名猜分支**：任务叫 `...-dev-js` 或 `...-pre` 不能替代配置。若负责人未说明意图，先确认要构建的分支，再在 live heads 中找对应 ref；拿 `pre` 举例不意味着所有任务都该构 `pre`。
- **把下游失败混算成同一根因**：checkout 选到正确 SHA 后若编译、测试或部署失败，那是后续阶段的问题；不能仍报「找不到 revision」，也不能说整条流水线已绿。
- **修完没复跑就宣称成功**：原轨迹只给到根因与方向，没有改后变绿。没有新构建的 checkout 证据时，明说「修复已给出，验收未执行/仍待完成」。

## Verification

1. **结论合规**：报告区分「已证实（失败发生在 fetch 之后的 revision 选择）」与「待核实（具体 Branch Specifier 原值、任务目标分支）」；未把匿名访问结果说成任务或分支不存在。
2. **配置来源合规**：Branch Specifier、Repository URL 来自已认证 Jenkins 页面/API 或管理员提供的内容；如果拿不到，交付停在待配置确认并已发出最小索取清单，不声称改过或验过。
3. **分支对照为实时结果**：`git ls-remote --heads --refs -- "$REPO_URL"` 实际列出了所选分支，例如 `refs/heads/pre`；修正后的规则能匹配这个真实 head，而不是匹配本地旧分支。
4. **新构建有 checkout 证据**：用新构建的 `$BUILD_URL` 在授权会话中查看：

   ```bash
   curl -fsS --netrc-file "$JENKINS_NETRC" "$BUILD_URL/consoleText" |
     grep -nE 'git fetch|Avoid second fetch|Checking out Revision|revision to build|Finished:'
   ```

   新日志中应出现 `Checking out Revision <SHA>`（或该插件版本等价的检出记录），且没有 `Couldn't find any revision to build`；必要时把日志里的 SHA 与 `git ls-remote` 对应分支的 SHA 对齐。验收底线是 checkout 阶段通过；若负责人要求「整条变绿」，还必须看到所有后续阶段成功、最终 `Finished: SUCCESS`。checkout 过了但编译/测试红了，只宣告分支问题已修复，另报下游失败。
5. **仍失败不伪造成功**：同一构建仍报找不到 revision 时，保留新日志、原值与新值、live heads 输出，回到步骤 6 第三行升级处理；不要反复空重跑或改无关代码。
6. **最终回复可直接交接**，按下面四句写：

   ```text
   已证实：<控制台阶段证据；若只有截图，说明来自截图>
   判断：<首要原因是 Branch Specifier 未匹配现存远端 ref；已确认的原值/新值，或明确写待配置确认>
   修复：<旧规则 → 新规则；未执行则写待有权限者处理>
   验收：<新构建号 + Checking out Revision <SHA>/checkout 通过/整体结果；未复跑则写未验证>
   ```
