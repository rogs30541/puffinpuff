/**
 * v0.17.0：MCP 連接器用的本機控制服務
 *
 * 只聽 127.0.0.1:39890，每個請求都要帶 X-Puffin-Token（存在使用者資料夾 mcp-token.txt，
 * 連接器自己去讀）；瀏覽器網頁讀不到這個檔，所以別的網站沒辦法冒用。
 *
 * POST /command {action, params} → {ok:true, data} 或 {ok:false, error}
 */
import { app, BrowserWindow } from 'electron';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { basename, isAbsolute, join } from 'node:path';
import { listAccounts, getAccountById } from './accountsRepo';
import { listPresets } from './presetsRepo';
import { getPost, listPosts } from './postsRepo';
import { cancelScheduledPost, createScheduledPost, retimeScheduledPost } from './scheduler';
import { isYouTubeShort, probeMedia, validateForPlatforms } from './mediaProbe';
import { findCaptionFor } from './captionReader';
import { importCover } from './covers';
import { getAiConfig } from './aiWriter';
import { getRunningJobs, startPublishJob } from '../ipc/publishHandlers';
import { saveCaptionBeside } from '../ipc/aiHandlers';
import { applyCaption, type CaptionFile } from '../../shared/captionFile';
import {
  DEFAULT_PUBLISH_CONTENT,
  accountLabel,
  isPlatformOn,
  normalizePublishContent,
  platformState,
  substituteTitleFilename,
  type Platform,
  type Privacy,
  type PublishContent
} from '../../shared/types';

export const CONTROL_PORT = 39890;
const TOKEN_FILE = 'mcp-token.txt';
const MAX_BODY = 1024 * 1024;

let server: http.Server | null = null;
let token = '';

function loadToken(): string {
  const p = join(app.getPath('userData'), TOKEN_FILE);
  try {
    if (existsSync(p)) {
      const t = readFileSync(p, 'utf8').trim();
      if (t.length >= 32) return t;
    }
  } catch {
    /* 重產 */
  }
  const t = randomBytes(24).toString('hex');
  writeFileSync(p, t, 'utf8');
  return t;
}

