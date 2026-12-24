# huatai-ruoyi-jar-build

在华泰海事 huatai_gg_mgr（RuoYi-TDesign）上拉取 dev 最新代码并本地 clean package 出可执行 jar，含 JDK17 覆盖、settings 指定、必须 clean 的坑、git 凭据助手缺失的绕法、profile 占位符机制、产物校验清单。

## 说明

只做本地打包。不建镜像、不推 Harbor、不部署 K8s、不上传 xftp —— 除非主人另外说。

它们是聚合模块，展开后 reactor 共 **40 个**。看构建日志要认「Reactor Summary」那一段，不是根 pom 的 module 数。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "huatai-ruoyi-jar-build" })
```

也可以直接说出触发词，由技能路由自动命中。
