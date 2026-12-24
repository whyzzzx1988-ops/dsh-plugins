# m-weapon

载荷构建/Weaponization：dropper、stager、shellcode 生成、payload 混淆、免杀样本编译、签名伪造。

## 说明

被读到时：主人要生成攻击载荷、写 dropper/stager、混淆 payload、伪造签名。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-weapon" })
```

也可以直接说出触发词，由技能路由自动命中。
