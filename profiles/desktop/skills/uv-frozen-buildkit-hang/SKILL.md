---
name: uv-frozen-buildkit-hang
description: docker build 里 uv sync --frozen 卡在 Downloading 阶段永不完成时加载：根因通常是 uv.lock 里硬编码的 files.pythonhosted.org URL，--default-index 改不动它。含五步排查链、--no-frozen 解法、版本仍对齐 lock 的验证方法与回退开关。
whenToUse: `docker compose build` / `docker build` 在 uv sync 阶段长时间停在 `Downloading xxx (N MiB)` 不动；或换 pypi 镜像后仍然极慢；或怀疑 buildkit 网络问题但 `docker run` 里访问同一 URL 是正常的。
tags: docker, uv, buildkit, python, troubleshooting
---

# uv sync --frozen 在 buildkit 里挂死：根因与解法

## 症状

```
#12 [stage-0 6/8] RUN uv sync --frozen --no-dev --no-install-project
#12 2.004 Downloading nltk (1.6MiB)
#12 2168.6 Downloaded aiohttp
（此后 20 分钟无任何新行，最终被 timeout 杀掉）
```

多个包并发起头，全部停在 `Downloading`，**没有任何一个完成**。宿主机、容器内、buildkit 内分别测速都正常。

## 根因

`uv.lock` 里每一条包记录都带**绝对 URL**：

```toml
[[package]]
name = "numpy"
sdist = { url = "https://files.pythonhosted.org/packages/ce/f4/.../numpy-2.5.5.tar.gz", ... }
wheels = [
    { url = "https://files.pythonhosted.org/packages/.../numpy-2.5.5-cp314-....whl", ... },
]
```

一条中型项目 lock 里这种 URL 常有 **2000+ 条**（本卡实测 2233 条）。

`uv sync --frozen` 会**原样使用**这些 URL 下载。`--default-index` / `UV_DEFAULT_INDEX` 只影响**依赖解析**，**改不动已锁定的文件地址**。所以：

> 在拉不到 `files.pythonhosted.org` 的构建机（DNS 污染、出网被掐、企业代理只放行镜像站）上，换任何 pypi 镜像都不会让 `--frozen` 变快，它压根没在用镜像。

本卡的环境正是这种：Docker Hub 与 pythonhosted 直连都不通（`dial tcp 31.13.88.169:443: connectex: A connection attempt failed`），而镜像站与容器内访问 pypi 都正常。

## 五步排查链（照这个顺序，别跳）

| 步 | 做法 | 判据 |
|---|---|---|
| 1 | `docker compose build`，看退出码与首个失败点 | 若卡在 `FROM xxxx` 是拉镜像问题，不是本条 |
| 2 | 换 `UV_CONCURRENT_DOWNLOADS=1` 重试 | **仍然挂** → 并发不是根因（本卡实测 numpy 15MB 照样挂） |
| 3 | `docker run <同基础镜像> python -c "urlopen(目标URL)"` 测速 | 快（<3s）→ 网络层没问题，问题在 uv |
| 4 | 在 buildkit 内直接 urlopen 拉同一批 wheel | 若 buildkit 内也快 → 不是 buildkit 网络问题 |
| 5 | `grep -c 'files.pythonhosted.org' uv.lock` | **有几百上千条 → 就是这条** |

第 5 步是判据，不用再往下猜。

## 解法

容器层**改用 `--no-frozen`**，并加一个可覆盖的索引参数：

```dockerfile
ARG UV_DEFAULT_INDEX=https://mirrors.tuna.tsinghua.edu.cn/pypi/web/simple

COPY pyproject.toml uv.lock ./
RUN uv sync --no-dev --no-install-project --default-index "${UV_DEFAULT_INDEX}"

COPY app ./app
RUN uv sync --no-dev --default-index "${UV_DEFAULT_INDEX}"
```

`--no-frozen` 让 uv 按 `pyproject.toml` 的约束**重新解析**，并从 `UV_DEFAULT_INDEX` 取文件 —— 这条路会真正走镜像站。

**保留 `uv.lock` 一起 COPY**：`--no-frozen` 语义是「不强制 lock 一致」，但 uv 仍会优先复用 lock 里的版本信息，本卡实测解析结果与 lock 完全一致。

## 必做的补偿验证（不能省）

放弃 frozen = 放弃逐 hash 校验。**必须在容器里实测版本仍对齐 lock**，否则这条解法等于把依赖漂移的风险藏起来了：

```python
import importlib.metadata as m
for p in ["fastapi","numpy","sqlalchemy","uvicorn","asyncpg","pydantic"]:
    print(p, m.version(p))
```

与 `uv.lock` 逐条比对。本卡六包全部相同（fastapi 0.165.0 / numpy 2.5.5 / sqlalchemy 2.1.9 / uvicorn 0.54.0 / asyncpg 0.32.0 / pydantic 2.14.4）。差一个就要写进交接让评审决定。

## 回退开关（零改文件）

```bash
docker compose build --build-arg UV_DEFAULT_INDEX=https://pypi.org/simple
```

在能直连 pypi 的构建机上，`--no-frozen` 同样解析出 lock 的版本，行为与 frozen 等价。所以这个 ARG 默认值选镜像站还是官方站都能两头兼顾。

## 要在 Dockerfile 里写注释

这条解法看起来像「顺手把 frozen 去掉了」，后人来改十有八九会加回去然后再次挂死。本卡在 Dockerfile 内留了 12 行注释写明：2233 条硬编码 URL、并发=1 同样挂、六包版本已验一致。

## 顺带：基础镜像拉不到时

Docker Hub 直连被污染时，手动 pull + tag 成官方名，让 Dockerfile / compose 保持干净（干净环境仍走官方源）：

```bash
docker pull docker.1ms.run/library/python:3.14-slim
docker tag  docker.1ms.run/library/python:3.14-slim python:3.14-slim

docker pull ghcr.nju.edu.cn/astral-sh/uv:0.12.14
docker tag  ghcr.nju.edu.cn/astral-sh/uv:0.12.14 ghcr.io/astral-sh/uv:0.12.14
```

可用的加速站（HEAD `/v2/` 探测，401 也算可用）：`docker.1ms.run` / `docker.m.daocloud.io` / `hub.rat.dev` / `dockerproxy.net`；ghcr 用 `ghcr.nju.edu.cn`。

## 时间参考

- `uv sync --no-frozen --default-index tuna` 单步：**164s**
- 完整 `docker compose build`：**201.8s**（含基础镜像层）
- 对比：`--frozen` 版本跑 20+ 分钟零进展
