# uv-frozen-buildkit-hang

docker build 里 uv sync --frozen 卡在 Downloading 阶段永不完成时加载：根因通常是 uv.lock 里硬编码的 files.pythonhosted.org URL，--default-index 改不动它。含五步排查链、--no-frozen 解法、版本仍对齐 lock 的验证方法与回退开关。

## 说明

多个包并发起头，全部停在 `Downloading`，**没有任何一个完成**。宿主机、容器内、buildkit 内分别测速都正常。

`uv.lock` 里每一条包记录都带**绝对 URL**：

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "uv-frozen-buildkit-hang" })
```

也可以直接说出触发词，由技能路由自动命中。
