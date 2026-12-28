import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { isEmptyCaption, parseCaptionText, type CaptionFile } from '../../shared/captionFile';

/** 同檔名貼文檔的副檔名，依優先順序 */
const CAPTION_EXTS = ['.txt', '.md'];
const MAX_BYTES = 256 * 1024;

export interface FoundCaption {
  captionPath: string;
  caption: CaptionFile;
}

/** 資料夾內檔名（小寫）→ 實際路徑，一個資料夾掃一次 */
export function buildCaptionIndex(folderPath: string): (videoName: string) => Partial<FoundCaption> {
  const files = new Map<string, string>();
  try {
    for (const e of readdirSync(folderPath, { withFileTypes: true })) {
      if (e.isFile()) files.set(e.name.toLowerCase(), join(folderPath, e.name));
    }
  } catch {
    /* 讀不到資料夾就當沒有貼文檔 */
  }
  return (videoName) => {
    const stem = basename(videoName, extname(videoName)).toLowerCase();
    for (const ext of CAPTION_EXTS) {
      const p = files.get(stem + ext);
      if (p) {
        const found = readCaptionFile(p);
        if (found) return found;
      }
    }
    return {};
  };
}

export function readCaptionFile(captionPath: string): FoundCaption | null {
  try {
    if (!existsSync(captionPath) || statSync(captionPath).size > MAX_BYTES) return null;
    const caption = parseCaptionText(readFileSync(captionPath, 'utf8'));
    return isEmptyCaption(caption) ? null : { captionPath, caption };
  } catch (e) {
    console.warn('[caption] read failed:', captionPath, (e as Error).message);
    return null;
  }
}

/** 找影片旁邊的同檔名貼文檔 */
export function findCaptionFor(videoPath: string): FoundCaption | null {
  const r = buildCaptionIndex(dirname(videoPath))(basename(videoPath));
  return r.caption && r.captionPath ? { caption: r.caption, captionPath: r.captionPath } : null;
}
