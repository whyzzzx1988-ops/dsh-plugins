# dx-ai-video-autopilot

一句话生成「即梦效果」的 AI 产品宣传片：HyperFrames 动效版 + 真实 AI 镜头（千问 happyhorse / 即梦 Seedance / 百炼 Wan）混排，本地 ffmpeg 合成，低成本自动化出片。用户说「做一个 XX 的 AI 产品宣传片」「即梦效果短视频」「一句话出产品片」时使用。

## 说明

一句话产出一条「AI 智能体/产品」宣传片：先用 HyperFrames 出纯动效版（零成本、可复跑），再用真实 AI 视频模型生成 1–3 个核心镜头替换/叠加，ffmpeg 本地混排合成，全程导演纪律 + 确定性验收。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "dx-ai-video-autopilot" })
```

也可以直接说出触发词，由技能路由自动命中。
