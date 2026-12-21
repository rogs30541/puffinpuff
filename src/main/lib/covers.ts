import { app } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { runFfmpeg } from './thumbnailer';

/** thumbnails.set 官方上限 50 MiB */
const MAX_COVER_BYTES = 50 * 1024 * 1024;

function coverPath(key: string, ext: string): string {
  const dir = join(app.getPath('userData'), 'covers');
  mkdirSync(dir, { recursive: true });
  return join(dir, `${createHash('sha1').update(key).digest('hex').slice(0, 20)}${ext}`);
}

/** 複製一份到 App 資料夾，排程發布前原圖被搬走也不受影響；非 JPG/PNG 轉成 JPG */
export async function importCover(sourcePath: string): Promise<string> {
  const stat = statSync(sourcePath);
  if (stat.size > MAX_COVER_BYTES) throw new Error('封面圖超過 50MB，請換小一點的圖');
  const key = `${sourcePath}|${stat.size}|${stat.mtimeMs}`;
  const ext = extname(sourcePath).toLowerCase();
  if (['.jpg', '.jpeg', '.png'].includes(ext)) {
    const out = coverPath(key, ext);
    // 不用 copyFile：Windows 會保留舊的修改時間，可能被快取清理誤刪
    writeFileSync(out, readFileSync(sourcePath));
    return out;
  }
  const out = coverPath(key, '.jpg');
  await runFfmpeg(['-i', sourcePath, '-frames:v', '1', '-q:v', '2', '-y', out]);
  return out;
}

/** 從影片原始解析度截一格當封面 */
export async function captureCover(videoPath: string, atSec: number): Promise<string> {
  const at = Math.max(0, atSec).toFixed(2);
  const out = coverPath(`${videoPath}|${statSync(videoPath).mtimeMs}|${at}`, '.jpg');
  await runFfmpeg(['-ss', at, '-i', videoPath, '-frames:v', '1', '-q:v', '2', '-y', out]);
  if (statSync(out, { throwIfNoEntry: false }) === undefined) {
    throw new Error('這個時間點截不到畫面，請往前一點');
  }
  return out;
}
