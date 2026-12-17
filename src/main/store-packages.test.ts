import { describe, expect, it } from 'vitest';
import { encryptedPackage, parseFileUrls, parseStorePackageInfo, parseSyncUpdates, pickGamePackage } from './store-packages.js';

const esc = (xml: string) => xml.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const update = (id: string, uid: string, rev: string, secured: boolean) => `<UpdateInfo><ID>${id}</ID><Deployment/><IsLeaf>true</IsLeaf><Xml>${esc(`<UpdateIdentity UpdateID="${uid}" RevisionNumber="${rev}" /><Properties UpdateType="Software">${secured ? '<SecuredFragment />' : ''}</Properties>`)}</Xml></UpdateInfo>`;
const extended = (id: string, identifier: string, fileName: string, name: string) => `<Update><ID>${id}</ID><Xml>${esc(`<ExtendedProperties DefaultPropertiesLanguage="en" packageIdentityName="${name}" /><Files><File FileName="${fileName}" Digest="x" Size="1" Modified="2020-01-01T00:00:00Z" InstallerSpecificIdentifier="${identifier}" /></Files>`)}</Xml></Update>`;
const response = `<s:Envelope><s:Body><SyncUpdatesResponse><SyncUpdatesResult><NewUpdates>${
  update('1', 'aaaaaaaa-0000-0000-0000-000000000001', '1', true)
}${update('2', 'aaaaaaaa-0000-0000-0000-000000000002', '7', true)}${update('3', 'aaaaaaaa-0000-0000-0000-000000000003', '1', false)
}${update('4', 'aaaaaaaa-0000-0000-0000-000000000004', '2', true)}</NewUpdates><ExtendedUpdateInfo><Updates>${
  extended('1', 'Microsoft.VCLibs.140.00_14.0.30704.0_x64__8wekyb3d8bbwe', 'abc.appx', 'Microsoft.VCLibs.140.00')
}${extended('2', 'Contoso.Game_1.2.0.0_neutral_~_8wekyb3d8bbwe', 'def.appxbundle', 'Contoso.Game')
}${extended('4', 'Contoso.Game_1.1.0.0_x64__8wekyb3d8bbwe', 'old.appx', 'Contoso.Game')}</Updates></ExtendedUpdateInfo></SyncUpdatesResult></SyncUpdatesResponse></s:Body></s:Envelope>`;

describe('Store package downloads', () => {
  it('reads the Windows Update category from the catalog', () => {
    const info = parseStorePackageInfo({ Products: [{ DisplaySkuAvailabilities: [{ Sku: { Properties: { FulfillmentData: { WuCategoryId: '12345678-1234-1234-1234-1234567890ab', PackageFamilyName: 'Contoso.Game_8wekyb3d8bbwe' } } } }] }] });
    expect(info).toEqual({ wuCategoryId: '12345678-1234-1234-1234-1234567890ab', packageFamilyName: 'Contoso.Game_8wekyb3d8bbwe' });
    expect(() => parseStorePackageInfo({ Products: [{ DisplaySkuAvailabilities: [] }] })).toThrow();
  });
  it('pairs secured updates with files and picks the newest game package', () => {
    const files = parseSyncUpdates(response);
    expect(files.map(file => file.updateId)).toEqual(['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000004']);
    const pick = pickGamePackage(files, 'Contoso.Game_8wekyb3d8bbwe');
    expect(pick?.identifier).toBe('Contoso.Game_1.2.0.0_neutral_~_8wekyb3d8bbwe');
    expect(pick?.revision).toBe('7');
    expect(pickGamePackage(files)?.identityName).toBe('Contoso.Game');
  });
  it('spots encrypted packages and reads download links', () => {
    expect(encryptedPackage('x.EAppxBundle')).toBe(true);
    expect(encryptedPackage('x.appxbundle')).toBe(false);
    expect(parseFileUrls('<FileLocation><Url>http://tlu.dl.delivery.mp.microsoft.com/filestreamingservice/files/a?P1=1&amp;P2=2</Url></FileLocation>')).toEqual(['http://tlu.dl.delivery.mp.microsoft.com/filestreamingservice/files/a?P1=1&P2=2']);
  });
});

import { ownsGame } from './store-packages.js';
describe('UWP ownership', () => {
  const keys = new Map([
    ['BASE00000001', { bundled: [], families: ['compulsion.wehappyfew_abc'], titleIds: ['1111'] }],
    ['DELUXE000001', { bundled: ['BASE00000001'], families: [], titleIds: [] }],
    ['XBOXONE00001', { bundled: [], families: ['compulsion.wehappyfew.xbox_abc'], titleIds: ['1111'] }],
    ['OTHERGAME001', { bundled: [], families: ['other_abc'], titleIds: ['2222'] }],
  ]);
  it('accepts the product, a bundle, another edition or the console version', () => {
    expect(ownsGame('BASE00000001', ['BASE00000001'], keys)).toBe(true);
    expect(ownsGame('BASE00000001', ['DELUXE000001'], keys)).toBe(true);
    expect(ownsGame('BASE00000001', ['XBOXONE00001'], keys)).toBe(true);
    expect(ownsGame('BASE00000001', ['OTHERGAME001'], keys)).toBe(false);
  });
});

import { networkError } from './store-packages.js';
describe('network errors', () => {
  it('names the host and the real cause', () => {
    const failed = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', message: 'unable to get local issuer certificate' } });
    expect(networkError('fe3.delivery.mp.microsoft.com', failed).message).toBe("Couldn't reach fe3.delivery.mp.microsoft.com: its security certificate could not be verified (UNABLE_TO_GET_ISSUER_CERT_LOCALLY).");
    expect(networkError('x.test', Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })).message).toContain('could not be resolved');
  });
});
