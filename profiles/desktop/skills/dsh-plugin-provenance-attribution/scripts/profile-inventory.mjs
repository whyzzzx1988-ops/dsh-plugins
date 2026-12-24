#!/usr/bin/env node
// Read-only DSH profile inventory. Requires no third-party packages.
import fs from 'node:fs';
import path from 'node:path';

const profileDir = process.argv[2] || process.env.DSH_PROFILE_DIR;
if (!profileDir) {
  console.error('Usage: node profile-inventory.mjs <profile-dir>   (or set DSH_PROFILE_DIR)');
  process.exit(2);
}

const pkgPath = path.resolve(profileDir, 'package.json');
let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
} catch (error) {
  console.error(`Cannot read ${pkgPath}: ${error.message}`);
  process.exit(1);
}

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const dependencies = pkg.dependencies ?? {};
const rawBundles = pkg.dsh?.profile?.bundles;
const bundles = Array.isArray(rawBundles) ? rawBundles : [];
const names = [...new Set([...Object.keys(dependencies), ...bundles])].sort();

const packages = names.map((name) => {
  const installedManifest = path.join(profileDir, 'node_modules', ...name.split('/'), 'package.json');
  let manifest = null;
  let manifestError = null;
  try {
    manifest = JSON.parse(fs.readFileSync(installedManifest, 'utf8'));
  } catch (error) {
    manifestError = error.message;
  }
  return {
    name,
    declaredRange: hasOwn(dependencies, name) ? dependencies[name] : null,
    inBundles: bundles.includes(name),
    installedManifest: path.resolve(installedManifest),
    installedVersion: manifest?.version ?? null,
    description: manifest?.description ?? null,
    author: manifest?.author ?? null,
    repository: manifest?.repository ?? null,
    manifestError
  };
});

console.log(JSON.stringify({
  profileDir: path.resolve(profileDir),
  packageJson: pkgPath,
  bundlesField: rawBundles === undefined ? 'absent' : (Array.isArray(rawBundles) ? 'array' : typeof rawBundles),
  bundleCount: bundles.length,
  bundles,
  packages
}, null, 2));
