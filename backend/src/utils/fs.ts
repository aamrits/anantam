import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Reads and parses a JSON file, returning null if the file does not exist.
 */
export async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (error) {
    const nodeErr = error as NodeJS.ErrnoException;
    if (nodeErr.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/**
 * Atomically writes JSON to disk using a same-directory temporary file and rename.
 * Preserves any existing target file if serialization or writing fails.
 */
export async function writeJsonAtomic(
  filePath: string,
  data: unknown
): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });

  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  const tempFileName = `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const tempPath = path.join(dir, tempFileName);

  try {
    const handle = await fs.open(tempPath, 'w', 0o644);
    try {
      await handle.writeFile(serialized, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
