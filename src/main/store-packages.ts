/**
 * Downloads UWP/APPX Store packages for Experimental UWP Mode, the way Windows
 * does: the Store catalog gives the product's Windows Update category, and
 * Microsoft's Store delivery service (FE3) lists that category's packages and
 * hands out download links. The request shapes follow StoreLib
 * (https://github.com/StoreDev/StoreLib, MPL-2.0), sent with an anonymous
 * ticket: no account tokens leave the backend.
 */
import { X509Certificate, randomUUID } from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';

const CATALOG = 'https://displaycatalog.mp.microsoft.com/v7.0/products';
const FE3 = 'https://fe3.delivery.mp.microsoft.com/ClientWebService/client.asmx';
/** Update IDs a Windows 10 client reports as cached; FE3 expects them alongside the installed ones. */
const OTHER_CACHED = '10,17,2359977,5143990,5169043,5169047,8806526,9125350,9154769,10809856,23110995,23110996,23110999,23111000,23111001,23111002,23111003,23111004,24513870,28880263,30077688,30486944,30526991,30528442,30530496,30530501,30530504,30530962,30535326,30536242,30539913,30545142,30545145,30545488,30546212,30547779,30548797,30548860,30549262,30551160,30551161,30551164,30553016,30553744,30554014,30559008,30559011,30560006,30560011,30561006,30563261,30565215,30578059,30664998,30677904,30681618,30682195,30685055,30702579,30708772,30709591,30711304,30715418,30720106,30720273,30732075,30866952,30866964,30870749,30877852,30878437,30890151,30892149,30990917,31049444,31190936,31196961,31197811,31198836,31202713,31203522,31205442,31205557,31207585,31208440,31208451,31209591,31210536,31211625,31212713,31213588,31218518,31219420,31220279,31220302,31222086,31227080,31229030,31238236,31254198,31258008,36436779,36437850,36464012,41916569,47249982,47283134,58577027,58578040,58578041,58628920,59107045,59125697,59142249,60466586,60478936,66450441,66467021,66479051,75202978,77436021,77449129,85159569,90199702,90212090,96911147,97110308,98528428,98665206,98837995,98842922,98842977,98846632,98866485,98874250,98879075,98904649,98918872,98945691,98959458,98984707,100220125,100238731,100662329,100795834,100862457,103124811,103348671,104369981,104372472,104385324,104465831,104465834,104467697,104473368,104482267,104505005,104523840,104550085,104558084,104659441,104659675,104664678,104668274,104671092,104673242,104674239,104679268,104686047,104698649,104751469,104752478,104755145,104761158,104762266,104786484,104853747,104873258,104983051,105063056,105116588,105178523,105318602,105362613,105364552,105368563,105369591,105370746,105373503,105373615,105376634,105377546,105378752,105379574,105381626,105382587,105425313,105495146,105862607,105939029,105995585,106017178,106129726,106768485,107825194,111906429,115121473,115578654,116630363,117835105,117850671,118638500,118662027,118872681,118873829,118879289,118889092,119501720,119551648,119569538,119640702,119667998,119674103,119697201,119706266,119744627,119773746,120072697,120144309,120214154,120357027,120392612,120399120,120553945,120783545,120797092,120881676,120889689,120999554,121168608,121268830,121341838,121729951,121803677,122165810,125408034,127293130,127566683,127762067,127861893,128571722,128647535,128698922,128701748,128771507,129037212,129079800,129175415,129317272,129319665,129365668,129378095,129424803,129590730,129603714,129625954,129692391,129714980,129721097,129886397,129968371,129972243,130009862,130033651,130040030,130040032,130040033,130091954,130100640,130131267,130131921,130144837,130171030,130172071,130197218,130212435,130291076,130402427,130405166,130676169,130698471,130713390,130785217,131396908,131455115,131682095,131689473,131701956,132142800,132525441,132765492,132801275,133399034,134522926,134524022,134528994,134532942,134536993,134538001,134547533,134549216,134549317,134550159,134550214,134550232,134551154,134551207,134551390,134553171,134553237,134554199,134554227,134555229,134555240,134556118,134557078,134560099,134560287,134562084,134562180,134563287,134565083,134566130,134568111,134624737,134666461,134672998,134684008,134916523,135100527,135219410,135222083,135306997,135463054,135779456,135812968,136097030,136131333,136146907,136157556,136320962,136450641,136466000,136745792,136761546,136840245,138160034,138181244,138210071,138210107,138232200,138237088,138277547,138287133,138306991,138324625,138341916,138372035,138372036,138375118,138378071,138380128,138380194,138534411,138618294,138931764,139536037,139536038,139536039,139536040,140367832,140406050,140421668,140422973,140423713,140436348,140483470,140615715,140802803,140896470,141189437,141192744,141382548,141461680,141624996,141627135,141659139,141872038,141993721,142006413,142045136,142095667,142227273,142250480,142518788,142544931,142546314,142555433,142653044,143191852,143258496,143299722,143331253,143432462,143632431,143695326,144219522,144590916,145410436,146720405,150810438,151258773,151315554,151400090,151429441,151439617,151453617,151466296,151511132,151636561,151823192,151827116,151850642,152016572,153111675,153114652,153123147,153267108,153389799,153395366,153718608,154171028,154315227,154559688,154978771,154979742,154985773,154989370,155044852,155065458,155578573,156403304,159085959,159776047,159816630,160733048,160733049,160733050,160733051,160733056,164824922,164824924,164824926,164824930,164831646,164831647,164831648,164831650,164835050,164835051,164835052,164835056,164835057,164835059,164836898,164836899,164836900,164845333,164845334,164845336,164845337,164845341,164845342,164845345,164845346,164845349,164845350,164845353,164845355,164845358,164845361,164845364,164847387,164847388,164847389,164847390,164848328,164848329,164848330,164849448,164849449,164849451,164849452,164849454,164849455,164849457,164849461,164850219,164850220,164850222,164850223,164850224,164850226,164850227,164850228,164850229,164850231,164850236,164850237,164850240,164850242,164850243,164852242,164852243,164852244,164852247,164852248,164852249,164852250,164852251,164852254,164852256,164852257,164852258,164852259,164852260,164852261,164852262,164853061,164853063,164853071,164853072,164853075,168118980,168118981,168118983,168118984,168180375,168180376,168180378,168180379,168270830,168270831,168270833,168270834,168270835'.split(',');
const DEVICE = 'BranchReadinessLevel=CB;CurrentBranch=rs_prerelease;OEMModel=Virtual Machine;FlightRing=WIS;AttrDataVer=21;SystemManufacturer=Microsoft Corporation;InstallLanguage=en-US;OSUILocale=en-US;InstallationType=Client;FlightingBranchName=external;FirmwareVersion=Hyper-V UEFI Release v2.5;SystemProductName=Virtual Machine;OSSkuId=48;FlightContent=Branch;App=WU;OEMName_Uncleaned=Microsoft Corporation;AppVer=10.0.16184.1001;OSArchitecture=AMD64;SystemSKU=None;UpdateManagementGroup=2;IsFlightingEnabled=1;IsDeviceRetailDemo=0;TelemetryLevel=3;OSVersion=10.0.16184.1001;DeviceFamily=Windows.Desktop;';

