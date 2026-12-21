import { statSync, createReadStream, existsSync } from 'node:fs';
import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import {
  getAccountById,
  getDecryptedAccessToken,
  getDecryptedRefreshToken,
  upsertAccount
} from '../lib/accountsRepo';
import { loadCredentialsJson } from '../lib/credentialsStore';
import { withRetry } from '../lib/retry';

interface GoogleCredentials {
  installed: {
    client_id: string;
    client_secret: string;
  };
}

function loadCredentials(): GoogleCredentials {
  // v0.9.0：走中央憑證層（DB 優先 → secrets 檔案 fallback）
  return loadCredentialsJson('google') as GoogleCredentials;
}

export function buildOAuthClient(accountId: number): OAuth2Client {
  const account = getAccountById(accountId);
  if (!account) throw new Error(`找不到 YouTube 帳號 id=${accountId}`);

  const accessToken = getDecryptedAccessToken(accountId);
  const refreshToken = getDecryptedRefreshToken(accountId);
  if (!accessToken && !refreshToken) {
    throw new Error('帳號未授權，請重新連線');
  }

  const creds = loadCredentials();
  const client = new OAuth2Client({
    clientId: creds.installed.client_id,
    clientSecret: creds.installed.client_secret
  });

  client.setCredentials({
    access_token: accessToken ?? undefined,
    refresh_token: refreshToken ?? undefined,
    expiry_date: account.expiresAt ?? undefined
  });

  // 當 token 自動刷新時，把新值寫回資料庫
  client.on('tokens', (tokens) => {
    try {
      const freshAccess = tokens.access_token ?? accessToken ?? '';
      const freshRefresh = tokens.refresh_token ?? refreshToken ?? undefined;
      upsertAccount({
        platform: 'youtube',
        displayName: account.displayName,
        externalId: account.externalId,
        accessToken: freshAccess,
        refreshToken: freshRefresh ?? null,
        expiresAt: tokens.expiry_date ?? null,
        metadata: account.metadata
      });
      console.log(`[youtube] refreshed token for account ${accountId}`);
    } catch (e) {
      console.error('[youtube] persist refreshed token failed:', e);
    }
  });

  return client;
}

export interface YouTubeUploadArgs {
  accountId: number;
  filePath: string;
  title: string;
  description: string;
  hashtags: string;
  privacy: 'public' | 'private' | 'unlisted';
  /** v0.12.0：false = 橫式一般影片（不加 #Shorts、網址用 watch）；預設 true = Shorts */
  isShort?: boolean;
}

export interface YouTubeUploadResult {
  videoId: string;
  url: string;
  privacyStatus: string;
}

export interface UploadProgressEvent {
  bytesUploaded: number;
  totalBytes: number;
  percent: number;
}

function buildDescription(description: string, hashtags: string): string {
  const lines: string[] = [];
  if (description.trim()) lines.push(description.trim());
  if (hashtags.trim()) lines.push('', hashtags.trim());
  return lines.join('\n');
}

