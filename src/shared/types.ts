export * from './xbox-social.js';
import type { XboxConversation, XboxFriend, XboxMessage, XboxMessageReceipt, XboxPeoplePage, XboxPlayerProfile, XboxRelationship, XboxRelationshipAction, XboxVoiceApi, XboxVoiceControlApi, XboxVoiceHostApi } from './xbox-social.js';
import type { StoreCollectionRequest } from './store-collections.js';
import type { FsrSettings } from './fsr.js';
export type Page = 'home' | 'store' | 'library' | 'downloads' | 'settings';

export interface BackendCapabilities {
  commands: string[];
  account: boolean;
  profile?: boolean;
  gameActivity?: boolean;
  achievements?: boolean;
  library?: boolean;
  login: boolean;
  externalAuth?: boolean;
  logout: boolean;
  download: boolean;
  streaming: boolean;
  streamingProgressJson?: boolean;
  streamingControls?: boolean;
  streamingBandwidthLimit?: boolean;
  /** `logout --accounts`: from backend 0.2.24, where plain `logout` signs out only the Store account. */
  logoutAccounts?: boolean;
  /** `logout --device`: sign out every account and forget this device's registration. */
  logoutDevice?: boolean;
  /** `login --player` / `logout --player`: a separate Xbox player next to the Store account. */
  playerAccount?: boolean;
  /** `--credential-store portable`: keep the sign-in in a private folder instead of the system keyring. */
  portableCredentials?: boolean;
  /** `login --locale`: the language of Microsoft's sign-in pages. */
  loginLocale?: boolean;
  packageSelection?: boolean;
  nativeSocial?: boolean;
  run: boolean;
  version?: string;
}

export interface AuthStatus {
  running: boolean;
  stored: boolean | null;
  username?: string;
  /** Separate Xbox player account, when one is signed in next to the Store account. */
  player?: string;
  gamertag?: string;
  avatarDataUrl?: string;
  subscription?: GamePassSubscription;
  lastResult?: 'success' | 'failed';
  lastAction?: 'login' | 'logout';
  note: string;
}

export interface GamePassSubscription {
  status: 'active' | 'none' | 'unknown';
  productIds: string[];
  checkedAt: string;
}

/** Lowest Game Pass plan whose Store license covers a game's PC package. */
export type GamePassTier = 'essential' | 'premium' | 'pc' | 'ultimate';

export interface BackendStatus {
  available: boolean;
  source: 'external' | 'managed' | 'none';
  binaryPath?: string;
  commit?: string;
  upstreamCommit?: string;
  updateAvailable: boolean;
  checking: boolean;
  updating: boolean;
  externalRoot: string;
  capabilities: BackendCapabilities;
  prerequisites: { git: boolean; cargo: boolean; rustc: boolean; protoc: boolean };
  blockReason?: string;
  linuxRunPatch?: string;
  version?: string;
  delivery?: 'release' | 'local';
  releaseAvailable?: boolean;
  releaseVersion?: string;
  phase?: string;
}

export type RuntimeChannel = 'stable' | 'experimental';

export interface RuntimeStatus {
  installed: boolean;
  checking: boolean;
  updating: boolean;
  runtimeRoot: string;
  name?: string;
  winePath?: string;
  commit?: string;
  upstreamCommit?: string;
  artifactName?: string;
  artifactExpiresAt?: string;
  artifactAvailable: boolean;
  // Prebuilt runtime with the Nexus xgameruntime patches, published on the
  // Xodus Nexus GitHub releases. Preferred over the official snapshot.
  nexusAvailable?: boolean;
  nexusName?: string;
  nexusVersion?: string;
  nexusChecking?: boolean;
  nexusError?: string;
  /** Stable Nexus releases, or upstream's experimental runtime (newest dependencies and unreleased fixes). */
  channel?: RuntimeChannel;
  prerequisites: { gh: boolean; authenticated: boolean; tar: boolean; sha512sum: boolean };
  phase?: string;
  error?: string;
}

