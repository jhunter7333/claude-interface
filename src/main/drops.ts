import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MAX = 20 * 1024 * 1024;

/** A pasted screenshot has no file behind it, so it is saved here and sent as a path (owner 9 Dec). Images only, 20 MB at most. */
export async function saveDrop(dir: string, data: ArrayBuffer, type: string, now: () => number = Date.now): Promise<string> {
  const ext = EXT[type];
  if (!ext) throw new Error('only images can be pasted');
  if (!data.byteLength || data.byteLength > MAX) throw new Error('image is empty or over 20 MB');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `paste-${now()}.${ext}`);
  await writeFile(path, Buffer.from(data), { mode: 0o600 });
  return path;
}
