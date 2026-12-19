#!/usr/bin/env node
// Experimental runtime only: pin the newest xodus-gaming/Proton CI snapshot whose artifacts
// haven't expired, and rewrite the base and DXVK locks to match it. Stable keeps its fixed pin.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const repository = 'xodus-gaming/Proton';
const work = path.resolve(process.argv[2] ?? 'pin');
if (fs.existsSync(work)) throw Error(`Refusing to reuse ${work}`);
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');

let pick;
const runs = JSON.parse(gh('api', `repos/${repository}/actions/runs?status=success&per_page=60`)).workflow_runs;
for (const run of runs) {
  const artifacts = JSON.parse(gh('api', `repos/${repository}/actions/runs/${run.id}/artifacts?per_page=100`)).artifacts
    .filter(artifact => !artifact.expired);
  const archive = artifacts.find(artifact => /^proton-[A-Za-z0-9._-]+-x86_64\.tar\.xz$/.test(artifact.name));
  const checksum = archive && artifacts.find(artifact => artifact.name === archive.name.replace(/\.tar\.xz$/, '.sha512sum'));
  if (archive && checksum) { pick = { run, archive: archive.name, checksum: checksum.name }; break; }
}
if (!pick) throw Error(`No ${repository} snapshot with unexpired artifacts was found`);
if (!/^[0-9a-f]{40}$/.test(pick.run.head_sha)) throw Error('Invalid snapshot commit');
console.log(`Newest available Proton snapshot: ${pick.archive} (run ${pick.run.id}, ${pick.run.head_sha})`);

fs.mkdirSync(work);
for (const name of [pick.archive, pick.checksum])
  execFileSync('gh', ['run', 'download', String(pick.run.id), '--repo', repository, '--name', name, '--dir', work], { stdio: 'inherit' });
execFileSync('sha512sum', ['-c', pick.checksum], { cwd: work, stdio: 'inherit' });
const listing = execFileSync('tar', ['-tJf', pick.archive], { cwd: work, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
const directory = listing[0].split('/')[0];
if (!/^proton-[A-Za-z0-9._-]+$/.test(directory) || listing.some(entry => entry.startsWith('/') || entry.split('/').includes('..') || entry.split('/')[0] !== directory))
  throw Error('Unsafe Proton snapshot layout');
execFileSync('tar', ['-xJf', pick.archive, `${directory}/version`, `${directory}/files/bin/wine`, `${directory}/files/bin/wineserver`], { cwd: work });
const base = path.join(work, directory);

const baseLock = json('scripts/runtime-base.lock.json');
Object.assign(baseLock, {
  repository, commit: pick.run.head_sha, runId: pick.run.id, archive: pick.archive, checksum: pick.checksum,
  archiveSha512: sha('sha512', fs.readFileSync(path.join(work, pick.archive))), directory,
  version: fs.readFileSync(path.join(base, 'version'), 'utf8').trim(),
  files: Object.fromEntries(['files/bin/wine', 'files/bin/wineserver'].map(file => [file, sha('sha256', fs.readFileSync(path.join(base, file)))])),
});
write('scripts/runtime-base.lock.json', baseLock);
const dxvkLock = json('scripts/runtime-dxvk.lock.json');
dxvkLock.baseProtonCommit = pick.run.head_sha;
write('scripts/runtime-dxvk.lock.json', dxvkLock);
const recipe = json('scripts/runtime-patches.lock.json');
recipe.dxvkSourceLockSha256 = sha('sha256', fs.readFileSync('scripts/runtime-dxvk.lock.json'));
write('scripts/runtime-patches.lock.json', recipe);
fs.rmSync(work, { recursive: true, force: true });
