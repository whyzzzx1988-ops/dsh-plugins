# m-crack

破解与授权绕过：校验点定位、字节 patch、Frida hook、keygen、注册表与时间回拨、VMP/Themida 对抗。

## 说明

被读到时：主人要在 `.work` 副本上去掉试用、激活、卡密、序列号、在线校验。

先在副本上做：`cp target.exe target.work`。原件不动。所有 patch 都打 `target.work`。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-crack" })
```

也可以直接说出触发词，由技能路由自动命中。
