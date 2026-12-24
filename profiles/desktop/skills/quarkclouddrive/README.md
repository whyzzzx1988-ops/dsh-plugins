# quarkclouddrive

夸克网盘官方(Quark Drive)Skill，用于文件上传/下载（支持断点续传）、文件分享与转存、转存分享更新查询、网盘文件搜索、批量重命名与整批撤销、相册整理、AI助手（文件总结与知识问答，支持万级文件）。当用户要求将当前搜索结果批量重命名、一句话说明范围与命名规则后重命名、整批撤销刚才的重命名，或需要其他夸克网盘操作与身份验证时使用。重要约束：get-share-update-files 和 saveas-update 成功后必须完整原样展示返回的 msg，禁止任何改写或补充。

## 说明

夸克网盘命令行工具，通过夸克开放平台 API 操作网盘。

首次使用本 skill 时，必须先运行 `scripts/install.sh` 完成 CLI 安装：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `.quarkclouddrive/`
- `deepseek/`
- `references/` — 10 个 markdown 文档
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "quarkclouddrive" })
```

也可以直接说出触发词，由技能路由自动命中。