export interface StorePackageInfo { wuCategoryId: string; packageFamilyName?: string }
export interface StorePackageFile { updateId: string; revision: string; identifier: string; fileName: string; identityName: string }

const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
const section = (text: string, name: string) => { const start = text.indexOf(`<${name}>`), end = text.indexOf(`</${name}>`, start); return start < 0 || end < 0 ? '' : text.slice(start, end); };

function envelope(action: string, to: string, body: string): string {
  const now = new Date(), later = new Date(now.getTime() + 5 * 60_000);
  return `<s:Envelope xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Header>`
    + `<a:Action s:mustUnderstand="1">http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService/${action}</a:Action>`
    + `<a:MessageID>urn:uuid:${randomUUID()}</a:MessageID><a:To s:mustUnderstand="1">${to}</a:To>`
    + `<o:Security s:mustUnderstand="1" xmlns:o="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">`
    + `<Timestamp xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"><Created>${now.toISOString()}</Created><Expires>${later.toISOString()}</Expires></Timestamp>`
    + `<wuws:WindowsUpdateTicketsToken wsu:id="ClientMSA" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" xmlns:wuws="http://schemas.microsoft.com/msus/2014/10/WindowsUpdateAuthorization">`
    + `<TicketType Name="MSA" Version="1.0" Policy="MBI_SSL"><User /></TicketType></wuws:WindowsUpdateTicketsToken></o:Security></s:Header><s:Body>${body}</s:Body></s:Envelope>`;
}

