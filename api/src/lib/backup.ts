import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { AppError } from './errors.js';

/**
 * Encrypted database backups (CMSR-21; reused by the nightly backups in CMSR-82).
 * File layout: MAGIC(7) | salt(16) | iv(12) | AES-256-GCM ciphertext of a `pg_dump --format=custom` stream | auth tag(16).
 * The key is derived from APP_ENCRYPTION_KEY with scrypt, so a backup is unreadable without it.
 */
const MAGIC = Buffer.from('CMSRBK1');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

const deriveKey = (salt: Buffer): Buffer => scryptSync(config.APP_ENCRYPTION_KEY, salt, 32);

/** Writes an encrypted pg_dump of the current database into `dir` and returns the file path. */
export async function createEncryptedBackup(options: { dir?: string; prefix?: string; databaseUrl?: string } = {}): Promise<string> {
  const dir = path.resolve(options.dir ?? config.BACKUP_DIR);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, 'Z');
  const file = path.join(dir, `${options.prefix ?? 'backup'}-${stamp}-${randomBytes(3).toString('hex')}.cmsrbk`);

  const url = new URL(options.databaseUrl ?? config.DATABASE_URL);
  const args = [
    '--format=custom',
    '--no-owner',
    '--host', url.hostname,
    '--port', url.port || '5432',
    '--username', decodeURIComponent(url.username),
    '--dbname', url.pathname.slice(1),
  ];
  // The password goes through the environment, never the command line (visible in `ps`).
  const dump = spawn('pg_dump', args, {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  dump.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const exited = new Promise<number>((resolve, reject) => {
    dump.on('error', reject);
    dump.on('close', (code) => resolve(code ?? 1));
  });

  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(salt), iv);
  const out = createWriteStream(file, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, iv]));

  try {
    await pipeline(dump.stdout, cipher, out, { end: false });
    const code = await exited;
    if (code !== 0) throw new Error(`pg_dump exited with code ${code}: ${stderr.trim().slice(0, 300)}`);
    await new Promise<void>((resolve, reject) => out.end(cipher.getAuthTag(), (error?: Error | null) => (error ? reject(error) : resolve())));
  } catch (error) {
    out.destroy();
    await rm(file, { force: true });
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppError(500, 'BACKUP_FAILED', `The database backup failed, nothing was changed: ${reason}`);
  }
  return file;
}

/** Decrypts a backup written by `createEncryptedBackup` to `destination` (a pg_restore-ready custom-format dump). */
export async function decryptBackup(file: string, destination: string): Promise<void> {
  const data = await readFile(file);
  if (data.length < MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new AppError(422, 'BACKUP_INVALID', 'Not a CMSR backup file');
  }
  const salt = data.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = data.subarray(MAGIC.length + SALT_LEN, MAGIC.length + SALT_LEN + IV_LEN);
  const tag = data.subarray(data.length - TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(salt), iv);
  decipher.setAuthTag(tag);
  const body = data.subarray(MAGIC.length + SALT_LEN + IV_LEN, data.length - TAG_LEN);
  await pipeline(Readable.from([body]), decipher, createWriteStream(destination, { mode: 0o600 }));
}