function tokenOk(given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

class UserError extends Error {}

/* ---------------- 共用 ---------------- */

const SHOWN_PLATFORMS: Platform[] = ['youtube', 'tiktok', 'facebook', 'instagram', 'threads'];

function needVideo(p: unknown): string {
  const v = String(p ?? '');
  if (!v || !isAbsolute(v)) throw new UserError('videoPath 要給影片的完整路徑');
  if (!existsSync(v)) throw new UserError(`找不到影片：${v}`);
  return v;
}

function youtubeAccount(id: unknown): number {
  const yt = listAccounts().filter((a) => a.platform === 'youtube');
  if (yt.length === 0) throw new UserError('還沒有連結 YouTube 帳號，請先在 App「帳號」頁連線');
  if (id === undefined || id === null || id === '') {
    if (yt.length === 1) return yt[0].id;
    throw new UserError(`有 ${yt.length} 個 YouTube 頻道，請用 list_accounts 查到 id 後指定 youtubeAccountId`);
  }
  const acc = getAccountById(Number(id));
  if (!acc || acc.platform !== 'youtube') throw new UserError(`youtubeAccountId ${id} 不是 YouTube 帳號`);
  return acc.id;
}

interface ContentParams {
  videoPath: string;
  title?: string;
  description?: string;
  hashtags?: string;
  privacy?: Privacy;
  youtubeAccountId?: number;
  coverPath?: string;
  useCaptionFile?: boolean;
}

/** 從 MCP 參數組出發布內容：品牌預設 → 同檔名貼文檔 → 這次直接給的欄位 */
async function buildContent(p: ContentParams): Promise<{ content: PublishContent; captionPath?: string }> {
  const videoPath = needVideo(p.videoPath);
  const fileName = basename(videoPath);
  let content: PublishContent = normalizePublishContent(structuredClone(DEFAULT_PUBLISH_CONTENT));
  content.common.title = substituteTitleFilename(content.common.title, fileName);
  let captionPath: string | undefined;
  if (p.useCaptionFile !== false) {
    const found = findCaptionFor(videoPath);
    if (found) {
      content = applyCaption(content, found.caption);
      captionPath = found.captionPath;
    }
  }
  if (p.title !== undefined) content.common.title = String(p.title);
  if (p.description !== undefined) content.common.description = String(p.description);
  if (p.hashtags !== undefined) content.common.hashtags = String(p.hashtags);
  if (p.privacy === 'public' || p.privacy === 'private') content.common.privacy = p.privacy;
  if (!content.common.title.trim()) throw new UserError('標題是空的：給 title，或在影片旁放同檔名貼文檔');
  if (content.common.title.length > 100) throw new UserError(`YouTube 標題最多 100 字，現在 ${content.common.title.length} 字`);
  const yt = { ...content.perPlatform.youtube, enabled: true, accountId: youtubeAccount(p.youtubeAccountId) };
  if (p.coverPath) {
    if (!isAbsolute(p.coverPath) || !existsSync(p.coverPath)) throw new UserError(`找不到封面圖：${p.coverPath}`);
    yt.coverPath = await importCover(p.coverPath);
  }
  // 目前只發 YouTube：其他平台一律關
  for (const k of Object.keys(content.perPlatform) as Platform[]) {
    content.perPlatform[k] = k === 'youtube' ? yt : { ...content.perPlatform[k], enabled: false };
  }
  return { content: normalizePublishContent(content), captionPath };
}

function postSummary(id: number) {
  const p = getPost(id);
  if (!p) return null;
  return {
    id: p.id,
    status: p.status,
    title: p.title,
    file: p.fileName,
    scheduledAt: p.scheduledAt ? new Date(p.scheduledAt).toISOString() : null,
    jobId: p.jobId
  };
}

function parseTime(v: unknown): number {
  const t = typeof v === 'number' ? v : Date.parse(String(v ?? ''));
  if (!Number.isFinite(t)) throw new UserError('scheduledAt 看不懂：請用 ISO 時間，例如 2026-12-30T20:00:00+08:00');
  if (t < Date.now() + 60_000) throw new UserError('排程時間要在一分鐘之後');
  return t;
}

/* ---------------- 動作 ---------------- */

type Handler = (params: Record<string, unknown>) => unknown | Promise<unknown>;

const ACTIONS: Record<string, Handler> = {
  get_status: () => ({
    app: 'PuffinPuff',
    version: app.getVersion(),
    platforms: Object.fromEntries(SHOWN_PLATFORMS.map((p) => [p, platformState(p)])),
    note: '目前只發 YouTube；TikTok 即將開放；Facebook、Instagram、Threads 已停用',
    aiWriter: getAiConfig()
  }),

  list_accounts: () =>
    listAccounts()
      .filter((a) => isPlatformOn(a.platform))
      .map((a) => ({ id: a.id, platform: a.platform, name: accountLabel(a) })),

  list_presets: () => {
    const accounts = listAccounts();
    return listPresets().map((pr) => ({
      id: pr.id,
      name: pr.name,
      youtubeAccountId: pr.accounts.youtube ?? null,
      youtubeAccountName: (() => {
        const a = accounts.find((x) => x.id === pr.accounts.youtube);
        return a ? accountLabel(a) : null;
      })()
    }));
  },

  inspect_video: async (p) => {
    const videoPath = needVideo(p.videoPath);
    const spec = await probeMedia(videoPath);
    const found = findCaptionFor(videoPath);
    return {
      spec,
      youtubeKind: spec.type === 'video' ? (isYouTubeShort(spec) ? 'Shorts（直式、180 秒內）' : spec.width > spec.height ? '一般影片（橫式）' : '一般影片（直式但超過 180 秒）') : null,
      validations: validateForPlatforms(spec).filter((v) => isPlatformOn(v.platform)),
      captionFile: found ? { path: found.captionPath, caption: found.caption } : null
    };
  },

  save_caption_file: (p) => {
    const videoPath = needVideo(p.videoPath);
    const caption: CaptionFile = {
      common: { title: p.title as string | undefined, description: p.description as string | undefined, hashtags: p.hashtags as string | undefined },
      perPlatform: {}
    };
    if (p.tiktokDescription || p.tiktokHashtags) {
      caption.perPlatform.tiktok = { description: p.tiktokDescription as string | undefined, hashtags: p.tiktokHashtags as string | undefined };
    }
    return { path: saveCaptionBeside(videoPath, caption, p.overwrite === true) };
  },

  publish_now: async (p) => {
    const { content, captionPath } = await buildContent(p as unknown as ContentParams);
    const win = BrowserWindow.getAllWindows()[0];
    if (!win || win.isDestroyed()) throw new UserError('App 視窗沒有開著，請先打開海鸚泡芙');
    const videoPath = needVideo(p.videoPath);
    const jobId = startPublishJob({ filePath: videoPath, fileName: basename(videoPath), thumbnailPath: null, content }, win.webContents);
    return { jobId, title: content.common.title, usedCaptionFile: captionPath ?? null, next: '用 get_publish_status 查進度' };
  },

  get_publish_status: (p) => {
    const jobs = getRunningJobs();
    const list = p.jobId ? jobs.filter((j) => j.jobId === p.jobId) : jobs;
    if (p.jobId && list.length === 0) {
      const post = listPosts({ status: 'all' }).find((x) => x.jobId === p.jobId);
      return post ? { jobId: p.jobId, finished: true, post: postSummary(post.id) } : { jobId: p.jobId, found: false };
    }
    return list.map((j) => ({
      jobId: j.jobId,
      file: basename(j.filePath),
      overallStatus: j.overallStatus,
      platforms: j.platforms
    }));
  },

  schedule_post: async (p) => {
    const at = parseTime(p.scheduledAt);
    const { content, captionPath } = await buildContent(p as unknown as ContentParams);
    const videoPath = needVideo(p.videoPath);
    const id = createScheduledPost({ filePath: videoPath, fileName: basename(videoPath), thumbnailPath: null, content, scheduledAt: at });
    return { postId: id, scheduledAt: new Date(at).toISOString(), title: content.common.title, usedCaptionFile: captionPath ?? null };
  },

  list_schedules: () =>
    listPosts({ status: 'scheduled' })
      .sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0))
      .map((x) => postSummary(x.id)),

  reschedule_post: (p) => {
    const id = Number(p.postId);
    if (!getPost(id)) throw new UserError(`找不到排程 ${p.postId}`);
    retimeScheduledPost(id, parseTime(p.scheduledAt));
    return postSummary(id);
  },

  cancel_schedule: (p) => {
    const id = Number(p.postId);
    const post = getPost(id);
    if (!post) throw new UserError(`找不到排程 ${p.postId}`);
    if (post.status !== 'scheduled') throw new UserError(`這筆狀態是 ${post.status}，不是排程中`);
    cancelScheduledPost(id);
    return { cancelled: id };
  },

  list_history: (p) => {
    const limit = Math.min(100, Math.max(1, Number(p.limit) || 20));
    return listPosts({ status: 'all' })
      .filter((x) => x.status !== 'scheduled')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((x) => postSummary(x.id));
  }
};

