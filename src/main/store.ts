import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppData } from '../shared/types';

const empty = (): AppData => ({ sessions: {}, setups: [] });

/** App data in one JSON file, written atomically (tmp + rename). */
export class Store {
  private data: AppData;
  private readonly file: string;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, 'data.json');
    try {
      const d = JSON.parse(readFileSync(this.file, 'utf8'));
      this.data = { ...empty(), ...d };
    } catch { this.data = empty(); }
  }
  get(): AppData { return this.data; }
  update(fn: (d: AppData) => void): void {
    fn(this.data);
    writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2));
    renameSync(this.file + '.tmp', this.file);
  }
}
