import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = process.cwd();

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const userDataDir = process.env.SSH_AI_USER_DATA_DIR || path.join(root, 'userdata');
fs.mkdirSync(path.join(userDataDir, 'logs'), { recursive: true });

const args = [];
if (process.env.SSH_AI_USE_SANDBOX !== '1') args.push('--no-sandbox');
if (process.env.SSH_AI_DISABLE_GPU === '1') args.push('--disable-gpu');
args.push(`--user-data-dir=${userDataDir}`, '.', ...process.argv.slice(2));

const child = spawn(electronPath, args, {
  stdio: 'inherit',
  env,
  cwd: root,
});

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (error) => {
  console.error('无法启动 Electron:', error.message);
  process.exit(1);
});
