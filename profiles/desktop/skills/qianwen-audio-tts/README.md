# qianwen-audio-tts

Synthesize speech from text with Qwen TTS models. TRIGGER when: user wants to convert text to speech, create voiceovers, generate audio narration, read text aloud, build TTS applications, mentions speech synthesis/voice generation/audio output from text, or explicitly invokes this skill by name (e.g. use qianwen-audio-tts). DO NOT TRIGGER when: user wants speech recognition/ASR, text generation without audio, non-Qwen audio tasks.

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `references/` — 5 个 markdown 文档
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "qianwen-audio-tts" })
```

也可以直接说出触发词，由技能路由自动命中。

> 注：本目录是符号链接，实际内容位于上述目标目录；升级上游包时 README 可能被覆盖。
