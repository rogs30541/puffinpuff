import { app, ipcMain, shell } from 'electron';
import { copyFileSync } from 'node:fs';
import { writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { clearAiKey, getAiConfig, setAiConfig, writeCaption, type AiProvider, type WriteCaptionArgs } from '../lib/aiWriter';
import { captionToText, type CaptionFile } from '../../shared/captionFile';

/** 把貼文存成影片旁的同檔名 .txt；已有檔案不覆蓋（除非 overwrite） */
export function saveCaptionBeside(videoPath: string, caption: CaptionFile, overwrite = false): string {
  const target = join(dirname(videoPath), basename(videoPath, extname(videoPath)) + '.txt');
  if (existsSync(target) && !overwrite) throw new Error(`已經有 ${basename(target)}，不覆蓋`);
  writeFileSync(target, '\uFEFF' + captionToText(caption).replace(/\n/g, '\r\n'), 'utf8');
  return target;
}

function connectorSource(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'PuffinPuff-Connector.mcpb')
    : join(app.getAppPath(), 'mcp', 'PuffinPuff-Connector.mcpb');
}

export function registerAiHandlers(): void {
  ipcMain.handle('mcp:status', async () => {
    const { CONTROL_PORT } = await import('../lib/controlServer');
    return { port: CONTROL_PORT, connectorAvailable: existsSync(connectorSource()) };
  });
  ipcMain.handle('mcp:saveConnector', () => {
    const src = connectorSource();
    if (!existsSync(src)) throw new Error('找不到連接器安裝檔');
    const out = join(app.getPath('downloads'), 'PuffinPuff-Connector.mcpb');
    copyFileSync(src, out);
    shell.showItemInFolder(out);
    return out;
  });
  ipcMain.handle('ai:getConfig', () => getAiConfig());
  ipcMain.handle('ai:setConfig', (_e, input: { provider: AiProvider; model: string; apiKey?: string }) => setAiConfig(input));
  ipcMain.handle('ai:clearKey', () => clearAiKey());
  ipcMain.handle('ai:writeCaption', (_e, args: WriteCaptionArgs) => writeCaption(args));
  ipcMain.handle('ai:saveCaption', (_e, videoPath: string, caption: CaptionFile, overwrite?: boolean) =>
    saveCaptionBeside(videoPath, caption, !!overwrite)
  );
}