function extractTags(hashtags: string): string[] {
  return hashtags
    .split(/\s+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter((t) => t.length > 0)
    .slice(0, 15); // YouTube 標籤上限約 500 字元；保守取前 15 個
}

export async function uploadToYouTube(
  args: YouTubeUploadArgs,
  onProgress?: (e: UploadProgressEvent) => void
): Promise<YouTubeUploadResult> {
  const oauth = buildOAuthClient(args.accountId);
  const youtube = google.youtube({ version: 'v3', auth: oauth });

  const stat = statSync(args.filePath);
  const totalBytes = stat.size;

  const description = buildDescription(args.description, args.hashtags);
  const tags = extractTags(args.hashtags);

  // 在 description 末尾加 #Shorts 確保被識別為 Shorts（只有當原本有描述時才加）
  // v0.12.0：橫式一般影片（isShort === false）不加 #Shorts
  const isShort = args.isShort !== false;
  const finalDescription =
    !isShort || description.trim().length === 0
      ? description
      : /#shorts/i.test(description)
        ? description
        : description + '\n#Shorts';

  console.log(`[youtube] uploading ${args.filePath} (${totalBytes} bytes)`);

  const response = await youtube.videos.insert(
    {
      part: ['snippet', 'status'],
      requestBody: {
        snippet: {
          title: args.title.slice(0, 100),
          description: finalDescription.slice(0, 5000),
          tags,
          categoryId: '22' // People & Blogs（安全預設）
        },
        status: {
          privacyStatus: args.privacy,
          selfDeclaredMadeForKids: false
        }
      },
      media: {
        body: createReadStream(args.filePath)
      }
    },
    {
      // googleapis 透過 gaxios，這裡可以拿到上傳進度
      onUploadProgress: (e: { bytesRead?: number }) => {
        const bytesUploaded = e.bytesRead ?? 0;
        const percent = totalBytes > 0 ? Math.min(100, (bytesUploaded / totalBytes) * 100) : 0;
        onProgress?.({ bytesUploaded, totalBytes, percent });
      }
    }
  );

  const data = response.data;
  if (!data.id) {
    throw new Error('YouTube 回應中沒有 video id');
  }

  return {
    videoId: data.id,
    url: isShort
      ? `https://youtube.com/shorts/${data.id}`
      : `https://www.youtube.com/watch?v=${data.id}`,
    privacyStatus: data.status?.privacyStatus ?? args.privacy
  };
}

const COVER_POLL_MS = 15_000;
const COVER_WAIT_MAX_MS = 20 * 60_000;

function coverErrorMessage(e: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any;
  const status = Number(err?.response?.status ?? err?.code);
  if (status === 403) {
    return `YouTube 拒絕設定封面（${(e as Error).message}）。頻道還沒驗證的話，請先到 youtube.com/verify 完成驗證`;
  }
  if (status === 429) return '今天設定封面的次數已達 YouTube 上限，請 24 小時後再試';
  return (e as Error).message;
}

/**
 * 設定影片封面。官方文件：Shorts 要等 processingStatus = succeeded 才能設，
 * 一般影片也一起等，避免處理完被自動縮圖蓋掉。
 */
export async function setYouTubeCover(
  args: { accountId: number; videoId: string; coverPath: string },
  isCancelled: () => boolean = () => false
): Promise<void> {
  if (!existsSync(args.coverPath)) throw new Error('找不到封面圖檔');
  const youtube = google.youtube({ version: 'v3', auth: buildOAuthClient(args.accountId) });

  const deadline = Date.now() + COVER_WAIT_MAX_MS;
  for (;;) {
    if (isCancelled()) throw new Error('發布已取消');
    let status: string | null | undefined;
    try {
      const res = await youtube.videos.list({ part: ['processingDetails'], id: [args.videoId] });
      status = res.data.items?.[0]?.processingDetails?.processingStatus;
    } catch (e) {
      // 查詢失敗（多半是網路瞬斷）→ 下一輪再查
      console.warn('[youtube] processing status check failed:', (e as Error).message);
    }
    if (status === 'succeeded') break;
    if (status === 'failed' || status === 'terminated') throw new Error('YouTube 處理影片失敗');
    if (Date.now() + COVER_POLL_MS > deadline) throw new Error('等 YouTube 處理影片超過 20 分鐘');
    await new Promise((resolve) => setTimeout(resolve, COVER_POLL_MS));
  }

  try {
    await withRetry(() =>
      youtube.thumbnails.set({
        videoId: args.videoId,
        media: {
          mimeType: /\.png$/i.test(args.coverPath) ? 'image/png' : 'image/jpeg',
          body: createReadStream(args.coverPath)
        }
      })
    );
  } catch (e) {
    console.error('[youtube] thumbnails.set failed:', e);
    throw new Error(coverErrorMessage(e));
  }
}
