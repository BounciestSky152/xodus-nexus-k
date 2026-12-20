// Packs release/linux-unpacked into a self-extracting installer:
// release/Xodus-Nexus-K-<version>-x86_64.sh and its .sha512sum.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { version: packageVersion } = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
// package.json holds semver, so release 0.0.49.1 is stored there as "0.0.49-1".
const version = packageVersion.replace(/^(\d+\.\d+\.\d+)-(\d+)$/, '$1.$2');
if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)) throw Error(`Unexpected version ${packageVersion}`);
// A bridge release ships this app under an older-style version that launchers
// without four-part support (0.0.50) can still see and install.
const bridge = process.env.NEXUS_BRIDGE_VERSION;
if (bridge && !/^\d+\.\d+\.\d+$/.test(bridge)) throw Error(`Unexpected bridge version ${bridge}`);
const release = path.join(root, 'release');
await fs.access(path.join(release, 'linux-unpacked', 'xodus-nexus'));
const installerVersion = bridge || version;
const name = `Xodus-Nexus-K-${installerVersion}-x86_64.sh`;
const header = (await fs.readFile(path.join(root, 'scripts', 'sh-installer-header.sh'), 'utf8')).replaceAll('@VERSION@', installerVersion);
if (!header.endsWith('\n__XODUS_NEXUS_K_PAYLOAD__\n')) throw Error('Installer header must end with the payload marker.');
const payload = execFileSync('sh', ['-c',
  'tar -cf - --owner=0 --group=0 -C "$1" --transform "s,^linux-unpacked,app," linux-unpacked -C "$2" icon.png | xz -T0 -6',
  'sh', release, path.join(root, 'assets')], { maxBuffer: 1024 ** 3 });
const output = path.join(release, name);
const bytes = Buffer.concat([Buffer.from(header), payload]);
await fs.writeFile(output, bytes, { mode: 0o755 });
await fs.writeFile(`${output}.sha512sum`, `${createHash('sha512').update(bytes).digest('hex')}  ${name}\n`);
console.log(`${output} (${(bytes.length / 1024 ** 2).toFixed(1)} MiB)`);
