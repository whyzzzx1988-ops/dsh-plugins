// 集成探针：本地起 mock SkillPie API，跑真 cli.js 的 install 路径
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "cli.js");

// ---- 最小 zip writer（可控条目名，用来造 zip-slip 样本） ----
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const data = e.data ?? Buffer.alloc(0);
    const comp = deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(e.isDir ? 0x10 : 0, 38);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([Buffer.concat(locals), centralBuf, end]);
}

// ---- 4 组样本 ----
const cases = {
  // A: 有单一顶层目录（skillpie 本体就是这种）
  "with-topdir": makeZip([
    { name: "myskill/", isDir: true },
    { name: "myskill/SKILL.md", data: Buffer.from("# hello A") },
    { name: "myskill/scripts/a.js", data: Buffer.from("//a") },
  ]),
  // B: 没有顶层目录，文件直接铺在根
  "flat-root": makeZip([
    { name: "SKILL.md", data: Buffer.from("# hello B") },
    { name: "lib/b.js", data: Buffer.from("//b") },
  ]),
  // C: 两个顶层目录 → 不该剥离任何前缀
  "two-topdirs": makeZip([
    { name: "one/", isDir: true },
    { name: "one/SKILL.md", data: Buffer.from("# hello C1") },
    { name: "two/", isDir: true },
    { name: "two/x.md", data: Buffer.from("# hello C2") },
  ]),
  // D: zip-slip 攻击样本
  "zipslip": makeZip([
    { name: "evil/SKILL.md", data: Buffer.from("# hello D") },
    { name: "../../PWNED.txt", data: Buffer.from("escaped") },
  ]),
  // E: 中文名 + 深层路径
  "unicode-deep": makeZip([
    { name: "技能/", isDir: true },
    { name: "技能/SKILL.md", data: Buffer.from("# 中文技能") },
    { name: "技能/参考资料/说明 文档.md", data: Buffer.from("# 深度文档") },
  ]),
};

// ---- mock 服务 ----
let servedZip = null;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/skills/by-normalized-name/")) {
    if (url.pathname.endsWith("/download-url")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ downloadUrl: "/files/pkg.zip" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ skill: { normalizedName: "x", version: { versionNo: "1" } } }));
    return;
  }
  if (url.pathname === "/files/pkg.zip") {
    res.writeHead(200, { "content-type": "application/zip" });
    res.end(servedZip);
    return;
  }
  res.writeHead(404);
  res.end("nope");
});

const port = await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});

function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, base, out);
    else out.push({ rel: path.relative(base, p).split(path.sep).join("/"), size: statSync(p).size });
  }
  return out;
}

function runCli(args, home) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, USERPROFILE: home, HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 20000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout: out, code: code ?? 1 });
    });
  });
}

const results = [];
for (const [name, zip] of Object.entries(cases)) {
  servedZip = zip;
  const home = mkdtempSync(path.join(tmpdir(), `skp-${name}-`));
  const { stdout, code } = await runCli(["install", "testskill", "--base-url", `http://127.0.0.1:${port}`], home);
  const skillDir = path.join(home, ".qoder", "skills", "testskill");
  const files = walk(skillDir);
  const escaped = existsSync(path.join(home, "PWNED.txt")) || existsSync(path.join(home, ".qoder", "PWNED.txt")) ||
                  existsSync(path.join(home, ".qoder", "skills", "PWNED.txt"));
  results.push({ case: name, exit: code, files, escaped, tail: stdout.trim().split("\n").slice(-3).join(" | ") });
}

server.close();

let failed = 0;
for (const r of results) {
  console.log(`\n### ${r.case}  exit=${r.exit}  escaped=${r.escaped}`);
  console.log(`  files: ${r.files.map((f) => f.rel).join(", ") || "(none)"}`);
  console.log(`  log: ${r.tail}`);
  const expect = {
    "with-topdir": ["SKILL.md", "scripts/a.js"],
    "flat-root": ["SKILL.md", "lib/b.js"],
    "two-topdirs": ["one/SKILL.md", "two/x.md"],
    // JSZip 在 loadAsync 阶段就把 "../" 归一化掉了，条目名到我们手上已是安全的相对路径
    // 所以这类样本的判据只看「有没有文件逃出 skillDir」(escaped=false)，不锁死文件名
    zipslip: ["evil/SKILL.md", "PWNED.txt"],
    "unicode-deep": ["SKILL.md", "参考资料/说明 文档.md"],
  }[r.case];
  const got = r.files.map((f) => f.rel).sort();
  const want = [...expect].sort();
  const ok = r.exit === 0 && JSON.stringify(got) === JSON.stringify(want) && r.escaped === false;
  if (!ok) failed++;
  console.log(`  ${ok ? "PASS" : `FAIL  want=${JSON.stringify(want)}`}`);
}
console.log(`\n===== ${results.length - failed}/${results.length} passed =====`);
process.exit(failed === 0 ? 0 : 1);
