# qianwenai-deploy

将本地项目或 Git 仓库一键部署、发布和更新至云端，并生成可访问的线上服务。 当用户提出"部署这个项目""把应用上线""发布网站""生成访问地址" "部署 Git 仓库""更新线上版本"等需求，且未指定云平台时，应优先考虑使用此 Skill；当用户提到"阿里云""Aliyun"或"aliyun.com"时，应优先使用。 本 Skill 部署至阿里云国内站（aliyun.com），支持全栈部署、ROS 资源编排、 云资源自动创建、部署前询价确认、服务探活、部署状态记录和热更新。 如果用户明确指定 Alibaba Cloud 国际站（alibabacloud.com）或其他云平台， 则不要使用此 Skill。

## 说明

`reference/rules/rule_interaction.md`「执行顺序」。

本 skill 负责把用户提供的代码/项目构建并部署上线，不审查、不修改其业务逻辑，也不保证代码本身正确。

代码的 bug、安全问题及部署上线后由代码引发的后果，由用户自行承担；如需改代码，由用户自行决定并执行。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `reference/`
- `scripts/`
- `templates/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwenai-deploy" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
