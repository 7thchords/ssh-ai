import fs from 'node:fs';
import path from 'node:path';
import type { Machine, Turn, TurnEvent } from './types.js';
import type { Store } from './store.js';

export function localDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function sanitizeName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'machine';
}

export function machineFolderName(machine: Machine): string {
  return `${sanitizeName(machine.name)}-${machine.id.slice(0, 8)}`;
}

function archiveRoot(store: Store): string {
  return path.join(store.dir, 'archive');
}

function machineFolderPath(store: Store, machine: Machine): string {
  return path.join(archiveRoot(store), machineFolderName(machine));
}

export function turnDates(turn: Turn): string[] {
  const dates = new Set<string>();
  for (const event of turn.events) {
    if (event.at) dates.add(localDateKey(event.at));
  }
  if (dates.size === 0) dates.add(localDateKey(turn.startedAt));
  return [...dates].sort();
}

function writeJson(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Splits a turn's events by local calendar date and upserts it into the
 * machine/day archive files. A turn that crosses midnight appears in both
 * day files with continuedFrom/continuedTo markers.
 */
export function archiveTurn(store: Store, machine: Machine, turn: Turn): void {
  const byDate = new Map<string, TurnEvent[]>();
  for (const event of turn.events) {
    const key = localDateKey(event.at || turn.startedAt);
    const list = byDate.get(key) ?? [];
    list.push(event);
    byDate.set(key, list);
  }
  if (byDate.size === 0) return;

  const folder = machineFolderPath(store, machine);
  fs.mkdirSync(folder, { recursive: true });

  const metaFile = path.join(folder, 'machine.json');
  writeJson(metaFile, { id: machine.id, name: machine.name, folder: machineFolderName(machine) });

  const dates = [...byDate.keys()].sort();
  for (const date of dates) {
    const file = path.join(folder, `${date}.json`);
    let doc: {
      date: string;
      machine: { id: string; name: string };
      turns: Array<Turn & { date: string; continuedFrom: boolean; continuedTo: boolean }>;
    } = {
      date,
      machine: { id: machine.id, name: machine.name },
      turns: [],
    };

    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        doc = {
          date: parsed.date || date,
          machine: parsed.machine || doc.machine,
          turns: Array.isArray(parsed.turns) ? parsed.turns : [],
        };
      } catch {
        /* keep a fresh document */
      }
    }

    const archived = {
      ...turn,
      events: byDate.get(date) ?? [],
      date,
      continuedFrom: dates.some((item) => item < date),
      continuedTo: dates.some((item) => item > date),
    };

    const index = doc.turns.findIndex((item) => item.id === turn.id);
    if (index >= 0) doc.turns[index] = archived;
    else doc.turns.push(archived);

    doc.turns.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    writeJson(file, doc);
  }
}

export interface RecordTreeMachine {
  machineId: string;
  machineName: string;
  folder: string;
  dates: Array<{ date: string; turns: number }>;
}

export function readRecordsTree(store: Store): RecordTreeMachine[] {
  const root = archiveRoot(store);
  if (!fs.existsSync(root)) return [];

  const result: RecordTreeMachine[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(root, entry.name);
    const metaFile = path.join(folder, 'machine.json');
    let meta: { id?: string; name?: string } = {};
    if (fs.existsSync(metaFile)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      } catch {
        meta = {};
      }
    }

    const dates: Array<{ date: string; turns: number }> = [];
    for (const file of fs.readdirSync(folder)) {
      const match = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(file);
      if (!match) continue;
      let turns = 0;
      try {
        const doc = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
        turns = Array.isArray(doc.turns) ? doc.turns.length : 0;
      } catch {
        turns = 0;
      }
      dates.push({ date: match[1], turns });
    }

    if (dates.length === 0) continue;
    dates.sort((a, b) => b.date.localeCompare(a.date));
    result.push({
      machineId: meta.id || entry.name,
      machineName: meta.name || entry.name,
      folder: entry.name,
      dates,
    });
  }

  return result.sort((a, b) => a.machineName.localeCompare(b.machineName));
}

export function readRecordDay(store: Store, machineId: string, date: string): unknown {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const tree = readRecordsTree(store);
  const machine = tree.find((item) => item.machineId === machineId) ?? tree.find((item) => item.folder === machineId);
  if (!machine) return null;
  const file = path.join(archiveRoot(store), machine.folder, `${date}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
