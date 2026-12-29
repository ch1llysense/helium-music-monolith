import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NotFoundError, ValidationError } from '../../../core/index.mjs';

function sanitizeId(raw) {
  const safe = String(raw || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!safe) throw new ValidationError('Invalid session id');
  return safe.slice(0, 64);
}

export class SessionRepository {
  constructor(dataDir) {
    this.dataDir = dataDir;
  }

  async ensureDir() {
    await mkdir(this.dataDir, { recursive: true });
  }

  async save(state) {
    await this.ensureDir();
    const id = sanitizeId(state.name || state.id || 'session');
    const record = { ...state, id, savedAt: new Date().toISOString() };
    const file = path.join(this.dataDir, `${id}.json`);
    await writeFile(file, JSON.stringify(record, null, 2), 'utf8');
    return { id, name: record.name, savedAt: record.savedAt };
  }

  async list() {
    await this.ensureDir();
    const entries = await readdir(this.dataDir);
    const items = [];
    for (const file of entries) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = await readFile(path.join(this.dataDir, file), 'utf8');
        const parsed = JSON.parse(raw);
        items.push({
          id: parsed.id || file.replace(/\.json$/, ''),
          name: parsed.name || file.replace(/\.json$/, ''),
          bpm: parsed.bpm,
          key: parsed.key,
          style: parsed.style,
          savedAt: parsed.savedAt || parsed.updatedAt,
        });
      } catch {
        // Ignore corrupt files
      }
    }
    return items.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  }

  async load(id) {
    await this.ensureDir();
    const safeId = sanitizeId(id);
    const file = path.join(this.dataDir, `${safeId}.json`);
    try {
      const raw = await readFile(file, 'utf8');
      return JSON.parse(raw);
    } catch {
      throw new NotFoundError(`Saved session "${safeId}" not found`);
    }
  }
}
