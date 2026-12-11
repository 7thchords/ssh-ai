import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../dist/store.js';
import { archiveTurn } from '../dist/archive.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssh-ai-archive-'));
const store = new Store(dir);
const machine = {
  id: 'machine-12345678',
  name: 'mock-01',
  host: '127.0.0.1',
  port: 22,
  osFamily: 'unknown',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const first = new Date(2026, 11, 10, 23, 59, 0);
const second = new Date(2026, 11, 11, 0, 1, 0);
const turn = {
  id: 'turn-1',
  sessionId: 'session-1',
  machineId: machine.id,
  mode: 'ro',
  startedAt: first.toISOString(),
  endedAt: second.toISOString(),
  status: 'done',
  userText: '跨天测试',
  events: [
    { type: 'user', content: '跨天测试', at: first.toISOString() },
    { type: 'tool', id: 'tool-1', tool: 'ssh_run', command: 'uptime', risk: 'L0', approved: true, exitCode: 0, output: 'ok', at: second.toISOString() },
    { type: 'assistant', content: '完成', at: second.toISOString() },
  ],
};

archiveTurn(store, machine, turn);

const folders = fs.readdirSync(path.join(dir, 'archive'));
assert.equal(folders.length, 1);
const folderPath = path.join(dir, 'archive', folders[0]);
const day1 = JSON.parse(fs.readFileSync(path.join(folderPath, '2026-12-10.json'), 'utf8'));
const day2 = JSON.parse(fs.readFileSync(path.join(folderPath, '2026-12-11.json'), 'utf8'));

assert.equal(day1.turns.length, 1);
assert.equal(day1.turns[0].events.length, 1);
assert.equal(day1.turns[0].events[0].type, 'user');
assert.equal(day1.turns[0].continuedTo, true);
assert.equal(day2.turns.length, 1);
assert.equal(day2.turns[0].events.length, 2);
assert.equal(day2.turns[0].continuedFrom, true);

fs.rmSync(dir, { recursive: true, force: true });
console.log('archive tests: cross-midnight split OK');
