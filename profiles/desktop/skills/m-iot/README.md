# m-iot

固件与硬件：binwalk 解包、UART/SPI/JTAG、无线、固件改包与签名绕过。

## 说明

被读到时：主人要拆固件、看路由器、玩 RFID/蓝牙/无线、做硬件调试。

结构：U-Boot 头 + kernel + rootfs（squashfs / jffs2 / cramfs）。

## 文件结构

- `README.md`
- `SKILL.md` — 技能正文，DSH 加载入口

## 使用

在 DSH 会话中按技能名加载：

```js
skill({ name: "m-iot" })
```

也可以直接说出触发词，由技能路由自动命中。
