import { contextBridge, ipcRenderer } from 'electron';
import type { Game, InstallRequest, LauncherApi, Settings } from '../shared/types.js';

// Demo fixtures live in the main process (src/shared/demo-data.ts) and are
// served over these same IPC channels when XODUS_DEMO=1, so the sandboxed
// preload stays a thin passthrough. Store pages always use the live
// Microsoft Store catalog. No real credentials, tokens or account data.
const api: LauncherApi = {
  getSnapshot: () => ipcRenderer.invoke('get-snapshot'),
  refreshBackend: () => ipcRenderer.invoke('backend-refresh'),
  checkBackendUpdate: () => ipcRenderer.invoke('backend-check-update'),
  updateBackend: () => ipcRenderer.invoke('backend-update'),
  rebuildBackend: () => ipcRenderer.invoke('backend-rebuild'),
  refreshRuntime: () => ipcRenderer.invoke('runtime-refresh'),
  checkRuntimeUpdate: () => ipcRenderer.invoke('runtime-check-update'),
  checkNexusRuntime: () => ipcRenderer.invoke('runtime-check-nexus'),
  installRuntime: () => ipcRenderer.invoke('runtime-install'),
  installNexusRuntime: () => ipcRenderer.invoke('runtime-install-nexus'),
  rollbackRuntimePreview: () => ipcRenderer.invoke('runtime-rollback-preview'),
  refreshAccount: () => ipcRenderer.invoke('account-refresh'),
  checkKeyring: () => ipcRenderer.invoke('keyring-check'),
  startKeyring: () => ipcRenderer.invoke('keyring-start'),
  checkLauncherUpdate: () => ipcRenderer.invoke('check-launcher-update'),
  installLauncherUpdate: () => ipcRenderer.invoke('install-launcher-update'),
  restartLauncher: () => ipcRenderer.invoke('restart-launcher'),
  rollbackLauncherUpdate: () => ipcRenderer.invoke('rollback-launcher-update'),
  checkGameUpdates: (id?: string) => ipcRenderer.invoke('check-game-updates', id),
  readDiagnosticLog: (id: string) => ipcRenderer.invoke('read-diagnostic-log', id),
  copyDiagnosticLog: (id: string) => ipcRenderer.invoke('copy-diagnostic-log', id),
  revealDiagnosticLog: (id: string) => ipcRenderer.invoke('reveal-diagnostic-log', id),
  readBackendDiagnosticLog: () => ipcRenderer.invoke('read-backend-diagnostic-log'),
  login: () => ipcRenderer.invoke('login'),
  logout: () => ipcRenderer.invoke('logout'),
  searchCatalog: (query: string, cursor?: string) => ipcRenderer.invoke('catalog-search', query, cursor),
  getFeaturedCatalog: () => ipcRenderer.invoke('catalog-featured'),
  getAccountLibrary: (kind, cursor, refresh) => ipcRenderer.invoke('account-library', kind, cursor, refresh),
  startInstall: (request: InstallRequest) => ipcRenderer.invoke('start-install', request),
  getInstallPlan: (productId: string) => ipcRenderer.invoke('install-plan', productId),
  getGameContent: id => ipcRenderer.invoke('game-content', id),
  installGameContent: (id, productId) => ipcRenderer.invoke('install-game-content', id, productId),
  updateInstalledGame: (id: string) => ipcRenderer.invoke('update-installed-game', id),
  getDownloadCancelOptions: (id: string) => ipcRenderer.invoke('download-cancel-options', id),
  cancelDownload: (id: string, mode?: 'keep' | 'delete-files') => ipcRenderer.invoke('cancel-download', id, mode),
  pauseDownload: (id: string) => ipcRenderer.invoke('pause-download', id),
  resumeDownload: (id: string) => ipcRenderer.invoke('resume-download', id),
  removeDownload: (id: string) => ipcRenderer.invoke('remove-download', id),
  clearFinishedDownloads: () => ipcRenderer.invoke('clear-finished-downloads'),
  importGame: (path?: string) => ipcRenderer.invoke('import-game', path),
  updateGame: (id: string, patch: Partial<Pick<Game, 'title' | 'executable' | 'launchArgs' | 'locale' | 'launchTools'>>) => ipcRenderer.invoke('update-game', id, patch),
  getGameLocales: (id: string) => ipcRenderer.invoke('game-locales', id),
  removeGame: (id: string, mode: 'library' | 'delete-files') => ipcRenderer.invoke('remove-game', id, mode),
  getGameLaunchOptions: (id: string) => ipcRenderer.invoke('game-launch-options', id),
  getGameDetails: (id: string) => ipcRenderer.invoke('game-details', id),
  getGameActivity: (id: string, refresh?: boolean) => ipcRenderer.invoke('game-activity', id, refresh),
  getGameAchievements: (id: string, refresh?: boolean) => ipcRenderer.invoke('game-achievements', id, refresh),
  onGameAchievements: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('game-achievements-changed', listener); return () => ipcRenderer.removeListener('game-achievements-changed', listener); },
  onNexusToast: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('nexus-toast', listener); return () => ipcRenderer.removeListener('nexus-toast', listener); },
  dismissNexusToast: (id: string) => ipcRenderer.invoke('nexus-toast-dismiss', id),
  launchGame: (id: string) => ipcRenderer.invoke('launch-game', id),
  createGameShortcut: (id, destination) => ipcRenderer.invoke('create-game-shortcut', id, destination),
  addToSteam: id => ipcRenderer.invoke('add-to-steam', id),
  installGameVcRuntime: (id: string) => ipcRenderer.invoke('install-game-vc-runtime', id),
  cancelGame: () => ipcRenderer.invoke('cancel-game'),
  updateSettings: (patch: Partial<Settings>) => ipcRenderer.invoke('update-settings', patch),
  chooseDirectory: (defaultPath?: string) => ipcRenderer.invoke('choose-directory', defaultPath),
  chooseFile: (defaultPath?: string) => ipcRenderer.invoke('choose-file', defaultPath),
  openPath: (target: string) => ipcRenderer.invoke('open-path', target),
  onSnapshot: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('snapshot', listener);
    return () => ipcRenderer.removeListener('snapshot', listener);
  },
  onOperationLog: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('operation-log', listener);
    return () => ipcRenderer.removeListener('operation-log', listener);
  },
  overlayHide: () => ipcRenderer.invoke('overlay-hide'),
  overlayShow: () => ipcRenderer.invoke('overlay-show'),
  overlayRebind: () => ipcRenderer.invoke('overlay-rebind'),
  setRuntimeChannel: (channel) => ipcRenderer.invoke('runtime-channel', channel),
  experimentalUwpStatus: () => ipcRenderer.invoke('experimental-uwp-status'),
  enableExperimentalUwp: () => ipcRenderer.invoke('experimental-uwp-enable'),
  installUwpPackage: (request) => ipcRenderer.invoke('experimental-uwp-install-package', request),
  disableExperimentalUwp: (removeRunner: boolean) => ipcRenderer.invoke('experimental-uwp-disable', removeRunner),
  onExperimentalUwpStatus: (callback) => {
    const listener = (_event: unknown, status: Parameters<typeof callback>[0]) => callback(status);
    ipcRenderer.on('experimental-uwp-status', listener);
    return () => ipcRenderer.removeListener('experimental-uwp-status', listener);
  },
  overlayReset: () => ipcRenderer.invoke('overlay-reset'),
  overlaySystem: () => ipcRenderer.invoke('overlay-system'),
  openSystemShortcuts: () => ipcRenderer.invoke('overlay-open-system-shortcuts'),
  overlayOpenLauncher: () => ipcRenderer.invoke('overlay-open-launcher'),
  overlayShortcut: () => ipcRenderer.invoke('overlay-shortcut'),
  onOverlayShown: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('overlay-shown', listener);
    return () => ipcRenderer.removeListener('overlay-shown', listener);
  },
  importBackgroundVideo: () => ipcRenderer.invoke('background-video-import'),
  removeBackgroundVideo: () => ipcRenderer.invoke('background-video-remove'),
  importBackgroundImage: () => ipcRenderer.invoke('background-image-import'),
  removeBackgroundImage: () => ipcRenderer.invoke('background-image-remove'),
  getXboxFriends: () => ipcRenderer.invoke('xbox-social-friends'),
  getXboxInbox: () => ipcRenderer.invoke('xbox-social-inbox'),
  getXboxConversation: xuid => ipcRenderer.invoke('xbox-social-conversation', xuid),
  sendXboxMessage: (account, xuid, text) => ipcRenderer.invoke('xbox-social-send', account, xuid, text),
  searchXboxPeople: query => ipcRenderer.invoke('xbox-people-search', query),
  getXboxPlayerProfile: xuid => ipcRenderer.invoke('xbox-player-profile', xuid),
  getXboxSocialAccount: () => ipcRenderer.invoke('xbox-social-account'),
  getXboxVoiceState: () => ipcRenderer.invoke('xbox-voice-state'),
  controlXboxVoice: command => ipcRenderer.invoke('xbox-voice-control', command),
  onXboxVoiceState: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('xbox-voice-state', listener); return () => ipcRenderer.removeListener('xbox-voice-state', listener); },
  xboxVoiceHostReady: () => ipcRenderer.invoke('xbox-voice-owner-ready'),
  publishXboxVoiceHostState: state => ipcRenderer.invoke('xbox-voice-owner-state', state),
  completeXboxVoiceHostCommand: (id, error) => ipcRenderer.invoke('xbox-voice-owner-complete', id, error),
  onXboxVoiceHostCommand: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('xbox-voice-owner-command', listener); return () => ipcRenderer.removeListener('xbox-voice-owner-command', listener); },
  getXboxParty: () => ipcRenderer.invoke('xbox-party-state'),
  startXboxParty: (offer, partyId) => ipcRenderer.invoke('xbox-party-start', offer, partyId),
  getXboxActiveParties: () => ipcRenderer.invoke('xbox-party-active'),
  leaveExistingXboxParty: id => ipcRenderer.invoke('xbox-party-leave-existing', id),
  confirmXboxParty: id => ipcRenderer.invoke('xbox-party-connected', id),
  leaveXboxParty: () => ipcRenderer.invoke('xbox-party-leave'),
  inviteXboxPartyFriend: xuid => ipcRenderer.invoke('xbox-party-invite', xuid),
  setXboxPartyJoinability: joinability => ipcRenderer.invoke('xbox-party-joinability', joinability),
  xboxVoiceAllowed: xuid => ipcRenderer.invoke('xbox-party-voice-policy', xuid),
  allowXboxMicrophone: () => ipcRenderer.invoke('xbox-party-microphone'),
  onXboxPartyState: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('xbox-party-state', listener); return () => ipcRenderer.removeListener('xbox-party-state', listener); },
  getXboxInvites: () => ipcRenderer.invoke('xbox-invites'),
  isXboxSocialLive: () => ipcRenderer.invoke('xbox-social-live'),
  acceptXboxPartyInvite: (offer, id) => ipcRenderer.invoke('xbox-party-accept', offer, id),
  onXboxInvitesChanged: callback => { const listener = (_event: Electron.IpcRendererEvent, value: any) => callback(value); ipcRenderer.on('xbox-invites', listener); return () => ipcRenderer.removeListener('xbox-invites', listener); },
  isDemoTour: () => process.env.XODUS_DEMO_TOUR === '1' && !process.env.XODUS_DEMO_CAPTURE_DIR,
};

contextBridge.exposeInMainWorld('launcher', api);
