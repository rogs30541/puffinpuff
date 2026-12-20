/**
 * v0.13.0：留言與私訊管理
 *
 * - 留言：Facebook / Instagram / Threads / YouTube
 * - 私訊：Facebook（Messenger）/ Instagram
 * - 內容都是即時向平台讀取，不寫進本機資料庫
 */
import axios, { AxiosError } from 'axios';
import { google } from 'googleapis';
import { getAccountById, getDecryptedAccessToken } from './accountsRepo';
import { loadCredentialsJson } from './credentialsStore';
import { buildOAuthClient } from '../adapters/youtubeAdapter';
import type {
  AccountPublic,
  CommentAction,
  EngagementResult,
  InboxComment,
  InboxConversation
} from '../../shared/types';

/* eslint-disable @typescript-eslint/no-explicit-any */

const MESSAGE_WINDOW_MS = 24 * 60 * 60 * 1000;
const POSTS_TO_SCAN = 25;

interface Ctx {
  account: AccountPublic;
  token: string;
  base: string;
}

function context(accountId: number): Ctx {
  const account = getAccountById(accountId);
  if (!account) throw new Error('帳號不存在，請重新整理');
  const token = getDecryptedAccessToken(accountId);
  if (!token) throw new Error('授權不存在，請到帳號頁重新連線');
  const provider = account.platform === 'threads' ? 'threads' : 'meta';
  const host = provider === 'threads' ? 'https://graph.threads.net' : 'https://graph.facebook.com';
  const base =
    account.platform === 'youtube'
      ? ''
      : `${host}/${(loadCredentialsJson(provider) as { api_version: string }).api_version}`;
  return { account, token, base };
}

async function get(c: Ctx, path: string, params: Record<string, unknown>): Promise<any> {
  const { data } = await axios.get(`${c.base}/${path}`, {
    params: { ...params, access_token: c.token },
    timeout: 30_000
  });
  return data;
}

async function post(c: Ctx, path: string, body: Record<string, unknown>): Promise<any> {
  const { data } = await axios.post(`${c.base}/${path}`, body, {
    params: { access_token: c.token },
    timeout: 30_000
  });
  return data;
}

function toMs(v: unknown): number {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** 把平台錯誤轉成畫面可用的結果；permission 會引導使用者做留言／私訊授權 */
function toFailure(e: unknown): { ok: false; kind: 'permission' | 'error'; message: string } {
  const data: any = (e as AxiosError)?.response?.data ?? {};
  const inner = data.error ?? {};
  const code: number | undefined = typeof inner.code === 'number' ? inner.code : undefined;
  const reason: string | undefined = inner.errors?.[0]?.reason ?? (e as any)?.errors?.[0]?.reason;
  const raw: string = inner.error_user_msg ?? inner.message ?? (e as Error)?.message ?? String(e);
  const permission =
    code === 3 ||
    code === 10 ||
    (code !== undefined && code >= 200 && code < 300) ||
    reason === 'insufficientPermissions' ||
    /insufficient.*(scope|permission)/i.test(raw);
  if (code === 190) {
    return { ok: false, kind: 'error', message: `授權已失效，請到帳號頁重新連線（${raw}）` };
  }
  return { ok: false, kind: permission ? 'permission' : 'error', message: raw.slice(0, 400) };
}

export async function wrap<T>(fn: () => Promise<T>): Promise<EngagementResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const f = toFailure(e);
    console.warn(`[engagement] ${f.kind}: ${f.message}`);
    return f;
  }
}

// ============================== 留言：讀取 ==============================

