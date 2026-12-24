# m-linux

Linux：提权清单、SUID、内核 CVE、容器逃逸、systemd 持久化。

## 说明

被读到时：主人在 Linux 上要提权、看内核、逃容器、做驱动。

SUID 常见可打：`find` `vim` `nmap` `less` `python` `bash` `cp` `tar` —— 查 GTFOBins 对应命令。

`sudo -l` 出来的 NOPASSWD 二进制同样查 GTFOBins。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-linux" })
```

也可以直接说出触发词，由技能路由自动命中。
