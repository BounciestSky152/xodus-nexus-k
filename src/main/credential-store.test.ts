import { afterEach, describe, expect, it } from 'vitest';
import { parseBackendHelp } from '../shared/utils';
import { credentialArgs, credentialEnvironment, credentialStore, selectCredentialStore } from './credential-store';

afterEach(() => selectCredentialStore('keyring'));

describe('credential store selection', () => {
  it('leaves every backend call unchanged with the keyring', () => {
    expect(credentialStore()).toBe('keyring');
    expect(credentialArgs('/b/xodus-cli', ['account', '--json'])).toEqual(['account', '--json']);
    expect(credentialEnvironment('/b/xodus-service', { NEXUS_CREDENTIAL_STORE: 'portable', A: '1' })).toEqual({ A: '1' });
  });
  it('sends the portable profile to the CLI as flags and to the service as variables', () => {
    selectCredentialStore('portable');
    expect(credentialArgs('/b/xodus-cli', ['--external-webview-stdio', 'login'])).toEqual(['--credential-store', 'portable', '--profile', 'nexus-k', '--external-webview-stdio', 'login']);
    expect(credentialEnvironment('/b/xodus-service', { A: '1' })).toEqual({ A: '1', NEXUS_CREDENTIAL_STORE: 'portable', NEXUS_CREDENTIAL_PROFILE: 'nexus-k' });
  });
  it('never touches help probes or other programs', () => {
    selectCredentialStore('portable');
    expect(credentialArgs('/b/xodus-cli', ['logout', '--help'])).toEqual(['logout', '--help']);
    expect(credentialArgs('/usr/bin/git', ['status'])).toEqual(['status']);
    expect(credentialEnvironment('/usr/bin/git', { A: '1' })).toEqual({ A: '1' });
  });
  it('hands the keyring the same environment object when there is nothing to change', () => {
    const env = { A: '1' }; expect(credentialEnvironment('/b/xodus-cli', env)).toBe(env);
  });
  it('skips the keyring check at startup with the portable profile', async () => {
    const { readFileSync } = await import('node:fs'); const { createContext, runInContext } = await import('node:vm'); const { transpileModule, ScriptTarget } = await import('typescript');
    const source = readFileSync('src/main/index.ts', 'utf8'), begin = source.indexOf('async function refreshInitialAccount()');
    const code = transpileModule(source.slice(begin, source.indexOf('\nasync function runAuth(', begin)), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
    let checked = false, refreshed = false;
    const context = createContext({ keyringSupport: { check: async () => { checked = true; return { state: 'locked', gameMode: true }; } }, authState: { running: false, stored: null }, shutdownStarted: false, refreshAccount: async () => { refreshed = true; }, emitSnapshot: () => {}, credentialStore: () => 'portable' });
    await runInContext(code + '\nrefreshInitialAccount()', context);
    expect(checked).toBe(false); expect(refreshed).toBe(true);
  });
  it('treats anything but portable as the keyring', () => {
    selectCredentialStore('something'); expect(credentialStore()).toBe('keyring');
  });
  it('detects backends that can use the portable profile', () => {
    expect(parseBackendHelp('Options:\n  --credential-store <PROVIDER>  Credential provider\n').portableCredentials).toBe(true);
    expect(parseBackendHelp('Options:\n  --external-webview-stdio\n').portableCredentials).toBe(false);
  });
});
