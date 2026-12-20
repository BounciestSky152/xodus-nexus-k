#!/usr/bin/env node
// Experimental runtime, and stable once its pinned snapshot expires. xodus-gaming/Proton's CI artifacts expire after 90 days, so recover the
// locked Proton base from the newest published stable Nexus runtime instead: restore its original
// Wine loader, drop the old Nexus metadata, and let verify-runtime-base check the result against
// scripts/runtime-base.lock.json (same version file, same wine and wineserver binaries).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repository = 'domsvoboda/xodus-nexus';
const snapshot = path.resolve(process.argv[2] ?? 'snapshot');
if (fs.existsSync(snapshot)) throw Error(`Refusing to reuse ${snapshot}`);
const lock = JSON.parse(fs.readFileSync('scripts/runtime-base.lock.json', 'utf8'));
const releases = JSON.parse(execFileSync('gh', ['api', `repos/${repository}/releases?per_page=50`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
let pick;
for (const release of releases) {
  if (release.draft || release.prerelease) continue;
  const archive = release.assets.find(asset => /^xodus-nexus-runtime-[A-Za-z0-9._-]+-x86_64\.tar\.xz$/.test(asset.name));
  const checksum = archive && release.assets.find(asset => asset.name === archive.name.replace(/\.tar\.xz$/, '.sha512sum'));
  if (archive && checksum && (!pick || Date.parse(release.published_at) > Date.parse(pick.release.published_at)))
    pick = { release, archive: archive.name, checksum: checksum.name };
}
if (!pick) throw Error(`No stable Nexus runtime release found on ${repository}`);
console.log(`Recovering the Proton base from ${pick.archive} (${pick.release.tag_name})`);

fs.mkdirSync(snapshot);
for (const name of [pick.archive, pick.checksum])
  execFileSync('gh', ['release', 'download', pick.release.tag_name, '--repo', repository, '--pattern', name, '--dir', snapshot], { stdio: 'inherit' });
execFileSync('sha512sum', ['-c', pick.checksum], { cwd: snapshot, stdio: 'inherit' });
const listing = execFileSync('tar', ['-tJf', pick.archive], { cwd: snapshot, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
const top = listing[0].split('/')[0];
if (!/^xodus-nexus-runtime-[A-Za-z0-9._-]+$/.test(top) || listing.some(entry => entry.startsWith('/') || entry.split('/').includes('..') || entry.split('/')[0] !== top))
  throw Error('Unsafe Nexus runtime layout');
execFileSync('tar', ['-xJf', pick.archive], { cwd: snapshot });
fs.rmSync(path.join(snapshot, pick.archive));
const root = path.join(snapshot, top);
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'XODUS_NEXUS_PATCH.json'), 'utf8'));
if (metadata.baseProtonCommit !== lock.commit) throw Error(`${pick.archive} was built on Proton ${metadata.baseProtonCommit}, not the locked ${lock.commit}`);
const loader = path.join(root, 'files/bin/wine'), original = path.join(root, 'files/bin/wine.nexus-original');
if (!fs.lstatSync(original).isFile()) throw Error('The stable runtime has no original Wine loader');
fs.renameSync(original, loader);
fs.rmSync(path.join(root, 'XODUS_NEXUS_PATCH.json'));
// Nexus-only files that assembly writes exclusively; it recreates them.
fs.rmSync(path.join(root, 'files/share/xodus-nexus'), { recursive: true, force: true });
fs.renameSync(root, path.join(snapshot, lock.directory));
execFileSync('node', ['scripts/verify-runtime-base.mjs', path.join(snapshot, lock.directory)], { stdio: 'inherit' });
if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV,
  `PROTON_COMMIT=${lock.commit}\nbase_name=${lock.directory}\nsnapshot_archive=${lock.archive} (recovered from ${pick.archive})\n`);
