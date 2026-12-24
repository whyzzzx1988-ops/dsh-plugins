---
name: anyaudio-clipbay-quickstart
description: 用 AnyAudio 从零建一个多轨音频工程并导出成品——含 SoundFont 首次安装失败、VST3 音源幽灵回退、DeepSeek TTS 402 三个高频坑的绕法。收到"用 AnyAudio 做段音乐/旁白/配乐/小样"时加载。
whenToUse: 收到"用 AnyAudio 建工程/做音乐/做小样/配旁白"这类实操请求时加载；尤其首次给空工作区加声音、或撞到 SoundFont/TTS/音源回退报错时。
tags: anyaudio, clipbay, soundfont, tts, troubleshooting, audio
---

# AnyAudio Clip Bay 快速出片（含三个必踩坑）

宿主自带 `anyaudio-clipbay`（工程结构）和 `anyaudio-scoring`（记谱混音）两份技能讲标准流程。本技能只补它们没写的、首次实操必踩的三个坑和一条能直接跑通的命令序列。

## 何时用

- 用户要"用 AnyAudio 做段 XX 秒音乐/配乐/小样/旁白demo"
- 第一次往空工作区里塞声音，需要建工程 → 生成 → 混音 → 导出
- 遇到 `no SoundFont installed` / `download failed (fetch failed)` / TTS `HTTP 402` / 音源"装了但听起来不对"

## 死规矩（复述一遍，违反了就白干）

1. 先 `anyaudio_project mode:"create"` 拿 `projectId`，再把 projectId 传给 music/tts/sing/sfx；不传直接报错。
2. 一条轨 = 可整体静音的分组，**没有音量/声像/效果**；这三样都在片段（clip）上，改平衡只改 clip 的 `gainDb`，不要重渲染素材。
3. 旁白按音色归一条轨（同音色全落一轨，哪怕重叠），不要一句一轨；乐器 stem 各自成轨；环境音与动效分开。上限 20 轨 / 15 分钟。
4. 不传 `provider`/`voice` 就用用户在 Settings → AnyAudio 的默认引擎与音色，传参即覆盖用户设置。

## 能跑通的命令序列（30 秒钢琴+贝斯+一句旁白为例）

```
1. anyaudio_project mode:"create" name:"工程名"            → 记下 projectId
2. anyaudio_music { projectId, score, stems:true, durationSec:30 }
3. anyaudio_tts   { projectId, text, trackName:"旁白", startSec:2 }
4. anyaudio_project mode:"read" projectId                  → 拿到各片段 itm_xxx 的 id
5. anyaudio_project mode:"update" projectId changes:[{target:"clip", clipId:"itm_xxx", field:"gainDb", value:-4}] note:"..."
6. anyaudio_project mode:"render" projectId format:"wav" output:"成片.wav"
```

`score` 结构（音符 = `[起始秒, 时值秒, 音高, 力度]`）：

```json
{"title":"小样","tracks":[
  {"name":"钢琴","source":"grand-piano","gainDb":-8,"reverb":0.35,
   "notes":[[0,2.2,["C4","E4","G4"],70],[1.25,1,"E5",82]]},
  {"name":"贝斯","source":"ample-bass-p-lite","gainDb":-12,
   "notes":[[0,2.2,"C3",80],[1.25,1,"G2",70]]}
]}
```

`source` 取自 `anyaudio_sources action:"list"`；VST3 音源写 `source:"<id>"` 不写 preset。谱子长就写成 .json 文件传路径。

## 坑 1：no SoundFont installed → 插件内置下载 fetch failed

**症状**：`anyaudio_music` 报 `no SoundFont installed. Install one with anyaudio_sources (action "install", id "generaluser")`。照做 `action:"install" id:"generaluser"` 又报 `download failed (fetch failed)`。

**根因**：插件内置下载器在这台机器上取 GitHub release 失败，但 GitHub 本身是通的（raw.githubusercontent.com 返回 200）。别在下载器上撞第二遍，直接手动下再 `fromPath` 装。

**绕法（Windows PowerShell）**：

```powershell
# 找现成的仓库和直链
$r = Invoke-RestMethod -Uri "https://api.github.com/repos/mrbumpy409/GeneralUser-GS/contents/" -Headers @{"User-Agent"="dsh-agent"} -TimeoutSec 20
$r | ForEach-Object { Write-Output "$($_.name) | $($_.size) | $($_.download_url)" }
# 直链下载（约 32MB，TimeoutSec 给到 240）
$out = Join-Path $env:TEMP "GeneralUser-GS.sf2"
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2" -OutFile $out -TimeoutSec 240 -UseBasicParsing
(Get-Item $out).Length   # 应为 32319396
```

然后 `anyaudio_sources action:"install" fromPath:"C:\Users\<用户>\AppData\Local\Temp\GeneralUser-GS.sf2"`。装完落在 `~/.dsh/anyaudio/fonts/`，约 30.8 MB。返回 `License: custom font` 属正常提示。

注意：全盘递归找 .sf2 会超时，别用；先 `glob ~/.dsh/anyaudio/*.sf2`，没有就走下载。

## 坑 2：VST3 音源"列得出、用不了" → 静默回退成钢琴

**症状**：`anyaudio_sources action:"list"` 列着 `grand-piano`、`ample-bass-p-lite` 等 VST3，渲染也"成功"，但返回里夹着警告：

```
track "X": VST3 source "..." is not installed (C:\Program Files\Common Files\VST3\...); rendered with the SoundFont fallback instead
```

**根因**：list 列出的是配置的音源，不等于路径上的 .vst3 真存在。两条轨都会用 SoundFont 回退成 piano 音色——**贝斯轨会听起来像钢琴在低音区走**，用户一听就知道不对。

**处理**：
- 从渲染返回的 `Tracks:` 段读每条轨的 `source: generaluser, fallback` 和警告，别只看 "Rendered ... success"。
- 交付时**如实说明**哪些轨是回退音色；不要假装贝斯是真的。
- 别为此重渲染整首——音色是素材生成时就冻结的，重渲染也还是 fallback，除非先把 VST3 或对应 SoundFont 装好。
- 想修：给贝斯轨换一个真装了的 SoundFont bank，或先解决 VST3 安装路径。

## 坑 3：DeepSeek TTS HTTP 402 Insufficient Balance

**症状**：默认引擎是 DeepSeek TTS（voice 海星/stella），`anyaudio_tts` 报 `DeepSeek TTS failed with HTTP 402: Insufficient Balance`。同一个 402 也会打挂 web_search（它借用 DeepSeek 的 search 端点）。

**绕法**：旁白改走免 key 的 edge，显式传 `provider:"edge", voice:"zh-CN-XiaoxiaoNeural"`（或 Yunxi/Yunjian/Xiaoyi/Yunyang）。音色和情绪用 edge 的 `rate`/`pitch`/`volume` 调。等余额恢复或用户点名再换回 deepseek（stella/tide）。

**交付时说明**：旁白换了引擎，原因是账号余额不足——这是事实，不是能力限制。

## 验收清单

- `anyaudio_project mode:"read"` 确认轨数、片段 id、时长、材质 RMS
- 成品 peak ≤ -1 dBFS 无削波，RMS 约 -20 到 -14 dBFS
- 旁白出现处音乐已让位（把音乐轨 clip gainDb 压低 4~8 dB）
- 开头结尾无爆音；试听开头/中段/结尾
- 渲染警告逐条读完，有 fallback 就如实写进交付
- 用户要的是"打开剪辑台听"时，交付工程 + 成品文件，并明确工程号和打开方式；助手不替用户点播放
