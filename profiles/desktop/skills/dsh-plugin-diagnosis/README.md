# dsh-plugin-diagnosis

DSH 插件诊断与修复：设置页红字 waiting for activation、plugin_health 各类报警、插件装了不生效、断链 junction、影子副本、多 profile 僵尸插件体检

## 说明

跑本技能带的脚本，一次看全所有 profile：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口
- `scripts/`

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "dsh-plugin-diagnosis" })
```

也可以直接说出触发词，由技能路由自动命中。
