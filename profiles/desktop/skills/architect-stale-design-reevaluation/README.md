# architect-stale-design-reevaluation

看板方案卡被从 dev_ready 推回 design、或接手一份「上一棒写的」技术方案时加载：用实测复核旧方案的技术前提是否已失效，避免研发照过时结论返工。

## 说明

不要通读记要点，要在旧方案里挑出**能一条命令判真假的句子**。典型形态：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "architect-stale-design-reevaluation" })
```

也可以直接说出触发词，由技能路由自动命中。
