#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Writable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log(`Usage: ./scripts/snapshot-production-db.js [output-directory]

Reads MONGODB_URI and MONGODB_DATABASE from the project's .env file.
Requires Node.js 22+ and MongoDB Database Tools (mongodump) on PATH.
Defaults to .db-backups/ in the project (ignored by Git).
Creates a private, timestamped .archive.gz file; never restores or deletes data.
A logical dump during writes is not guaranteed to represent one point in time.`);
  process.exit(0);
}

let workDirectory;
let child;
let interrupted;
const onSignal = (signal) => {
  interrupted = signal;
  child?.kill(signal);
};
process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);
process.umask(0o077);

try {
  if (args.length > 1 || args[0]?.startsWith('-')) {
    throw new Error('Usage: ./scripts/snapshot-production-db.js [output-directory]');
  }
  let settings;
  try {
    settings = parseEnv(await readFile(path.join(projectRoot, '.env'), 'utf8'));
  } catch {
    throw new Error('Cannot read the project .env file. Set MONGODB_URI and MONGODB_DATABASE there.');
  }
  const uri = settings.MONGODB_URI?.trim();
  const database = settings.MONGODB_DATABASE?.trim();
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
    throw new Error('Set a valid MONGODB_URI in the project .env file.');
  }
  if (!database || !/^[A-Za-z0-9_-]+$/.test(database)) {
    throw new Error('MONGODB_DATABASE in .env must contain only letters, digits, underscores, or hyphens.');
  }

  const outputDirectory = path.resolve(args[0] || path.join(projectRoot, '.db-backups'));
  await mkdir(outputDirectory, { recursive: true, mode: 0o700 });
  const resolvedOutput = await realpath(outputDirectory);

  workDirectory = await mkdtemp(path.join(resolvedOutput, '.snapshot-'));
  await chmod(workDirectory, 0o700);
  const configPath = path.join(workDirectory, 'mongodump.yml');
  const archivePath = path.join(workDirectory, 'snapshot.archive.gz');
  // JSON string quoting is valid YAML and keeps credentials out of process arguments.
  await writeFile(configPath, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 });
  if (interrupted) throw new Error('Snapshot interrupted.');
  console.log(`Backing up ${database}...`);
  await new Promise((resolve, reject) => {
    child = spawn('mongodump', [
      `--config=${configPath}`, `--db=${database}`, `--archive=${archivePath}`, '--gzip',
    ], { stdio: 'ignore' });
    // Do not forward tool output: connection failures can expose credentials.
    child.once('error', (error) => reject(new Error(error.code === 'ENOENT'
      ? 'mongodump is not installed or is not on PATH. Install MongoDB Database Tools.'
      : 'Could not start mongodump.')));
    child.once('close', (code, signal) => {
      child = undefined;
      if (code === 0) resolve();
      else reject(new Error(`mongodump failed (${signal || `exit ${code}`}). Check .env, database permissions, and Atlas network access.`));
    });
  });
  if (interrupted) throw new Error('Snapshot interrupted.');
  if ((await stat(archivePath)).size === 0) throw new Error('mongodump produced an empty archive.');
  let uncompressedBytes = 0;
  await pipeline(createReadStream(archivePath), createGunzip(), new Writable({
    write(chunk, encoding, callback) { uncompressedBytes += chunk.length; callback(); },
  }));
  if (!uncompressedBytes) throw new Error('The compressed archive contains no data.');
  if (interrupted) throw new Error('Snapshot interrupted.');
  await chmod(archivePath, 0o600);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = path.basename(workDirectory).slice('.snapshot-'.length);
  const destination = path.join(resolvedOutput, `${timestamp}-production-${suffix}.archive.gz`);
  await rename(archivePath, destination);
  console.log(`Snapshot saved: ${destination}`);
  console.log('Verified gzip integrity. A dump during writes may not represent a single point in time.');
} catch (error) {
  // Only our own messages are safe to display; filesystem errors may contain paths.
  console.error(`Snapshot failed: ${error.code ? 'Could not read or write the snapshot files. Check directory permissions and available space.' : error.message}`);
  process.exitCode = interrupted === 'SIGINT' ? 130 : interrupted ? 143 : 1;
} finally {
  if (workDirectory) await rm(workDirectory, { recursive: true, force: true });
  process.off('SIGINT', onSignal);
  process.off('SIGTERM', onSignal);
}
