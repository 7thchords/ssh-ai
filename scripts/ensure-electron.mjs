import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = process.cwd();

let electronBinary = null;
try {
  electronBinary = require('electron');
} catch {
  electronBinary = null;
}

if (electronBinary && fs.existsSync(electronBinary)) {
  process.exit(0);
}

const installer = path.join(root, 'node_modules', 'electron', 'install.js');
if (!fs.existsSync(installer)) {
  console.warn('[ensure-electron] electron 包不存在，跳过');
  process.exit(0);
}

console.log('[ensure-electron] 正在下载 Electron 运行时…');
const result = spawnSync(process.execPath, [installer], { stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);
