/**
 * v0.17.0：影片旁的「同檔名貼文檔」（a.mp4 ↔ a.txt / a.md）
 *
 * 格式：
 *   第一行是標題
 *   後面是內文
 *   #標籤 #標籤        ← 整行都是 # 開頭的字，當 hashtag
 *
 *   [YouTube]           ← 選填：分平台寫，沒寫的平台用上面共用那段
 *   標題
 *   內文
 *   #標籤
 *
 *   [TikTok]
 *   內文（TikTok 沒有標題，整段都當內文）
 *
 * 也可以用「標題：xxx」明確指定標題。
 */
import type { PublishContent } from './types';

export type CaptionPlatform = 'youtube' | 'facebook' | 'instagram' | 'threads' | 'tiktok';

export interface CaptionPart {
  title?: string;
  description?: string;
  hashtags?: string;
}

export interface CaptionFile {
  common: CaptionPart;
  perPlatform: Partial<Record<CaptionPlatform, CaptionPart>>;
}

const SECTION_ALIASES: Record<string, CaptionPlatform | 'common'> = {
  共用: 'common', 通用: 'common', common: 'common', all: 'common',
  youtube: 'youtube', yt: 'youtube',
  tiktok: 'tiktok', tt: 'tiktok', 抖音: 'tiktok',
  facebook: 'facebook', fb: 'facebook', 粉專: 'facebook',
  instagram: 'instagram', ig: 'instagram',
  threads: 'threads'
};

/** 有標題欄位的平台：段落第一行當標題 */
const HAS_TITLE = new Set<CaptionPlatform | 'common'>(['common', 'youtube']);

const isTagLine = (line: string): boolean => /^#\S/.test(line) && line.split(/\s+/).every((w) => w.startsWith('#'));

function parsePart(lines: string[], useFirstLineAsTitle: boolean): CaptionPart {
  const part: CaptionPart = {};
  const body: string[] = [];
  const tags: string[] = [];
  let titleTaken = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const explicit = line.match(/^\s*標題\s*[:：]\s*(.*)$/);
    if (explicit) {
      part.title = explicit[1].trim();
      titleTaken = true;
      continue;
    }
    if (isTagLine(line.trim())) {
      tags.push(line.trim());
      continue;
    }
    if (useFirstLineAsTitle && !titleTaken && line.trim()) {
      part.title = line.trim();
      titleTaken = true;
      continue;
    }
    body.push(line);
  }
  const description = body.join('\n').replace(/^\s*\n+/, '').replace(/\s+$/, '');
  if (description) part.description = description;
  if (tags.length) part.hashtags = tags.join(' ');
  return part;
}

export function parseCaptionText(text: string): CaptionFile {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const sections: { key: CaptionPlatform | 'common'; lines: string[] }[] = [{ key: 'common', lines: [] }];
  for (const line of lines) {
    const m = line.trim().match(/^[[【［]\s*([^\]】］]+?)\s*[\]】］]$/);
    const key = m ? SECTION_ALIASES[m[1].toLowerCase()] : undefined;
    if (key) {
      sections.push({ key, lines: [] });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }
  const out: CaptionFile = { common: {}, perPlatform: {} };
  for (const s of sections) {
    const part = parsePart(s.lines, HAS_TITLE.has(s.key));
    if (!part.title && !part.description && !part.hashtags) continue;
    if (s.key === 'common') out.common = { ...out.common, ...part };
    else out.perPlatform[s.key] = { ...out.perPlatform[s.key], ...part };
  }
  return out;
}

export function isEmptyCaption(c: CaptionFile | null | undefined): boolean {
  if (!c) return true;
  const has = (p?: CaptionPart) => !!(p && (p.title || p.description || p.hashtags));
  return !has(c.common) && !Object.values(c.perPlatform).some(has);
}

/** 把貼文檔套到發布內容：共用那段蓋掉共通欄位，分平台那段寫進各平台的覆寫欄位；沒寫的欄位保留原本的 */
export function applyCaption(content: PublishContent, caption: CaptionFile | null | undefined): PublishContent {
  if (isEmptyCaption(caption)) return content;
  const c = caption!;
  const common = { ...content.common };
  if (c.common.title) common.title = c.common.title;
  if (c.common.description !== undefined) common.description = c.common.description;
  if (c.common.hashtags !== undefined) common.hashtags = c.common.hashtags;
  const perPlatform = { ...content.perPlatform };
  for (const [p, part] of Object.entries(c.perPlatform) as [CaptionPlatform, CaptionPart][]) {
    perPlatform[p] = {
      ...perPlatform[p],
      ...(part.title ? { title: part.title } : {}),
      ...(part.description !== undefined ? { description: part.description } : {}),
      ...(part.hashtags !== undefined ? { hashtags: part.hashtags } : {})
    };
  }
  return { ...content, common, perPlatform };
}

/** 反過來：把發布內容寫成貼文檔文字（AI 寫完可存成檔） */
export function captionToText(c: CaptionFile): string {
  const block = (p: CaptionPart, withTitle: boolean): string =>
    [withTitle && p.title ? p.title : '', p.description ?? '', p.hashtags ?? ''].filter(Boolean).join('\n\n');
  const parts = [block(c.common, true)];
  const names: Record<CaptionPlatform, string> = { youtube: 'YouTube', tiktok: 'TikTok', facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads' };
  for (const [p, part] of Object.entries(c.perPlatform) as [CaptionPlatform, CaptionPart][]) {
    if (!part) continue;
    parts.push(`[${names[p]}]\n${block(part, HAS_TITLE.has(p))}`);
  }
  return parts.filter((x) => x.trim()).join('\n\n') + '\n';
}