/**
 * Microsoft's update servers use certificates from Microsoft's own roots, which
 * Windows trusts but Linux and Node don't. Those roots are pinned here by their
 * SHA-1 thumbprints (Microsoft Root Certificate Authority 2011 and 2010) and
 * trusted only for these requests.
 */
const MICROSOFT_ROOTS = new Set(['8F:43:28:8A:D2:72:F3:10:3B:6F:B1:42:84:85:EA:30:14:C0:BC:FE', '3B:1E:FD:3A:66:EA:28:B1:66:97:39:47:03:A7:2C:A3:40:A0:5B:D5']);
const CERT_ERRORS = new Set(['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_GET_ISSUER_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_UNTRUSTED', 'DEPTH_ZERO_SELF_SIGNED_CERT']);
const extraRoots = new Map<string, Promise<string[]>>();

/** Turns Node's bare "fetch failed" into what actually went wrong. */
export function networkError(host: string, error: unknown): Error {
  const cause = (error as { cause?: { code?: string; message?: string } })?.cause ?? error as { code?: string; message?: string };
  const code = cause?.code ?? '';
  const reason = code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'the name could not be resolved'
    : code === 'ECONNREFUSED' || code === 'ECONNRESET' ? 'the connection was refused or reset'
    : code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || (error as Error)?.name === 'TimeoutError' ? 'it timed out'
    : CERT_ERRORS.has(code) ? 'its security certificate could not be verified'
    : cause?.message || (error as Error)?.message || 'unknown error';
  return Error(`Couldn't reach ${host}: ${reason}${code ? ` (${code})` : ''}.`, { cause: error });
}

/** Finds the Microsoft root the server's chain leads to and checks it against the pins. */
function microsoftRoot(host: string, fetcher: typeof fetch): Promise<string[]> {
  let job = extraRoots.get(host);
  if (!job) {
    job = (async () => {
      // Only reads the chain the server presents; nothing is sent over this connection.
      const top = await new Promise<tls.DetailedPeerCertificate>((resolve, reject) => {
        const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
          let cert = socket.getPeerCertificate(true);
          while (cert.issuerCertificate && cert.issuerCertificate !== cert && cert.issuerCertificate.fingerprint !== cert.fingerprint) cert = cert.issuerCertificate;
          socket.end(); resolve(cert);
        });
        socket.setTimeout(20_000, () => socket.destroy(Error('timed out')));
        socket.on('error', reject);
      });
      let root: X509Certificate;
      if (MICROSOFT_ROOTS.has(top.fingerprint)) root = new X509Certificate(top.raw);
      else {
        const issuerUrl = (top.infoAccess?.['CA Issuers - URI'] ?? []).find(url => /^https?:\/\/(www\.)?microsoft\.com\//i.test(url));
        if (!issuerUrl) throw Error(`${host} presented a certificate that doesn't lead to a known Microsoft root.`);
        const response = await fetcher(issuerUrl, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw Error(`Microsoft's root certificate could not be downloaded (HTTP ${response.status}).`);
        root = new X509Certificate(Buffer.from(await response.arrayBuffer()));
      }
      if (!MICROSOFT_ROOTS.has(root.fingerprint)) throw Error(`${host} uses a root certificate (${root.subject.split('\n').find(line => line.startsWith('CN=')) ?? 'unknown'}) that isn't one of Microsoft's pinned roots.`);
      return [root.toString()];
    })();
    job.catch(() => extraRoots.delete(host));
    extraRoots.set(host, job);
  }
  return job;
}