export interface GameLaunchTools {
  dualSenseCompatibility?: boolean;
  /** Run this game with wine-pogue (Settings → Experimental UWP Mode). */
  experimentalUwp?: boolean;
  mangoHud: boolean;
  gamescope: boolean;
  gamescopeArgs: string;
  launchOptions: string;
  /** FSR 1 upscaling through gamescope, for any game. */
  fsr?: FsrSettings;
}

export interface Game {
  id: string;
  title: string;
  path: string;
  storeId?: string;
  publisher?: string;
  installedVersion?: string;
  packageName?: string;
  executable?: string;
  winePath?: string; // Legacy saved field; ignored for launch. The runtime is global.
  launchArgs?: string;
  launchTools?: GameLaunchTools;
  locale?: string;
  coverDataUrl?: string;
  coverUrl?: string; // Store box art, preferred over the installation's small logo.
  heroUrl?: string; // Wide Store artwork for the game detail panel.
  installState: 'ready' | 'incomplete' | 'imported';
  installMessage?: string;
  vcRedistEncrypted?: boolean;
  antiCheat?: {
    provider: 'Easy Anti-Cheat';
    executable?: string;
    encryptedTarget: boolean;
  };
  addedAt: string;
  /** Completion of a genuine new installation. Older profiles and imports have
   * no value, so presentation must not treat `addedAt` as proof of installation. */
  installedAt?: string;
}

export interface GameLaunchOptions {
  cloudSaves: boolean;
  cloudReason?: string;
  vcInstall: boolean;
  vcReason?: string;
}

export interface DownloadTask {
  id: string;
  kind?: 'install' | 'update' | 'content';
  gameId?: string;
  title: string;
  productId: string;
  selectedContentId?: string;
  selectionMarket?: string;
  destination: string;
  status: 'queued' | 'running' | 'paused' | 'complete' | 'failed' | 'cancelled';
  canPause?: boolean;
  controlPending?: boolean;
  cancelling?: boolean;
  progress: number | null;
  downloadedBytes?: number;
  totalBytes?: number;
  transferRate?: string;
  coverUrl?: string; // Store box art for the queued product, for the queue list.
  phase: string;
  log: string[];
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  error?: string;
}

export interface DownloadCancelOptions { deleteFilesAllowed: boolean; reason?: string }

export interface GameOperation {
  id: string;
  gameId: string;
  title: string;
  kind?: 'launch' | 'prerequisite';
  status: 'preparing' | 'running' | 'stopping' | 'complete' | 'failed';
  phase: string;
  log: string[];
  logPath?: string;
  startedAt: string;
  finishedAt?: string;
  error?: string;
}

export interface ExperimentalUwpStatus { installed: boolean; installing: boolean; version?: string; phase?: string; error?: string }

export interface Settings {
  /** Where the backend keeps the Microsoft sign-in; unset means the system keyring. */
  credentialStore?: 'keyring' | 'portable';
  /** Language of Microsoft's sign-in pages; unset follows the system language. */
  signInLocale?: string;
  /** Experimental UWP Mode: lets games opt in to wine-pogue. */
  experimentalUwp?: boolean;
  runtimeChannel?: RuntimeChannel;
  installRoot: string;
  market: string;
  parallelDownloads: number;
  downloadLimitMiB?: number;
  winePath: string;
  externalXodusRoot: string;
  runtimeRoot: string;
  verboseLogs: boolean;
  /** Pop up when a friend comes online. On unless turned off. */
  friendOnlineAlerts?: boolean;
  firstRunCompleted?: boolean;
  /** Global shortcut for the in-game overlay; empty turns it off. */
  overlayShortcut?: string;
}

export interface LauncherUpdate {
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  checking: boolean;
  checkedAt?: string;
  updating?: boolean;
  progress?: number;
  phase?: string;
  error?: string;
  canInstall?: boolean;
  restartRequired?: boolean;
  canRollback?: boolean;
}

export interface GameUpdate {
  checking: boolean;
  available?: boolean;
  latestVersion?: string;
  checkedAt?: string;
  error?: string;
}

export interface DiagnosticLog { name: string; content: string; truncated: boolean }

export interface KeyringStatus {
  state: 'ready' | 'locked' | 'stopped' | 'disabled' | 'missing' | 'needs-setup' | 'unavailable';
  gameMode: boolean;
  canStart: boolean;
  message: string;
}

