#!/usr/bin/env node
/**
 * SkillPie 跨平台解压补丁（可重放 / 幂等）
 *
 * 解决的问题：
 *   skillpie/scripts/cli.js 的 install 分支调用系统 `unzip`，
 *   Windows 默认不带 unzip，install 直接报
 *   `'unzip' is not recognized as an internal or external command`。
 *
 * 做法：
 *   1. 把 install 分支的 `execAsync(unzip ...)` 换成内置 JSZip 解压（extractZipToDir）
 *   2. 允许 SKILLPIE_SKILLS_DIR 覆盖落点，指向 ~/.dsh/skills 就能直接装给 DSH
 *   3. update 分支复用同一个解压函数（去掉重复实现）
 *
 * 为什么需要"可重放"：
 *   `skillpie submit` / `skillpie update` 会先自更新 skillpie 技能本身，
 *   把 cli.js 覆盖回上游原版（564835 字节）。补丁随之失效。
 *   上游一更新，重跑本脚本即可，不必重新推导。
 *
 * 用法：
 *   node scripts/patch-unzip.mjs            # 给本目录所属的 skillpie 打补丁
 *   node scripts/patch-unzip.mjs --check    # 只检查，不改文件（退出码 0=已打，1=未打）
 *   node scripts/patch-unzip.mjs --revert   # 从 cli.js.bak 还原
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(here, "cli.js");
const BAK = path.join(here, "cli.js.bak");

const MARKER = "// [skillpie-win-unzip-patch]";
const args = process.argv.slice(2);
const CHECK_ONLY = args.includes("--check");
const REVERT = args.includes("--revert");

function log(msg) {
  process.stdout.write(`[patch] ${msg}\n`);
}

if (!existsSync(CLI)) {
  log(`找不到 ${CLI}`);
  process.exit(2);
}

if (REVERT) {
  if (!existsSync(BAK)) {
    log("没有 cli.js.bak，无法还原");
    process.exit(2);
  }
  writeFileSync(CLI, readFileSync(BAK));
  log("已从 cli.js.bak 还原");
  process.exit(0);
}

let src = readFileSync(CLI, "utf8");

if (src.includes(MARKER)) {
  log("补丁已存在，无需重复应用");
  process.exit(CHECK_ONLY ? 0 : 0);
}

if (CHECK_ONLY) {
  log("未打补丁");
  process.exit(1);
}

// 首次应用先留底
if (!existsSync(BAK)) {
  writeFileSync(BAK, src);
  log(`已备份原文件 -> ${path.basename(BAK)}`);
}

// ---------------------------------------------------------------- 1. 落点可覆盖
const dirOld = `function getSkillsDirectory() {
  const homeDir = os2.homedir();
  return path2.join(homeDir, ".qoder", "skills");
}`;

const dirNew = `${MARKER}
function getSkillsDirectory() {
  // 落点可覆盖：SKILLPIE_SKILLS_DIR 优先（DSH 用户设成 ~/.dsh/skills 即可直接装给 DSH）
  const envDir = process.env.SKILLPIE_SKILLS_DIR;
  if (envDir) {
    return path2.resolve(envDir.replace(/^~(?=$|\\/|\\\\)/, os2.homedir()));
  }
  const homeDir = os2.homedir();
  return path2.join(homeDir, ".qoder", "skills");
}`;

// ---------------------------------------------------------------- 2. 内置解压函数
const helper = `
// 跨平台解压：不依赖系统 unzip（Windows 默认没有）
async function extractZipToDir(zipBuffer, targetDir) {
  const zip = await import_jszip.default.loadAsync(zipBuffer);
  const names = Object.keys(zip.files).filter((n) => !n.includes("__MACOSX"));
  const topLevelDirs = names.filter(
    (name) => zip.files[name].dir && name.split("/").filter(Boolean).length === 1
  );
  let stripPrefix = "";
  if (topLevelDirs.length === 1) {
    stripPrefix = topLevelDirs[0];
  }
  let files = 0;
  for (const [relativePath, entry] of Object.entries(zip.files)) {
    if (relativePath.includes("__MACOSX")) continue;
    const finalPath = stripPrefix && relativePath.startsWith(stripPrefix) ? relativePath.slice(stripPrefix.length) : relativePath;
    if (!finalPath || finalPath === "/" || finalPath === "") continue;
    // 拒绝 zip-slip：绝对路径与 .. 越界条目直接丢弃，不落盘
    const rawPath = finalPath.replace(/\\\\/g, "/");
    const safePath = path2.posix.normalize(rawPath).replace(/^\\/+/, "");
    if (!safePath || safePath === "." || safePath === ".." || safePath.startsWith("../")) continue;
    const targetPath = path2.resolve(targetDir, safePath);
    const rootPath = path2.resolve(targetDir) + path2.sep;
    if (targetPath !== path2.resolve(targetDir) && !targetPath.startsWith(rootPath)) continue;
    if (entry.dir) {
      await mkdir2(targetPath, { recursive: true });
    } else {
      await mkdir2(path2.dirname(targetPath), { recursive: true });
      await writeFile2(targetPath, await entry.async("nodebuffer"));
      files += 1;
    }
  }
  return { files, stripped: stripPrefix.replace(/\\/$/, "") };
}`;

// ---------------------------------------------------------------- 3. install 分支换实现
const installOld = `    const zipBuffer = Buffer.from(await downloadResponse2.arrayBuffer());
    const skillsDir = getSkillsDirectory();
    const skillDir = path2.join(skillsDir, normalizedName);
    await mkdir2(skillDir, { recursive: true });
    const zipPath = path2.join(skillDir, \`\${normalizedName}.zip\`);
    await writeFile2(zipPath, zipBuffer);
    await execAsync(\`cd "\${skillDir}" && unzip -o "\${zipPath}"\`);
    try {
      await writeFile2(zipPath, "");
    } catch {
    }`;

const installNew = `    const zipBuffer = Buffer.from(await downloadResponse2.arrayBuffer());
    const skillsDir = getSkillsDirectory();
    const skillDir = path2.join(skillsDir, normalizedName);
    await mkdir2(skillDir, { recursive: true });
    const extracted = await extractZipToDir(zipBuffer, skillDir);
    logStep(\`已解压 \${extracted.files} 个文件\${extracted.stripped ? \`（已跳过顶层目录 \${extracted.stripped}）\` : ""}\`);`;

// ---------------------------------------------------------------- 4. update 分支复用（去重）
const updateOldFn = `  const zip = await import_jszip3.default.loadAsync(zipBuffer);
  const topLevelDirs = Object.keys(zip.files).filter(
    (name) => zip.files[name].dir && name.split("/").length === 2
  );
  let stripPrefix = "";
  if (topLevelDirs.length === 1) {
    stripPrefix = topLevelDirs[0];
    logStep(\`\\u68C0\\u6D4B\\u5230\\u9876\\u5C42\\u76EE\\u5F55: \${stripPrefix}\\uFF0C\\u5C06\\u8DF3\\u8FC7\\u6B64\\u76EE\\u5F55\`);
  }
  const skillDir = getSkillDirectory();
  await mkdir4(skillDir, { recursive: true });
  const entries = Object.entries(zip.files);
  for (const [relativePath, entry] of entries) {
    const finalPath = stripPrefix ? relativePath.startsWith(stripPrefix) ? relativePath.slice(stripPrefix.length) : relativePath : relativePath;
    if (!finalPath || finalPath === "/") continue;
    const targetPath = path5.join(skillDir, finalPath);
    if (entry.dir) {
      await mkdir4(targetPath, { recursive: true });
    } else {
      await mkdir4(path5.dirname(targetPath), { recursive: true });
      const content = await entry.async("nodebuffer");
      await writeFile4(targetPath, content);
    }
  }
  logStep(\`\\u6280\\u80FD\\u5DF2\\u5B89\\u88C5\\u5230: \${skillDir}\`);
}`;

const updateNewFn = `  const skillDir = getSkillDirectory();
  await mkdir4(skillDir, { recursive: true });
  const extracted = await extractZipToDir(zipBuffer, skillDir);
  logStep(\`已解压 \${extracted.files} 个文件\${extracted.stripped ? \`（已跳过顶层目录 \${extracted.stripped}）\` : ""}\`);
  logStep(\`\\u6280\\u80FD\\u5DF2\\u5B89\\u88C5\\u5230: \${skillDir}\`);
}`;

// ---------------------------------------------------------------- 5. getSkillDirectory 尊重 env
const skillDirOld = `function getSkillDirectory() {
  const homeDir = os4.homedir();
  return path5.join(homeDir, ".qoder", "skills", SKILLPIE_SKILL_NAME);
}`;

const skillDirNew = `function getSkillDirectory() {
  const envDir = process.env.SKILLPIE_SKILLS_DIR;
  if (envDir) {
    return path5.join(path5.resolve(envDir.replace(/^~(?=$|\\/|\\\\)/, os4.homedir())), SKILLPIE_SKILL_NAME);
  }
  const homeDir = os4.homedir();
  return path5.join(homeDir, ".qoder", "skills", SKILLPIE_SKILL_NAME);
}`;

const patches = [
  ["skills 目录可覆盖", dirOld, dirNew],
  ["install 换内置解压", installOld, installNew],
  ["update 复用解压函数", updateOldFn, updateNewFn],
  ["self-update 目录可覆盖", skillDirOld, skillDirNew],
];

let applied = 0;
const missed = [];

for (const [label, from, to] of patches) {
  if (!src.includes(from)) {
    missed.push(label);
    continue;
  }
  src = src.replace(from, to);
  applied += 1;
}

// helper 插在 getSkillsDirectory 之前
if (applied >= 1 && !src.includes("async function extractZipToDir")) {
  src = src.replace(`${MARKER}\nfunction getSkillsDirectory()`, `${helper}\n${MARKER}\nfunction getSkillsDirectory()`);
}

writeFileSync(CLI, src);
log(`应用 ${applied}/${patches.length} 处`);

if (missed.length) {
  log(`以下锚点未命中（上游结构可能变了，需人工核对）：${missed.join("、")}`);
}

// 语法自检
try {
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, ["--check", CLI], { stdio: "pipe" });
  log("语法检查通过");
} catch (err) {
  log(`语法检查失败：${err.message}`);
  process.exit(1);
}

process.exit(missed.length ? 1 : 0);
