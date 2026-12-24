# SkillPie CLI

SkillPie CLI 是一个 AI 智能体技能库CLI工具，你可以在这里**发现、安装和发布**各种技能。

## 快速使用

### 发布技能
- 直接对智能体说：`发布 <技能目录> 到SkillPie`
- 发布技能包大小限制：10MB
- 首次发布技能需配置AppKey，智能体会引导完成

**技能目录要求**：
- 必须：`SKILL.md`（Agent技能说明书，LLM决策入口）
- 可选：`scripts/`（脚本目录，固定逻辑决策入口）
- 可选：`references/`（参考文档目录，以实现渐进式加载）
- 可选：`assets/`（资源目录）
- 可选：`previews/`（预览图目录，发布技能时可自动上传，最多5张图）
- 可选：`README.md`（用户简短使用说明书）

### 搜索技能
对智能体说：`搜索 <关键词> 相关的技能`

### 安装技能
对智能体说：`安装 <技能名称> 技能`

---

## Windows 补丁（本机已应用）

上游 `scripts/cli.js` 的 install 分支调用系统 `unzip`，Windows 默认没有，装任何技能都会报：

```
'unzip' is not recognized as an internal or external command
```

本机已打补丁（`cli.js` 566098 字节，原版 564835 字节）：

| 改了什么 | 位置 |
|---|---|
| install 改用内置 JSZip 解压，不再依赖系统 unzip | `cli.js` install 分支 |
| 解压带 zip-slip 防护，`../` 越界条目直接丢弃、不落盘 | `extractZipToDir()` |
| 支持 `SKILLPIE_SKILLS_DIR` 覆盖落点 | `getSkillsDirectory()` / `getSkillDirectory()` |
| update 分支复用同一解压函数，去掉重复实现 | `cli.js` update 分支 |

### 补丁会被上游冲掉

`skillpie submit` 和 `skillpie update` 会先自更新 skillpie 自身，把 `cli.js` 覆盖回上游原版。补丁随之失效。

**上游一更新，重跑补丁即可：**

```powershell
node "$env:USERPROFILE\.dsh\skills\skillpie\scripts\patch-unzip.mjs"
```

| 命令 | 作用 |
|---|---|
| `node patch-unzip.mjs` | 打补丁（幂等，已打就跳过） |
| `node patch-unzip.mjs --check` | 只检查：退出码 0 = 已打，1 = 未打 |
| `node patch-unzip.mjs --revert` | 从 `cli.js.bak` 还原原版 |
| `node verify-extract.mjs` | 5 例集成验收（真起 mock API + 真跑 `cli.js` 的 install 路径） |

验收基准：`node verify-extract.mjs` → `5/5 passed`，退出码 0。

五个用例覆盖：有单一顶层目录、无顶层目录（文件铺根）、多顶层目录（不剥离）、zip-slip 越界条目、中文名 + 深层路径。

### 装到 DSH

默认落点是 `~/.qoder/skills`，DSH 读不到。要装给 DSH 用，临时指一下落点：

```powershell
$env:SKILLPIE_SKILLS_DIR = "$env:USERPROFILE\.dsh\skills"
node "$env:USERPROFILE\.dsh\skills\skillpie\scripts\cli.js" install <normalizedName>
Remove-Item Env:SKILLPIE_SKILLS_DIR
```

`SKILLPIE_SKILLS_DIR` 支持 `~` 开头，会展开成用户主目录；相对路径按当前工作目录解析。