async function facebookComments(c: Ctx): Promise<InboxComment[]> {
  const me = c.account.externalId;
  const load = async (edge: string, textField: string, extra: string): Promise<any[]> => {
    const f = `id,message,from,created_time${extra}`;
    const data = await get(c, `${me}/${edge}`, {
      limit: POSTS_TO_SCAN,
      fields: `id,${textField},permalink_url,comments.limit(50).order(reverse_chronological){${f},comments.limit(25){${f}}}`
    });
    return (data.data ?? []).map((p: any) => ({ ...p, title: p[textField] }));
  };
  const loadSafe = async (edge: string, textField: string): Promise<any[]> => {
    try {
      return await load(edge, textField, ',is_hidden');
    } catch (e) {
      // is_hidden 在部分版本不可讀 → 拿掉再試
      if ((e as AxiosError<any>)?.response?.data?.error?.code === 100) {
        return load(edge, textField, '');
      }
      throw e;
    }
  };
  const posts = await loadSafe('published_posts', 'message');
  // Reels 不一定出現在 published_posts；讀不到也不影響一般貼文
  const reels = await loadSafe('video_reels', 'description').catch((e) => {
    console.warn('[engagement] video_reels:', toFailure(e).message);
    return [] as any[];
  });

  const seen = new Set<string>();
  const out: InboxComment[] = [];
  const map = (m: any, p: any): InboxComment => ({
    id: m.id,
    author: m.from?.name ?? 'Facebook 用戶',
    text: m.message ?? '',
    createdAt: toMs(m.created_time),
    isMine: m.from?.id === me,
    hidden: m.is_hidden === true,
    held: false,
    postTitle: p.title ?? '',
    postUrl: p.permalink_url ? new URL(p.permalink_url, 'https://www.facebook.com').href : null,
    actions: m.from?.id === me ? ['delete'] : ['hide', 'delete'],
    replies: (m.comments?.data ?? []).map((r: any) => map(r, p))
  });
  for (const p of [...posts, ...reels]) {
    for (const m of p.comments?.data ?? []) {
      const key = String(m.id).split('_').pop() as string;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(map(m, p));
    }
  }
  return out;
}

async function instagramComments(c: Ctx): Promise<InboxComment[]> {
  const myName = c.account.displayName.replace(/^@/, '');
  const media = await get(c, `${c.account.externalId}/media`, {
    fields: 'id,caption,permalink,comments_count',
    limit: POSTS_TO_SCAN
  });
  const f = 'id,text,username,timestamp,hidden';
  const groups = await Promise.all(
    (media.data ?? [])
      .filter((m: any) => m.comments_count > 0)
      .map(async (m: any) => {
        const res = await get(c, `${m.id}/comments`, { fields: `${f},replies{${f}}`, limit: 50 });
        const map = (x: any): InboxComment => ({
          id: x.id,
          author: x.username ? `@${x.username}` : 'Instagram 用戶',
          text: x.text ?? '',
          createdAt: toMs(x.timestamp),
          isMine: x.username === myName,
          hidden: x.hidden === true,
          held: false,
          postTitle: m.caption ?? '',
          postUrl: m.permalink ?? null,
          // 官方文件：自己的留言即使隱藏仍會顯示，所以只給刪除
          actions: x.username === myName ? ['delete'] : ['hide', 'delete'],
          replies: (x.replies?.data ?? []).map(map)
        });
        return (res.data ?? []).map(map) as InboxComment[];
      })
  );
  return groups.flat();
}

async function threadsComments(c: Ctx): Promise<InboxComment[]> {
  const posts = await get(c, 'me/threads', {
    fields: 'id,text,permalink,has_replies',
    limit: POSTS_TO_SCAN
  });
  const groups = await Promise.all(
    (posts.data ?? [])
      .filter((p: any) => p.has_replies)
      .map(async (p: any) => {
        const res = await get(c, `${p.id}/conversation`, {
          fields: 'id,text,username,timestamp,hide_status,replied_to,is_reply_owned_by_me'
        });
        const rows: any[] = res.data ?? [];
        const byId = new Map(rows.map((r) => [r.id, r]));
        const nodes = new Map<string, InboxComment>();
        const isTop = (r: any): boolean => !byId.has(r.replied_to?.id);
        for (const r of rows) {
          nodes.set(r.id, {
            id: r.id,
            author: r.username ? `@${r.username}` : 'Threads 用戶',
            text: r.text ?? '',
            createdAt: toMs(r.timestamp),
            isMine: r.is_reply_owned_by_me === true,
            hidden: r.hide_status === 'HIDDEN',
            held: false,
            postTitle: p.text ?? '',
            postUrl: p.permalink ?? null,
            // Threads 只有第一層回覆能隱藏，且 API 不能刪別人的回覆
            actions: isTop(r) && !r.is_reply_owned_by_me ? ['hide'] : [],
            replies: []
          });
        }
        const tops: InboxComment[] = [];
        for (const r of rows) {
          const node = nodes.get(r.id)!;
          if (isTop(r)) {
            tops.push(node);
            continue;
          }
          let root = r;
          for (let i = 0; i < rows.length && !isTop(root); i++) root = byId.get(root.replied_to.id);
          nodes.get(root.id)!.replies.push(node);
        }
        return tops;
      })
  );
  return groups.flat();
}

