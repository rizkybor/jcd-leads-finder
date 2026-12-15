import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CACHE_DIR = new URL('../.cache/', import.meta.url).pathname;

function cacheKey(query) {
  const hash = crypto.createHash('sha1').update(query).digest('hex').slice(0, 16);
  const today = new Date().toISOString().slice(0, 10);
  return `${today}_${hash}.json`;
}

/**
 * Cache harian per query — supaya reruns di hari yang sama (mis. saat testing
 * atau filter output) tidak menagih ulang request yang sama ke Google.
 */
export async function getCached(query) {
  const file = path.join(CACHE_DIR, cacheKey(query));
  if (!existsSync(file)) return null;
  try {
    const raw = await readFile(file, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setCached(query, data) {
  await mkdir(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, cacheKey(query));
  await writeFile(file, JSON.stringify(data, null, 2), 'utf-8');
}
