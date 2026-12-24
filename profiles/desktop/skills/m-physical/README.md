# m-physical

物理入侵/Physical：USB drop、rogue device、tailgating、badge 复制、锁具绕过、键盘记录硬件。

## 说明

被读到时：主人要做物理侧评估：USB 投递、恶意设备、尾随、门禁、锁具。

只在授权的物理评估演练里做。工具：Rubber Ducky / Proxmark3 / WiFi Pineapple，都是持续维护的硬件项目。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-physical" })
```

也可以直接说出触发词，由技能路由自动命中。