async function youtubeComments(c: Ctx): Promise<InboxComment[]> {
  const yt = google.youtube({ version: 'v3', auth: buildOAuthClient(c.account.id) });
  const me = c.account.externalId;
  const load = async (held: boolean): Promise<{ videoId: string; comment: InboxComment }[]> => {
    const res = await yt.commentThreads.list({
      part: ['snippet', 'replies'],
      allThreadsRelatedToChannelId: me,
      maxResults: 100,
      moderationStatus: held ? 'heldForReview' : 'published',
      textFormat: 'plainText'
    });
    return (res.data.items ?? []).map((t) => {
      const videoId = t.snippet?.videoId ?? '';
      const map = (x: any): InboxComment => {
        const s = x.snippet ?? {};
        const mine = s.authorChannelId?.value === me;
        return {
          id: x.id,
          author: s.authorDisplayName ?? 'YouTube 用戶',
          text: s.textDisplay ?? '',
          createdAt: toMs(s.publishedAt),
          isMine: mine,
          hidden: false,
          held,
          postTitle: '',
          postUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}&lc=${x.id}` : null,
          actions: mine ? ['delete'] : held ? ['approve', 'reject'] : ['reject'],
          replies: []
        };
      };
      return {
        videoId,
        comment: {
          ...map(t.snippet?.topLevelComment ?? {}),
          replies: (t.replies?.comments ?? []).map(map)
        }
      };
    });
  };
  const all = (await Promise.all([load(true), load(false)])).flat();

  const ids = [...new Set(all.map((x) => x.videoId).filter(Boolean))];
  const titles = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const v = await yt.videos.list({ part: ['snippet'], id: ids.slice(i, i + 50) });
    for (const it of v.data.items ?? []) titles.set(it.id ?? '', it.snippet?.title ?? '');
  }
  return all.map((x) => ({ ...x.comment, postTitle: titles.get(x.videoId) ?? '' }));
}

export async function listComments(accountId: number): Promise<InboxComment[]> {
  const c = context(accountId);
  const loaders: Partial<Record<string, (x: Ctx) => Promise<InboxComment[]>>> = {
    facebook: facebookComments,
    instagram: instagramComments,
    threads: threadsComments,
    youtube: youtubeComments
  };
  const load = loaders[c.account.platform];
  if (!load) throw new Error('此平台不支援留言管理');
  const rows = await load(c);
  for (const r of rows) r.replies.sort((a, b) => a.createdAt - b.createdAt);
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

// ============================== 留言：操作 ==============================

export async function replyComment(
  accountId: number,
  commentId: string,
  text: string
): Promise<void> {
  const message = text.trim();
  if (!message) throw new Error('回覆內容不能空白');
  const c = context(accountId);
  switch (c.account.platform) {
    case 'facebook':
      await post(c, `${commentId}/comments`, { message });
      return;
    case 'instagram':
      await post(c, `${commentId}/replies`, { message });
      return;
    case 'threads': {
      const box = await post(c, 'me/threads', {
        media_type: 'TEXT',
        text: message,
        reply_to_id: commentId
      });
      await post(c, 'me/threads_publish', { creation_id: box.id });
      return;
    }
    case 'youtube': {
      const yt = google.youtube({ version: 'v3', auth: buildOAuthClient(accountId) });
      await yt.comments.insert({
        part: ['snippet'],
        requestBody: { snippet: { parentId: commentId, textOriginal: message } }
      });
      return;
    }
    default:
      throw new Error('此平台不支援回覆留言');
  }
}

export async function moderateComment(
  accountId: number,
  commentId: string,
  action: CommentAction | 'unhide'
): Promise<void> {
  const c = context(accountId);
  const p = c.account.platform;
  const hide = action === 'hide';
  if (p === 'youtube') {
    const yt = google.youtube({ version: 'v3', auth: buildOAuthClient(accountId) });
    if (action === 'approve' || action === 'reject') {
      await yt.comments.setModerationStatus({
        id: [commentId],
        moderationStatus: action === 'approve' ? 'published' : 'rejected'
      });
      return;
    }
    if (action === 'delete') {
      await yt.comments.delete({ id: commentId });
      return;
    }
  } else if (action === 'hide' || action === 'unhide') {
    if (p === 'facebook') await post(c, commentId, { is_hidden: hide });
    else if (p === 'instagram') await post(c, commentId, { hide });
    else if (p === 'threads') await post(c, `${commentId}/manage_reply`, { hide });
    else throw new Error('此平台不支援隱藏留言');
    return;
  } else if (action === 'delete' && (p === 'facebook' || p === 'instagram')) {
    await axios.delete(`${c.base}/${commentId}`, {
      params: { access_token: c.token },
      timeout: 30_000
    });
    return;
  }
  throw new Error('此平台不支援這個操作');
}

// ============================== 私訊 ==============================

/** IG 私訊也是走連動粉專的 ID 與 Page token */
function pageIdOf(a: AccountPublic): string {
  if (a.platform === 'facebook') return a.externalId;
  if (a.platform !== 'instagram') throw new Error('只有 Facebook 和 Instagram 支援私訊');
  const linked = a.metadata?.linkedPageId;
  if (typeof linked === 'string' && linked) return linked;
  throw new Error('找不到連動的粉專，請到帳號頁重新連線 Meta');
}

export async function listConversations(accountId: number): Promise<InboxConversation[]> {
  const c = context(accountId);
  const isIg = c.account.platform === 'instagram';
  const pageId = pageIdOf(c.account);
  const myIds = new Set([pageId, c.account.externalId]);
  const myName = c.account.displayName.replace(/^@/, '');
  const isMe = (u: any): boolean => myIds.has(u?.id) || (isIg && u?.username === myName);

  const data = await get(c, `${pageId}/conversations`, {
    platform: isIg ? 'instagram' : 'messenger',
    limit: 25,
    // 平台只提供每個對話最近 20 則的內容
    fields: 'id,updated_time,participants,messages.limit(20){id,message,from,created_time}'
  });
  return (data.data ?? []).map((v: any): InboxConversation => {
    const other = (v.participants?.data ?? []).find((u: any) => !isMe(u));
    const messages = (v.messages?.data ?? [])
      .map((m: any) => ({
        id: m.id,
        text: m.message || '（圖片、貼圖或其他附件，請到平台查看）',
        createdAt: toMs(m.created_time),
        isMine: isMe(m.from)
      }))
      .sort((a: any, b: any) => a.createdAt - b.createdAt);
    const lastIn = messages.filter((m: any) => !m.isMine).pop();
    return {
      id: v.id,
      recipientId: other?.id ?? null,
      name: (isIg && other?.username ? `@${other.username}` : other?.name) ?? '未知用戶',
      updatedAt: toMs(v.updated_time),
      replyUntil: lastIn ? lastIn.createdAt + MESSAGE_WINDOW_MS : null,
      messages
    };
  });
}

export async function sendMessage(
  accountId: number,
  recipientId: string,
  text: string
): Promise<void> {
  const body = text.trim();
  if (!body) throw new Error('訊息不能空白');
  const c = context(accountId);
  // IG 上限 1000（官方文件對 bytes／字元寫法不一，取嚴格的 bytes）
  if (c.account.platform === 'instagram' && Buffer.byteLength(body, 'utf8') > 1000) {
    throw new Error('IG 私訊太長（上限約 330 個中文字），請分成兩則');
  }
  await post(c, `${pageIdOf(c.account)}/messages`, {
    recipient: { id: recipientId },
    messaging_type: 'RESPONSE',
    message: { text: body }
  });
}