function postWithRoots(url: string, xml: string, roots: string[]): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const request = https.request(url, { method: 'POST', ca: [...tls.rootCertificates, ...roots], headers: { 'Content-Type': 'application/soap+xml; charset=utf-8', 'Content-Length': Buffer.byteLength(xml) }, timeout: 60_000 }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(Object.assign(Error('timed out'), { code: 'ETIMEDOUT' })));
    request.on('error', reject);
    request.end(xml);
  });
}

async function soap(fetcher: typeof fetch, url: string, xml: string): Promise<string> {
  const host = new URL(url).host;
  let result: { status: number; text: string };
  try {
    const response = await fetcher(url, { method: 'POST', headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' }, body: xml, signal: AbortSignal.timeout(60_000) });
    result = { status: response.status, text: await response.text() };
  } catch (error) {
    const code = (error as { cause?: { code?: string } })?.cause?.code ?? '';
    if (!CERT_ERRORS.has(code)) throw networkError(host, error);
    try { result = await postWithRoots(url, xml, await microsoftRoot(host, fetcher)); }
    catch (retry) { throw retry instanceof Error && retry.message.startsWith(host) ? retry : networkError(host, retry); }
  }
  if (result.status < 200 || result.status >= 300) throw Error(`Microsoft's Store delivery service refused the request (HTTP ${result.status}).`);
  return result.text;
}

/** The catalog's Windows Update category for a product (only UWP/APPX products have one). */
export function parseStorePackageInfo(json: unknown): StorePackageInfo {
  const product = (json as { Products?: unknown[]; Product?: unknown })?.Products?.[0] ?? (json as { Product?: unknown })?.Product;
  const skus = (product as { DisplaySkuAvailabilities?: { Sku?: { Properties?: { FulfillmentData?: { WuCategoryId?: unknown; PackageFamilyName?: unknown } } } }[] })?.DisplaySkuAvailabilities ?? [];
  for (const sku of skus) {
    const data = sku?.Sku?.Properties?.FulfillmentData;
    if (typeof data?.WuCategoryId === 'string' && /^[0-9a-f-]{36}$/i.test(data.WuCategoryId)) {
      const family = typeof data.PackageFamilyName === 'string' ? data.PackageFamilyName : (product as { Properties?: { PackageFamilyName?: unknown } })?.Properties?.PackageFamilyName;
      return { wuCategoryId: data.WuCategoryId, ...(typeof family === 'string' && family ? { packageFamilyName: family } : {}) };
    }
  }
  throw Error('Microsoft lists no downloadable UWP package for this game.');
}

/** Pairs SyncUpdates' secured updates with their file names. */
export function parseSyncUpdates(response: string): StorePackageFile[] {
  const text = unescape(response);
  const names = new Map<string, { identifier: string; fileName: string; identityName: string }>();
  for (const block of section(text, 'ExtendedUpdateInfo').split('<Update>').slice(1)) {
    const id = /<ID>(\d+)<\/ID>/.exec(block)?.[1];
    if (!id) continue;
    for (const tag of block.match(/<File\s[^>]*>/g) ?? []) {
      const file = attributes(tag);
      if (file.FileName && file.InstallerSpecificIdentifier) {
        const properties = attributes(/<ExtendedProperties\s[^>]*>/.exec(block)?.[0] ?? '');
        names.set(id, { identifier: file.InstallerSpecificIdentifier, fileName: file.FileName, identityName: properties.packageIdentityName || file.InstallerSpecificIdentifier.split('_')[0] });
        break;
      }
    }
  }
  const files: StorePackageFile[] = [];
  for (const block of section(text, 'NewUpdates').split('<UpdateInfo>').slice(1)) {
    if (!block.includes('SecuredFragment')) continue;
    const id = /<ID>(\d+)<\/ID>/.exec(block)?.[1];
    const identity = attributes(/<UpdateIdentity\s[^>]*>/.exec(block)?.[0] ?? '');
    const name = id ? names.get(id) : undefined;
    if (name && identity.UpdateID && identity.RevisionNumber) files.push({ updateId: identity.UpdateID, revision: identity.RevisionNumber, ...name });
  }
  return files;
}

const archRank = (identifier: string) => { const arch = identifier.split('_')[2]?.toLowerCase(); return ['neutral', 'x64', 'x86', 'arm64', 'arm'].indexOf(arch ?? ''); };
const versionKey = (identifier: string) => (identifier.split('_')[1] ?? '0').split('.').map(part => Number(part) || 0);
const newer = (a: number[], b: number[]) => { for (let i = 0; i < 4; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); return false; };
export const encryptedPackage = (fileName: string) => /\.e(appx|msix)(bundle)?$/i.test(fileName);

/** The game's own package (not a framework): newest version, bundle first, then x64, x86. */
export function pickGamePackage(files: StorePackageFile[], packageFamilyName?: string): StorePackageFile | undefined {
  const wanted = packageFamilyName?.split('_')[0]?.toLowerCase();
  const own = files.filter(file => /\.e?(appx|msix)(bundle)?$/i.test(file.fileName) && archRank(file.identifier) >= 0
    && (wanted ? file.identityName.toLowerCase() === wanted : !/^Microsoft\.(VCLibs|NET\.|UI\.Xaml|WinJS|DirectX)/i.test(file.identityName)));
  return own.sort((a, b) => {
    const va = versionKey(a.identifier), vb = versionKey(b.identifier);
    if (newer(va, vb)) return -1;
    if (newer(vb, va)) return 1;
    return archRank(a.identifier) - archRank(b.identifier);
  })[0];
}

export function parseFileUrls(response: string): string[] {
  return [...unescape(response).matchAll(/<Url>([^<]+)<\/Url>/g)].map(match => match[1].trim()).filter(url => url.startsWith('http://') || url.startsWith('https://'));
}

export class StorePackages {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async info(productId: string, market: string): Promise<StorePackageInfo> {
    const url = `${CATALOG}?bigIds=${encodeURIComponent(productId)}&market=${encodeURIComponent(market || 'US')}&languages=en-US,neutral&MS-CV=DGU1mcuYo0WMMp+F.1`;
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(30_000) }).catch(error => { throw networkError('displaycatalog.mp.microsoft.com', error); });
    if (!response.ok) throw Error(`The Store catalog did not answer (HTTP ${response.status}).`);
    return parseStorePackageInfo(await response.json());
  }

  async files(wuCategoryId: string): Promise<StorePackageFile[]> {
    const cookieResponse = await soap(this.fetcher, FE3, envelope('GetCookie', FE3,
      `<GetCookie xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><oldCookie></oldCookie><lastChange>2015-10-21T17:01:07.1472913Z</lastChange><currentTime>${new Date().toISOString()}</currentTime><protocolVersion>1.40</protocolVersion></GetCookie>`));
    const cookie = /<EncryptedData>([^<]+)<\/EncryptedData>/.exec(cookieResponse)?.[1];
    if (!cookie) throw Error('Microsoft\'s Store delivery service did not start a session.');
    const sync = await soap(this.fetcher, FE3, envelope('SyncUpdates', FE3,
      `<SyncUpdates xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><cookie><Expiration>2045-03-11T02:02:48Z</Expiration><EncryptedData>${cookie}</EncryptedData></cookie><parameters>`
      + `<ExpressQuery>false</ExpressQuery><InstalledNonLeafUpdateIDs>${[1, 2, 3, 11, 19, 544, 549, 2359974, 2359977, 5169044, 8788830, 23110993, 23110994, 54341900, 54343656, 59830006, 59830007, 59830008, 60484010, 62450018, 62450019, 62450020, 66027979, 66053150, 97657898, 98822896, 98959022, 98959023, 98959024, 98959025, 98959026, 104433538, 104900364, 105489019, 117765322, 129905029, 130040031, 132387090, 132393049, 133399034, 138537048, 140377312, 143747671, 158941041, 158941042, 158941043, 158941044, 159123858, 159130928, 164836897, 164847386, 164848327, 164852241, 164852246, 164852252, 164852253].map(id => `<int>${id}</int>`).join('')}</InstalledNonLeafUpdateIDs><OtherCachedUpdateIDs>${OTHER_CACHED.map(id => `<int>${id}</int>`).join('')}</OtherCachedUpdateIDs>`
      + `<SkipSoftwareSync>false</SkipSoftwareSync><NeedTwoGroupOutOfScopeUpdates>true</NeedTwoGroupOutOfScopeUpdates><FilterAppCategoryIds><CategoryIdentifier><Id>${wuCategoryId}</Id></CategoryIdentifier></FilterAppCategoryIds>`
      + `<TreatAppCategoryIdsAsInstalled>true</TreatAppCategoryIdsAsInstalled><AlsoPerformRegularSync>false</AlsoPerformRegularSync><ComputerSpec/><ExtendedUpdateInfoParameters><XmlUpdateFragmentTypes><XmlUpdateFragmentType>Extended</XmlUpdateFragmentType></XmlUpdateFragmentTypes><Locales><string>en-US</string><string>en</string></Locales></ExtendedUpdateInfoParameters>`
      + `<ClientPreferredLanguages><string>en-US</string></ClientPreferredLanguages><ProductsParameters><SyncCurrentVersionOnly>false</SyncCurrentVersionOnly><DeviceAttributes>${DEVICE}</DeviceAttributes><CallerAttributes>Interactive=1;IsSeeker=0;</CallerAttributes><Products/></ProductsParameters></parameters></SyncUpdates>`));
    return parseSyncUpdates(sync);
  }

  /** The package's download link (the largest file; the others are block maps). */
  async url(file: StorePackageFile): Promise<string> {
    const response = await soap(this.fetcher, `${FE3}/secured`, envelope('GetExtendedUpdateInfo2', `${FE3}/secured`,
      `<GetExtendedUpdateInfo2 xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><updateIDs><UpdateIdentity><UpdateID>${file.updateId}</UpdateID><RevisionNumber>${file.revision}</RevisionNumber></UpdateIdentity></updateIDs>`
      + `<infoTypes><XmlUpdateFragmentType>FileUrl</XmlUpdateFragmentType><XmlUpdateFragmentType>FileDecryption</XmlUpdateFragmentType></infoTypes><deviceAttributes>${DEVICE}</deviceAttributes></GetExtendedUpdateInfo2>`));
    const urls = parseFileUrls(response);
    if (!urls.length) throw Error('Microsoft did not provide a download link for this package.');
    // Block-map links come with the package link; the package is the largest file.
    // If sizes can't be read, block-map links are the 99-character ones.
    let best = urls.find(url => url.length !== 99) ?? urls[0], bestSize = -1;
    for (const url of urls) {
      const head = await this.fetcher(url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
      const size = Number(head?.headers.get('content-length') ?? -1);
      if (size > bestSize) { best = url; bestSize = size; }
    }
    return best;
  }
}

export type OwnershipKeys = Map<string, { bundled: string[]; families: string[]; titleIds: string[] }>;
/**
 * Whether one of the account's active products is this game: the same product,
 * a bundle containing it, or another product with the same package family or
 * Xbox title (another edition, or the console version of a Play Anywhere game).
 */
export function ownsGame(target: string, owned: string[], keys: OwnershipKeys): boolean {
  if (owned.includes(target)) return true;
  const wanted = keys.get(target);
  const families = new Set(wanted?.families ?? []), titles = new Set(wanted?.titleIds ?? []);
  return owned.some(id => {
    const key = keys.get(id);
    return Boolean(key && (key.bundled.includes(target) || key.families.some(family => families.has(family)) || key.titleIds.some(title => titles.has(title))));
  });
}
