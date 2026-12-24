# qianwen-video-generation

Generate videos using Wan and HappyHorse models. Supports text-to-video, image-to-video, first+last frame, reference-based role-play, and video editing (VACE). TRIGGER when: user wants to create, generate, or edit video content, mentions video generation/animation/video clips/Wan/HappyHorse models, or explicitly invokes this skill by name (e.g. use qianwen-video-generation). DO NOT TRIGGER when: user wants to generate images (use qianwen-image-generation), understand/analyze existing videos (use qianwen-vision), text-only tasks.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 9 个 markdown 文档
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwen-video-generation" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
