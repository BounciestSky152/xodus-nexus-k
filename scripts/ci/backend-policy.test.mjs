import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { backendSourceArchiveArgs } from '../backend-source-archive.mjs';

test('backend is upstream Nexus backend 0.2.24 or newer at a pinned commit, plus only the Nexus K social patches', async () => {
  const lock = JSON.parse(await fs.readFile('assets/backend-source.lock.json', 'utf8'));
  assert.equal(lock.repository, 'https://github.com/domsvoboda/nexus-backend.git');
  const [major, minor, patch] = lock.version.split('.').map(Number);
  assert.ok(major > 0 || minor > 2 || (minor === 2 && patch >= 24), lock.version);
  assert.equal(lock.compatibility, 'linux-run-v25');
  assert.deepEqual(lock.patches.map(p => p.file), ['xodus-party-joinability.patch', 'xodus-party-kick.patch', 'xodus-message-photos.patch', 'xodus-game-invites.patch']);
  // The fixes the old recipe carried as patches (credentials, tickets, downloads) are part of the pinned source.
  // Nexus K's own patches stay in the social commands and never touch sign-in, licensing or downloads.
  for (const { file } of lock.patches) {
    const text = await fs.readFile(`assets/${file}`, 'utf8');
    for (const [, changed] of text.matchAll(/^diff --git a\/(\S+) /gm)) assert.match(changed, /^crates\/xodus-cli\/src\/commands\/native_social(?:_party|_session)?\.rs$/, `${file}: ${changed}`);
  }
});

test('backend build keeps the system keyring, runs the source test plan and checks the launcher contract', async () => {
  const build = await fs.readFile('scripts/build-backend.mjs', 'utf8');
  assert.ok(build.includes("'--no-default-features', '--features', 'xodus-cli/linux-keyring,xodus-service/linux-keyring'"));
  assert.ok(build.includes("path.join(source, 'scripts/test-plan.json')"));
  assert.ok(build.includes("['-p', 'xodus', 'xbox_auth_diagnostic_']"));
  for (const name of ['keyring-unlock', 'keyring-create', 'keyring-session-stop', 'game-activity', 'social']) assert.ok(build.includes(`'${name}'`), name);
  for (const flag of ['--progress-json', '--control-stdin', '--selected-content-id', '--download-limit-kib']) assert.ok(build.includes(`'${flag}'`), flag);
  assert.ok(build.includes('Nexus capabilities: update-recovery-v1'));
  const main = await fs.readFile('src/main/index.ts', 'utf8');
  assert.match(main, /if \(isBandwidthOnlyPatch\(patch\)\) \{ emitSnapshot\(\); return settings; \}/);
  assert.ok(main.indexOf('if (isBandwidthOnlyPatch(patch))') < main.indexOf('backend.setExternalRoot(settings.externalXodusRoot)'));
});

test('backend source and ordered patch hashes are locked', async () => {
  const lock = JSON.parse(await fs.readFile('assets/backend-source.lock.json', 'utf8'));
  assert.equal(lock.schema, 1);
  assert.match(lock.commit, /^[a-f0-9]{40}$/);
  assert.match(lock.cargoLockSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.patches.length, new Set(lock.patches.map(p => p.file)).size);
  for (const patch of lock.patches) {
    assert.match(patch.file, /^xodus-[a-z-]+\.patch$/);
    assert.equal(createHash('sha256').update(await fs.readFile(`assets/${patch.file}`)).digest('hex'), patch.sha256);
  }
});

test('backend workflow shell parses and resolves the locked toolchain', async () => {
  const require = createRequire(import.meta.url);
  const yaml = require('js-yaml');
  const workflow = yaml.load(await fs.readFile('.github/workflows/backend.yml', 'utf8'));
  const steps = workflow.jobs.build.steps;
  for (const step of steps) if (step.run) execFileSync('bash', ['-n', '-c', step.run], { stdio: 'pipe' });
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backend-workflow-test-'));
  try {
    const env = path.join(root, 'env');
    execFileSync('bash', ['-c', steps.find(step => step.name === 'Read pinned Rust version').run], { env: { ...process.env, GITHUB_ENV: env } });
    const lock = JSON.parse(await fs.readFile('assets/backend-source.lock.json', 'utf8'));
    assert.equal(await fs.readFile(env, 'utf8'), `BACKEND_RUST=${lock.rust}\n`);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('GNOME textual keyring regression uses only in-memory synthetic data', { skip: process.platform !== 'linux' }, () => {
  execFileSync('python3', ['scripts/keyring-textual-roundtrip.test.py'], { stdio: 'pipe' });
});

test('corresponding-source archive preserves nested target source directories', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backend-source-archive-'));
  try {
    const entries = ['source/.git/config', 'source/target/debug/binary', 'source/vendor/cc/src/target/apple.rs',
      'source/vendor/dependency/.git/reference', 'source/vendor/other/source/target/parser.rs',
      'source/vendor/other/source/.git/reference', 'source/crates/xodus/src/lib.rs', 'recipe/scripts/build-backend.mjs'];
    for (const name of entries) {
      await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await fs.writeFile(path.join(root, name), 'synthetic source');
    }
    const archive = path.join(root, 'source.tar.xz');
    execFileSync('tar', backendSourceArchiveArgs(archive, root));
    const listing = execFileSync('tar', ['-tJf', archive], { encoding: 'utf8' }).split('\n');
    for (const name of entries.slice(2)) assert.ok(listing.includes(name), `Missing ${name}`);
    for (const name of entries.slice(0, 2)) assert.ok(!listing.includes(name), `Unexpected ${name}`);
    const build = await fs.readFile('scripts/build-backend.mjs', 'utf8');
    assert.match(build, /command\('tar', backendSourceArchiveArgs\(/);
    assert.match(build, /copyFile\(path.join\(root, 'scripts\/backend-source-archive.mjs'\)/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
