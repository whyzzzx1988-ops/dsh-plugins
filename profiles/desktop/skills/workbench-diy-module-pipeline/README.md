# workbench-diy-module-pipeline

在工作台 DIY 工坊里从建包到过快照（check + design check）的完整流程与踩坑清单。当要新建/改造工作台模块、面板卡片空白或显示不对、check 判据报错、design.json/readme.json 填不完整、模块装不上或热替换不生效时加载。

## 说明

一次真实走完的记录（`dsh-news` 模块：从"读项目目录"改造成"读 GitHub Releases 显示 10 条版本资讯"）。踩过的坑都标了 ⚠️。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "workbench-diy-module-pipeline" })
```

也可以直接说出触发词，由技能路由自动命中。
