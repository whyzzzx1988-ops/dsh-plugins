# anyaudio-clipbay-quickstart

用 AnyAudio 从零建一个多轨音频工程并导出成品——含 SoundFont 首次安装失败、VST3 音源幽灵回退、DeepSeek TTS 402 三个高频坑的绕法。收到"用 AnyAudio 做段音乐/旁白/配乐/小样"时加载。

## 说明

宿主自带 `anyaudio-clipbay`（工程结构）和 `anyaudio-scoring`（记谱混音）两份技能讲标准流程。本技能只补它们没写的、首次实操必踩的三个坑和一条能直接跑通的命令序列。

`score` 结构（音符 = `[起始秒, 时值秒, 音高, 力度]`）：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "anyaudio-clipbay-quickstart" })
```

也可以直接说出触发词，由技能路由自动命中。
