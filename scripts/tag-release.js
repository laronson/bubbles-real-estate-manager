import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

if (git('status', '--porcelain').trim()) {
  console.error('Commit your changes before tagging a release.');
  process.exit(1);
}

const commit = git('rev-parse', 'HEAD').trim();
const { version } = JSON.parse(git('show', `${commit}:package.json`));
const lockfile = JSON.parse(git('show', `${commit}:package-lock.json`));

if (!version || version !== lockfile.version || version !== lockfile.packages?.['']?.version) {
  console.error('The version in package.json must match package-lock.json.');
  process.exit(1);
}

const tag = `v${version}`;
const result = spawnSync('git', ['tag', '--annotate', '--message', `Release ${tag}`, '--', tag, commit], {
  cwd,
  stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);

console.log(`Created ${tag}. Publish it with: git push origin ${tag}`);
