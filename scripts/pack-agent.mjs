#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageDir = join(root, 'packages', 'gulp-upload');
const publicDir = join(root, 'public', 'agent');
const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
const source = readFileSync(join(packageDir, 'upload.mjs'), 'utf8');
const match = source.match(/const VERSION = '([^']+)';/);
if (!match || match[1] !== pkg.version) {
  throw new Error(`VERSION mismatch: package.json ${pkg.version}, upload.mjs ${match?.[1] ?? 'missing'}`);
}
mkdirSync(publicDir, { recursive: true });

for (const name of readdirSync(publicDir)) {
  if (/^gulp-upload-\d+\.\d+\.\d+\.tgz$/.test(name)) rmSync(join(publicDir, name));
  if (name === 'upload.mjs') rmSync(join(publicDir, name));
}
copyFileSync(join(packageDir, 'upload.mjs'), join(publicDir, 'upload.mjs'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const packed = execFileSync(npm, ['pack', '--silent', '--pack-destination', publicDir], {
  cwd: packageDir,
  encoding: 'utf8',
}).trim();
const tgz = packed.split(/\r?\n/).filter(Boolean).pop() ?? '';
if (!tgz.endsWith(`-${pkg.version}.tgz`)) {
  throw new Error(`npm pack returned unexpected file: ${tgz}`);
}
console.log(`packed public/agent/${tgz}`);