export interface AppSnapshot {
  backend: BackendStatus;
  runtime: RuntimeStatus;
  games: Game[];
  downloads: DownloadTask[];
  settings: Settings;
  auth: AuthStatus;
  launcherUpdate?: LauncherUpdate;
  gameOperation?: GameOperation;
  gameUpdates?: Record<string, GameUpdate>;
  downloadProgressSupported?: boolean;
}

export interface InstallRequest {
  productId: string;
  title: string;
  destination: string;
  selectedContentId?: string;
  selectionMarket?: string;
}

export interface InstallChoice {
  productId: string;
  contentId: string;
  title: string;
  platform: string;
  packageFormat: string;
  kind: string;
  supported: boolean;
}

export interface InstallPlan {
  schema: 1;
  rootProductId: string;
  market: string;
  status: 'ready' | 'choice' | 'unavailable';
  choices: InstallChoice[];
}

export interface GameContentItem {
  productId: string;
  title: string;
  access?: 'owned' | 'gamepass';
  /** bundle: contains other add-ons, listed separately; license-only: nothing to download, the game checks the license. */
  status: 'installed' | 'available' | 'unlicensed' | 'unsupported' | 'bundle' | 'license-only';
  downloadBytes?: number;
  note: string;
}

export interface GameContentPlan {
  gameId: string;
  checkedAt: string;
  runtimeSupported?: boolean;
  items: GameContentItem[];
}

export interface CatalogProduct {
  productId: string;
  installProductId?: string;
  title: string;
  description: string;
  publisher?: string;
  posterUrl?: string;
  heroUrl?: string;
  storeUrl?: string;
  categories: string[];
  purchasePrice?: string;
  includedWith?: string;
  gamePassTier?: GamePassTier;
  releaseDate?: string;
  averageRating?: number;
  installability: 'supported' | 'unsupported' | 'unknown';
  packageFormat?: string;
  supportNote: string;
}

/** Public catalog data only, never an ownership/installation decision. */
export interface GameStoreDetails {
  productId: string;
  title: string;
  description: string;
  publisher?: string;
  heroUrl?: string;
  categories: string[];
  screenshots: string[];
  releaseDate?: string;
}

export interface GameActivity {
  status: 'available' | 'unavailable' | 'unsupported' | 'signed-out' | 'error';
  minutesPlayed?: number;
  lastPlayed?: string;
  partial?: boolean;
}

export interface GameAchievement {
  id: string;
  name: string;
  description: string;
  state: 'unlocked' | 'in-progress' | 'locked';
  secret: boolean;
  revoked: boolean;
  gamerscore?: number;
  iconUrl?: string;
  unlockedAt?: string;
  progress?: number;
}

/** An Xbox-style pop-up: an achievement, the session's achievement summary, an invite, or friends coming online. */
export interface NexusToast {
  id: string;
  kind: 'achievement' | 'summary' | 'invite' | 'game-invite' | 'friend-online';
  title: string;
  detail?: string;
  gamerscore?: number;
  iconUrl?: string;
  inviteId?: string;
}

export interface GameAchievements {
  status: 'available' | 'unavailable' | 'unsupported' | 'signed-out' | 'error';
  items?: GameAchievement[];
  partial?: boolean;
}

/** Public presence in the official PC Game Pass recent collection.
 * This is not an owned Library page and grants no account access. */
export interface RecentGamePassShelf {
  market: string;
  products: CatalogProduct[];
  fetchedAt: string;
  source: 'Microsoft Game Pass catalog';
  stale?: boolean;
}

export interface CatalogSearchResult {
  query: string;
  market: string;
  products: CatalogProduct[];
  cursor?: string;
  hasMore: boolean;
  fetchedAt: string;
  source: 'Microsoft Store';
}

export interface AccountLibraryPage {
  kind: 'all' | 'owned' | 'gamepass';
  products: (CatalogProduct & { access: 'owned' | 'gamepass' })[];
  accessByProductId: Record<string, 'owned' | 'gamepass'>;
  cursor?: string;
  checkedAt: string;
  skippedEntitlements?: number;
}

