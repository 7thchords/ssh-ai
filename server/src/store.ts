import fs from 'node:fs';
import path from 'node:path';
import type { DbShape } from './types.js';

const EMPTY: DbShape = {
  machines: [],
  credentials: [],
  providers: [],
  sessions: [],
  messages: [],
  runs: [],
  toolCalls: [],
  turns: [],
  issues: [],
};

export class Store {
  readonly dir: string;
  readonly file: string;
  data: DbShape;

  constructor(dir: string) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'db.json');
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as DbShape;
      } catch {
        this.data = structuredClone(EMPTY);
      }
    } else {
      this.data = structuredClone(EMPTY);
    }
    for (const key of Object.keys(EMPTY) as (keyof DbShape)[]) {
      if (!Array.isArray(this.data[key])) (this.data as any)[key] = [];
    }
    this.save();
  }

  save(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
}
