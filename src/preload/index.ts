import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AiConfigPublic,
  AiProvider,
  WriteCaptionArgs,
  CaptionFile,
  AccountPublic,
  AccountPreset,
  BulkScheduleRow,
  ContentTemplate,
  CredentialProvider,
  CredentialStatus,
  CreateTemplateInput,
  CreateWatchedFolderInput,
  FolderScanResult,
  GcResult,
  ImageFolderScanResult,
  ImagePostBulkRow,
  MetaConnectResult,
  MetaTokenRefreshResult,
  MetaUserTokenInfo,
  NavTarget,
  PostRecord,
  PostStatus,
  ProbedMedia,
  PublishProgressEvent,
  PublishStartArgs,
  PuffinAPI,
  S3ConfigPublic,
  SaveDraftArgs,
  SaveS3ConfigInput,
  ScheduleArgs,
  TemplateMode,
  TunnelMode,
  TunnelNamedConfigPublic,
  UpdateTemplateInput,
  UpdateWatchedFolderInput,
  WatchedFolder
} from '../shared/types';

const api: PuffinAPI = {
  getVersion: () => ipcRenderer.invoke('app:version'),
  ping: () => ipcRenderer.invoke('app:ping'),

  // v0.10.1：自動更新
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download') as Promise<boolean>,
    install: () => ipcRenderer.invoke('updates:install') as Promise<boolean>,
    onAvailable: (cb) => {
      const h = (_e: unknown, r: Parameters<typeof cb>[0]) => cb(r);
      ipcRenderer.on('updates:available', h);
      return () => ipcRenderer.removeListener('updates:available', h);
    },
    onProgress: (cb) => {
      const h = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p);
      ipcRenderer.on('updates:progress', h);
      return () => ipcRenderer.removeListener('updates:progress', h);
    },
    onDownloaded: (cb) => {
      const h = (_e: unknown, i: Parameters<typeof cb>[0]) => cb(i);
      ipcRenderer.on('updates:downloaded', h);
      return () => ipcRenderer.removeListener('updates:downloaded', h);
    },
    onError: (cb) => {
      const h = (_e: unknown, er: Parameters<typeof cb>[0]) => cb(er);
      ipcRenderer.on('updates:error', h);
      return () => ipcRenderer.removeListener('updates:error', h);
    }
  },

  accounts: {
    list: () => ipcRenderer.invoke('accounts:list') as Promise<AccountPublic[]>,
    listPresets: () => ipcRenderer.invoke('accounts:listPresets') as Promise<AccountPreset[]>,
    savePresets: (presets: AccountPreset[]) =>
      ipcRenderer.invoke('accounts:savePresets', presets) as Promise<boolean>,
    connectGoogle: () => ipcRenderer.invoke('accounts:connectGoogle') as Promise<AccountPublic>,
    cancelGoogleAuth: () => ipcRenderer.invoke('accounts:cancelGoogleAuth') as Promise<boolean>,
    connectMeta: () => ipcRenderer.invoke('accounts:connectMeta') as Promise<MetaConnectResult>,
    cancelMetaAuth: () => ipcRenderer.invoke('accounts:cancelMetaAuth') as Promise<boolean>,
    connectThreads: () => ipcRenderer.invoke('accounts:connectThreads') as Promise<{
      user: { id: string; username?: string; name?: string };
      threadsAccounts: AccountPublic[];
    }>,
    cancelThreadsAuth: () => ipcRenderer.invoke('accounts:cancelThreadsAuth') as Promise<boolean>,
    connectTikTok: () => ipcRenderer.invoke('accounts:connectTikTok') as Promise<AccountPublic>,
    cancelTikTokAuth: () => ipcRenderer.invoke('accounts:cancelTikTokAuth') as Promise<boolean>,
    disconnect: (id) => ipcRenderer.invoke('accounts:disconnect', id) as Promise<boolean>,
    testConnection: (accountId: number) =>
      ipcRenderer.invoke('accounts:testConnection', accountId) as Promise<{
        ok: boolean;
        displayName?: string;
        latencyMs: number;
        message: string;
      }>,
    debugMetaToken: (accountId: number) =>
      ipcRenderer.invoke('accounts:debugMetaToken', accountId) as Promise<{
        ok: boolean;
        data?: unknown;
        message: string;
      }>
  },

  engagement: {
    comments: (id) => ipcRenderer.invoke('engagement:comments', id),
    reply: (id, commentId, text) => ipcRenderer.invoke('engagement:reply', id, commentId, text),
    moderate: (id, commentId, action) =>
      ipcRenderer.invoke('engagement:moderate', id, commentId, action),
    conversations: (id) => ipcRenderer.invoke('engagement:conversations', id),
    send: (id, recipientId, text) => ipcRenderer.invoke('engagement:send', id, recipientId, text),
    getMetaConfigId: () => ipcRenderer.invoke('engagement:getMetaConfigId'),
    authorize: (platform, metaConfigId) =>
      ipcRenderer.invoke('engagement:authorize', platform, metaConfigId)
  },

  mcp: {
    status: () => ipcRenderer.invoke('mcp:status') as Promise<{ port: number; connectorAvailable: boolean }>,
    saveConnector: () => ipcRenderer.invoke('mcp:saveConnector') as Promise<string>
  },
  ai: {
    getConfig: () => ipcRenderer.invoke('ai:getConfig') as Promise<AiConfigPublic>,
    setConfig: (input: { provider: AiProvider; model: string; apiKey?: string }) =>
      ipcRenderer.invoke('ai:setConfig', input) as Promise<AiConfigPublic>,
    clearKey: () => ipcRenderer.invoke('ai:clearKey') as Promise<void>,
    writeCaption: (args: WriteCaptionArgs) => ipcRenderer.invoke('ai:writeCaption', args) as Promise<CaptionFile>,
    saveCaption: (videoPath: string, caption: CaptionFile, overwrite?: boolean) =>
      ipcRenderer.invoke('ai:saveCaption', videoPath, caption, overwrite) as Promise<string>
  },
  media: {
    probe: (filePath: string) =>
      ipcRenderer.invoke('media:probe', filePath) as Promise<ProbedMedia>,
    getPathForFile: (file: File): string => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
    openFileDialog: () => ipcRenderer.invoke('media:openFileDialog') as Promise<string | null>,
    pickCover: () => ipcRenderer.invoke('media:pickCover') as Promise<string | null>,
    captureCover: (videoPath: string, atSec: number) =>
      ipcRenderer.invoke('media:captureCover', videoPath, atSec) as Promise<string>
  },

  shortcuts: {
    onNavigate: (callback: (target: NavTarget) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, target: NavTarget) => callback(target);
      ipcRenderer.on('nav:goto', listener);
      return () => {
        ipcRenderer.removeListener('nav:goto', listener);
      };
    },
    onOpenFile: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('shortcut:openFile', listener);
      return () => {
        ipcRenderer.removeListener('shortcut:openFile', listener);
      };
    }
  },

  publish: {
    start: (args: PublishStartArgs) =>
      ipcRenderer.invoke('publish:start', args) as Promise<string>,
    cancel: (jobId: string) =>
      ipcRenderer.invoke('publish:cancel', jobId) as Promise<boolean>,
    onProgress: (callback: (event: PublishProgressEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, evt: PublishProgressEvent) =>
        callback(evt);
      ipcRenderer.on('publish:progress', listener);
      return () => {
        ipcRenderer.removeListener('publish:progress', listener);
      };
    },
    republish: (postId: number, mode: 'failedOnly' | 'all' = 'failedOnly') =>
      ipcRenderer.invoke('publish:republish', postId, mode) as Promise<string>
  },

  posts: {
    list: (filter?: { status?: PostStatus | 'all' }) =>
      ipcRenderer.invoke('posts:list', filter) as Promise<PostRecord[]>,
    get: (id: number) =>
      ipcRenderer.invoke('posts:get', id) as Promise<PostRecord | null>,
    saveDraft: (args: SaveDraftArgs) =>
      ipcRenderer.invoke('posts:saveDraft', args) as Promise<number>,
    delete: (id: number) =>
      ipcRenderer.invoke('posts:delete', id) as Promise<boolean>,
    retryTarget: (postId: number, platform: 'youtube' | 'facebook' | 'instagram' | 'threads') =>
      ipcRenderer.invoke('posts:retryTarget', postId, platform) as Promise<string>,
    fetchStats: (postId: number) =>
      ipcRenderer.invoke('posts:fetchStats', postId) as Promise<import('../shared/types').PostTargetRecord[]>
  },

  system: {
    getAutoLaunch: () =>
      ipcRenderer.invoke('system:getAutoLaunch') as Promise<boolean>,
    setAutoLaunch: (enabled: boolean) =>
      ipcRenderer.invoke('system:setAutoLaunch', enabled) as Promise<boolean>,
    getDataFolder: () => ipcRenderer.invoke('system:getDataFolder') as Promise<string>,
    openDataFolder: () => ipcRenderer.invoke('system:openDataFolder') as Promise<boolean>,
    getStats: () =>
      ipcRenderer.invoke('system:getStats') as Promise<{
        thumbnailCount: number;
        thumbnailBytes: number;
        transcodedCount: number;
        transcodedBytes: number;
        historyCount: number;
        dataFolder: string;
      }>,
    clearHistory: () => ipcRenderer.invoke('system:clearHistory') as Promise<number>,
    clearThumbnails: () =>
      ipcRenderer.invoke('system:clearThumbnails') as Promise<{ deleted: number; freedBytes: number }>,
    clearTranscoded: () =>
      ipcRenderer.invoke('system:clearTranscoded') as Promise<{ deleted: number; freedBytes: number }>,
    getVersion: () => ipcRenderer.invoke('system:getVersion') as Promise<string>,
    getLastGc: () => ipcRenderer.invoke('system:getLastGc') as Promise<GcResult | null>,
    runGcNow: () => ipcRenderer.invoke('system:runGcNow') as Promise<GcResult>,
    listMetaUserTokens: () =>
      ipcRenderer.invoke('system:listMetaUserTokens') as Promise<MetaUserTokenInfo[]>,
    refreshMetaTokens: () =>
      ipcRenderer.invoke('system:refreshMetaTokens') as Promise<MetaTokenRefreshResult[]>,
    deleteMetaUserToken: (fbUserId: string) =>
      ipcRenderer.invoke('system:deleteMetaUserToken', fbUserId) as Promise<boolean>,
    getAutoLaunchPermanentlyDisabled: () =>
      ipcRenderer.invoke('system:getAutoLaunchPermanentlyDisabled') as Promise<boolean>,
    setAutoLaunchPermanentlyDisabled: (value: boolean) =>
      ipcRenderer.invoke('system:setAutoLaunchPermanentlyDisabled', value) as Promise<boolean>,
    exportHistoryCsv: () =>
      ipcRenderer.invoke('system:exportHistoryCsv') as Promise<{ ok: boolean; path?: string; rows?: number; cancelled?: boolean }>,
    checkForUpdate: () =>
      ipcRenderer.invoke('system:checkForUpdate') as Promise<{
        latest: string;
        current: string;
        newer: boolean;
        downloadUrl?: string;
        releaseNotes?: string;
      }>,
    redownloadCloudflared: () =>
      ipcRenderer.invoke('system:redownloadCloudflared') as Promise<{
        ok: boolean;
        path?: string;
        bytes?: number;
        error?: string;
      }>,
    openDevTools: () => ipcRenderer.invoke('system:openDevTools') as Promise<boolean>
  },

  schedule: {
    create: (args: ScheduleArgs) =>
      ipcRenderer.invoke('schedule:create', args) as Promise<number>,
    cancel: (postId: number) =>
      ipcRenderer.invoke('schedule:cancel', postId) as Promise<boolean>,
    cancelPlatform: (postId: number, platform: string) =>
      ipcRenderer.invoke('schedule:cancelPlatform', postId, platform) as Promise<boolean>,
    setPlatformAccount: (postId: number, platform: string, accountId: number) =>
      ipcRenderer.invoke('schedule:setPlatformAccount', postId, platform, accountId) as Promise<boolean>,
    retime: (postId: number, at: number) =>
      ipcRenderer.invoke('schedule:retime', postId, at) as Promise<boolean>,
    duplicate: (postId: number, at: number) =>
      ipcRenderer.invoke('schedule:duplicate', postId, at) as Promise<number>,
    duplicateMany: (ids: number[], startAt: number, intervalHours: number) =>
      ipcRenderer.invoke('schedule:duplicateMany', ids, startAt, intervalHours) as Promise<number[]>,
    respace: (ids: number[], startAt: number, intervalHours: number) =>
      ipcRenderer.invoke('schedule:respace', ids, startAt, intervalHours) as Promise<number>,
    cancelAll: () =>
      ipcRenderer.invoke('schedule:cancelAll') as Promise<number>,
    list: () => ipcRenderer.invoke('schedule:list') as Promise<PostRecord[]>,
    scanFolder: (folderPath: string) =>
      ipcRenderer.invoke('schedule:scanFolder', folderPath) as Promise<FolderScanResult>,
    openFolderDialog: () =>
      ipcRenderer.invoke('schedule:openFolderDialog') as Promise<string | null>,
    bulkCreate: (rows: BulkScheduleRow[]) =>
      ipcRenderer.invoke('schedule:bulkCreate', rows) as Promise<number[]>,
    reschedule: (postId: number, scheduledAt: number) =>
      ipcRenderer.invoke('schedule:reschedule', postId, scheduledAt) as Promise<boolean>,
    scanImageFolder: (folderPath: string) =>
      ipcRenderer.invoke('schedule:scanImageFolder', folderPath) as Promise<ImageFolderScanResult>,
    bulkCreateImagePosts: (rows: ImagePostBulkRow[]) =>
      ipcRenderer.invoke('schedule:bulkCreateImagePosts', rows) as Promise<number[]>
  },

  watchers: {
    list: () => ipcRenderer.invoke('watchers:list') as Promise<WatchedFolder[]>,
    create: (input: CreateWatchedFolderInput) =>
      ipcRenderer.invoke('watchers:create', input) as Promise<number>,
    update: (input: UpdateWatchedFolderInput) =>
      ipcRenderer.invoke('watchers:update', input) as Promise<boolean>,
    delete: (id: number) => ipcRenderer.invoke('watchers:delete', id) as Promise<boolean>,
    pickFolder: () => ipcRenderer.invoke('watchers:pickFolder') as Promise<string | null>
  },

  templates: {
    list: (modeFilter?: TemplateMode) =>
      ipcRenderer.invoke('templates:list', modeFilter) as Promise<ContentTemplate[]>,
    get: (id: number) =>
      ipcRenderer.invoke('templates:get', id) as Promise<ContentTemplate | null>,
    create: (input: CreateTemplateInput) =>
      ipcRenderer.invoke('templates:create', input) as Promise<number>,
    update: (input: UpdateTemplateInput) =>
      ipcRenderer.invoke('templates:update', input) as Promise<boolean>,
    delete: (id: number) => ipcRenderer.invoke('templates:delete', id) as Promise<boolean>,
    duplicate: (id: number, newName?: string) =>
      ipcRenderer.invoke('templates:duplicate', id, newName) as Promise<number>,
    recordUse: (id: number) =>
      ipcRenderer.invoke('templates:recordUse', id) as Promise<boolean>
  },

  tunnel: {
    getMode: () => ipcRenderer.invoke('tunnel:getMode') as Promise<TunnelMode>,
    setMode: (mode: TunnelMode) =>
      ipcRenderer.invoke('tunnel:setMode', mode) as Promise<TunnelMode>,
    getNamedConfig: () =>
      ipcRenderer.invoke('tunnel:getNamedConfig') as Promise<TunnelNamedConfigPublic | null>,
    saveNamedConfig: (input: { token: string; publicHostname: string }) =>
      ipcRenderer.invoke('tunnel:saveNamedConfig', input) as Promise<TunnelNamedConfigPublic>,
    deleteNamedConfig: () =>
      ipcRenderer.invoke('tunnel:deleteNamedConfig') as Promise<boolean>,
    testNamed: (input: { token: string; publicHostname: string }) =>
      ipcRenderer.invoke('tunnel:testNamed', input) as Promise<{ ok: boolean; message: string }>,
    getNamedLocalPort: () =>
      ipcRenderer.invoke('tunnel:getNamedLocalPort') as Promise<number>,
    setNamedLocalPort: (port: number) =>
      ipcRenderer.invoke('tunnel:setNamedLocalPort', port) as Promise<number>,
    // v0.8.0：S3 相容物件儲存
    getS3Config: () =>
      ipcRenderer.invoke('tunnel:getS3Config') as Promise<S3ConfigPublic | null>,
    saveS3Config: (input: SaveS3ConfigInput) =>
      ipcRenderer.invoke('tunnel:saveS3Config', input) as Promise<S3ConfigPublic>,
    deleteS3Config: () =>
      ipcRenderer.invoke('tunnel:deleteS3Config') as Promise<boolean>,
    testS3: (input: SaveS3ConfigInput) =>
      ipcRenderer.invoke('tunnel:testS3', input) as Promise<{ ok: boolean; message: string }>
  },

  // v0.9.0：OAuth 憑證自帶
  credentials: {
    getStatus: () =>
      ipcRenderer.invoke('credentials:getStatus') as Promise<CredentialStatus[]>,
    save: (provider: CredentialProvider, jsonText: string) =>
      ipcRenderer.invoke('credentials:save', provider, jsonText) as Promise<CredentialStatus>,
    delete: (provider: CredentialProvider) =>
      ipcRenderer.invoke('credentials:delete', provider) as Promise<CredentialStatus>
  }
};

try {
  contextBridge.exposeInMainWorld('puffin', api);
} catch (error) {
  console.error('contextBridge expose failed:', error);
}
