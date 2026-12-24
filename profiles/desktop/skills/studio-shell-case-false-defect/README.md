# studio-shell-case-false-defect

看板 shell 用例判 fail（尤其超时）时，如何区分假缺陷与真缺陷：timeoutMs 落库的扁平/嵌套差异、update 改不动 shell 的唯一绕法、pytest addopts 自带 -q 的坑、假缺陷卡收口流程。

## 说明

这条判据能解决 90% 的「用例判 fail」争议。跑平台用例时判 fail，**先别急着 @开发**，先用原生命令行把同一条命令跑一遍看退出码。

用例本地实测 52 秒，平台上跑 30034ms 报：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "studio-shell-case-false-defect" })
```

也可以直接说出触发词，由技能路由自动命中。