export interface LauncherApi {
  getSnapshot(): Promise<AppSnapshot>;
  refreshBackend(): Promise<BackendStatus>;
  checkBackendUpdate(): Promise<BackendStatus>;
  updateBackend(): Promise<void>;
  rebuildBackend(): Promise<void>;
  refreshRuntime(): Promise<RuntimeStatus>;
  checkRuntimeUpdate(): Promise<RuntimeStatus>;
  checkNexusRuntime(): Promise<RuntimeStatus>;
  installRuntime(): Promise<void>;
  installNexusRuntime(): Promise<void>;
  rollbackRuntimePreview(): Promise<void>;
  refreshAccount(): Promise<AuthStatus>;
  checkKeyring(): Promise<KeyringStatus>;
  startKeyring(): Promise<KeyringStatus>;
  checkLauncherUpdate(): Promise<LauncherUpdate | undefined>;
  installLauncherUpdate(): Promise<void>;
  restartLauncher(): Promise<void>;
  rollbackLauncherUpdate(): Promise<void>;
  checkGameUpdates(id?: string): Promise<void>;
  readDiagnosticLog(operationId: string): Promise<DiagnosticLog>;
  copyDiagnosticLog(operationId: string): Promise<void>;
  revealDiagnosticLog(operationId: string): Promise<void>;
  readBackendDiagnosticLog(): Promise<DiagnosticLog>;
  login(options?: { player?: boolean }): Promise<void>;
  /** Plain sign-out keeps this device registered; `device` also forgets it, `player` signs out only the Xbox player. */
  logout(options?: { player?: boolean; device?: boolean }): Promise<void>;
  searchCatalog(query: string, cursor?: string): Promise<CatalogSearchResult>;
  getFeaturedCatalog(): Promise<CatalogSearchResult>;
  getRecentGamePassShelf(): Promise<RecentGamePassShelf>;
  /** Official PC Game Pass "recently added" order (Store IDs, newest first). */
  getRecentGamePassOrder(): Promise<string[]>;
  getCatalogCollection(request: StoreCollectionRequest): Promise<CatalogSearchResult>;
  getAccountLibrary(kind: AccountLibraryPage['kind'], cursor?: string, refresh?: boolean): Promise<AccountLibraryPage>;
  startInstall(request: InstallRequest): Promise<string>;
  getInstallPlan(productId: string): Promise<InstallPlan>;
  getGameContent(id: string): Promise<GameContentPlan>;
  installGameContent(id: string, productId: string): Promise<string>;
  updateInstalledGame(id: string): Promise<string>;
  getDownloadCancelOptions(id: string): Promise<DownloadCancelOptions>;
  cancelDownload(id: string, mode?: 'keep' | 'delete-files'): Promise<void>;
  pauseDownload(id: string): Promise<void>;
  resumeDownload(id: string): Promise<void>;
  removeDownload(id: string): Promise<void>;
  clearFinishedDownloads(): Promise<void>;
  importGame(path?: string): Promise<Game | null>;
  updateGame(id: string, patch: Partial<Pick<Game, 'title' | 'executable' | 'launchArgs' | 'locale' | 'launchTools'>>): Promise<Game>;
  getGameLocales(id: string): Promise<string[]>;
  removeGame(id: string, mode: 'library' | 'delete-files'): Promise<void>;
  getGameLaunchOptions(id: string): Promise<GameLaunchOptions>;
  getGameDetails(id: string): Promise<GameStoreDetails | undefined>;
  getGameActivity(id: string, refresh?: boolean): Promise<GameActivity>;
  getGameAchievements(id: string, refresh?: boolean): Promise<GameAchievements>;
  /** Fresh achievements for the running game, pushed by the session watcher. */
  onGameAchievements(callback: (value: { gameId: string; achievements: GameAchievements }) => void): () => void;
  onNexusToast(callback: (toast: NexusToast | null) => void): () => void;
  dismissNexusToast(id: string): Promise<void>;
  launchGame(id: string): Promise<void>;
  createGameShortcut(id: string, destination: 'desktop' | 'applications'): Promise<string>;
  addToSteam(id?: string): Promise<string>;
  installGameVcRuntime(id: string): Promise<void>;
  cancelGame(): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  chooseDirectory(defaultPath?: string): Promise<string | null>;
  chooseFile(defaultPath?: string): Promise<string | null>;
  openPath(path: string): Promise<void>;
  onSnapshot(callback: (snapshot: AppSnapshot) => void): () => void;
  onOperationLog(callback: (entry: { scope: string; line: string }) => void): () => void;
  overlayHide(): Promise<void>;
  /** Opens the overlay now, even without a running game. */
  overlayShow(): Promise<void>;
  /** Re-registers the overlay shortcut so the desktop asks for it again; returns the grabbed key or ''. */
  overlayRebind(): Promise<string>;
  setRuntimeChannel(channel: RuntimeChannel): Promise<RuntimeStatus>;
  experimentalUwpStatus(): Promise<ExperimentalUwpStatus>;
  enableExperimentalUwp(): Promise<ExperimentalUwpStatus>;
  /** Downloads an owned unsupported (UWP) game from the Store and installs it with wine-pogue. */
  installUwpPackage(request: { productId?: string; title?: string }): Promise<Game | null>;
  disableExperimentalUwp(removeRunner: boolean): Promise<ExperimentalUwpStatus>;
  onExperimentalUwpStatus(listener: (status: ExperimentalUwpStatus) => void): () => void;
  overlayReset(): Promise<{ cleared: number; shortcut: string }>;
  overlaySystem(): Promise<{ session: 'wayland' | 'x11' | 'unknown'; desktop: 'kde' | 'gnome' | 'other'; command: string; canOpenSettings: boolean }>;
  openSystemShortcuts(): Promise<void>;
  overlayOpenLauncher(): Promise<void>;
  /** The shortcut currently grabbed for the overlay, or '' when none is. */
  overlayShortcut(): Promise<string>;
  onOverlayShown(callback: () => void): () => void;
  /** Copies a chosen video into the app's data and returns its media URL. */
  importBackgroundVideo(): Promise<string | null>;
  removeBackgroundVideo(): Promise<void>;
  importBackgroundImage(): Promise<string | null>;
  removeBackgroundImage(): Promise<void>;
  isDemoTour(): boolean;
  getXboxFriends(): Promise<XboxFriend[]>;
  getXboxInbox(): Promise<XboxConversation[]>;
  getXboxConversation(xuid: string): Promise<XboxMessage[]>;
  sendXboxMessage(account: string, xuid: string, text: string): Promise<XboxMessageReceipt>;
  /** Whether the installed backend can send photos (0.2.16 or newer). */
  canSendXboxPhotos(): Promise<boolean>;
  /** Opens a file picker; undefined when cancelled. The token sends this photo once. */
  pickXboxPhoto(): Promise<{ token: string; preview: string; width: number; height: number } | undefined>;
  sendXboxPhoto(account: string, xuid: string, token: string, text: string): Promise<XboxMessageReceipt>;
  /** A photo seen in a conversation, as a data URL. */
  getXboxPhoto(url: string): Promise<string>;
  /** The user's own soundboard sounds (built-ins live in the renderer). */
  listSoundboard(): Promise<{ id: string; name: string }[]>;
  /** Opens a file picker; undefined when cancelled. */
  addSoundboardSound(): Promise<{ id: string; name: string } | undefined>;
  removeSoundboardSound(id: string): Promise<void>;
  getXboxPlayerProfile(xuid: string): Promise<XboxPlayerProfile>;
  /** Xbox players matching a gamertag, friends or not. */
  searchXboxPeople(query: string): Promise<XboxPeoplePage>;
  getXboxRelationship(xuid: string): Promise<XboxRelationship>;
  /** Friend requests and other relationship changes; Xbox enforces who may do what. */
  changeXboxRelationship(account: string, xuid: string, action: XboxRelationshipAction): Promise<void>;
  /** The account Xbox social requests are bound to, or undefined when social is unavailable. */
  getXboxSocialAccount(): Promise<string | undefined>;
}
export interface LauncherApi extends XboxVoiceApi, XboxVoiceControlApi, XboxVoiceHostApi {}