/* ---------------- HTTP ---------------- */

function send(res: http.ServerResponse, code: number, body: unknown): void {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(s) });
  res.end(s);
}

export function startControlServer(): void {
  if (server) return;
  token = loadToken();
  server = http.createServer((req, res) => {
    // 瀏覽器發的請求一律擋掉（會帶 Origin）
    if (req.headers.origin) return send(res, 403, { ok: false, error: 'forbidden' });
    if (req.method !== 'POST' || req.url !== '/command') return send(res, 404, { ok: false, error: 'not found' });
    if (!tokenOk(req.headers['x-puffin-token'] as string | undefined)) {
      return send(res, 401, { ok: false, error: '連接器金鑰不對：請重新安裝連接器，或重開海鸚泡芙' });
    }
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(c);
    });
    req.on('end', async () => {
      try {
        const { action, params } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const h = ACTIONS[action];
        if (!h) return send(res, 400, { ok: false, error: `沒有這個動作：${action}` });
        const data = await h(params ?? {});
        send(res, 200, { ok: true, data });
      } catch (e) {
        const msg = (e as Error).message;
        if (!(e instanceof UserError)) console.warn('[control] action failed:', msg);
        send(res, 200, { ok: false, error: msg });
      }
    });
  });
  server.on('error', (e) => console.warn('[control] server error:', (e as Error).message));
  server.listen(CONTROL_PORT, '127.0.0.1', () => console.log(`[control] MCP control server on 127.0.0.1:${CONTROL_PORT}`));
}

export function stopControlServer(): void {
  server?.close();
  server = null;
}
