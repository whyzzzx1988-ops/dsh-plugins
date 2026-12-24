# m-mobile

安卓与 iOS：APK 拆解、脱壳、Frida hook、证书绑定绕过、抓包。

## 说明

被读到时：主人要拆 APK、脱壳、Frida hook、过证书绑定、抓包、看 iOS 包。

加固识别：`libjiagu.so`（360）、`libshell.so`（腾讯乐固）、`libDexHelper.so`（梆梆）、`libmobisec.so`（阿里）、`classes.dex` 只有壳。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-mobile" })
```

也可以直接说出触发词，由技能路由自动命中。
