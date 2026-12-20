import { ipcMain } from 'electron';
import {
  listComments,
  listConversations,
  moderateComment,
  replyComment,
  sendMessage,
  wrap
} from '../lib/engagement';
import { getSetting, setSetting } from '../lib/settingsRepo';
import { connectMetaAccount } from '../oauth/metaOAuth';
import { connectThreadsAccount } from '../oauth/threadsOAuth';
import { connectGoogleAccount } from '../oauth/googleOAuth';
import type { CommentAction, Platform } from '../../shared/types';

const META_CONFIG_KEY = 'meta_engagement_config_id';

/** v0.13.0：留言與私訊。授權與發布用的授權分開，避免影響已審核的發布權限 */
export function registerEngagementHandlers(): void {
  ipcMain.handle('engagement:comments', (_e, id: number) => wrap(() => listComments(id)));
  ipcMain.handle('engagement:reply', (_e, id: number, commentId: string, text: string) =>
    wrap(() => replyComment(id, commentId, text))
  );
  ipcMain.handle(
    'engagement:moderate',
    (_e, id: number, commentId: string, action: CommentAction | 'unhide') =>
      wrap(() => moderateComment(id, commentId, action))
  );
  ipcMain.handle('engagement:conversations', (_e, id: number) => wrap(() => listConversations(id)));
  ipcMain.handle('engagement:send', (_e, id: number, recipientId: string, text: string) =>
    wrap(() => sendMessage(id, recipientId, text))
  );
  ipcMain.handle('engagement:getMetaConfigId', () => getSetting(META_CONFIG_KEY) ?? '');
  ipcMain.handle('engagement:authorize', (_e, platform: Platform, metaConfigId?: string) =>
    wrap(async () => {
      if (platform === 'youtube') {
        await connectGoogleAccount({ engagement: true });
      } else if (platform === 'threads') {
        await connectThreadsAccount({ engagement: true });
      } else if (platform === 'facebook' || platform === 'instagram') {
        const configId = (metaConfigId ?? '').trim();
        if (!/^\d+$/.test(configId)) throw new Error('請填入 Meta 登入設定的編號（純數字）');
        setSetting(META_CONFIG_KEY, configId);
        await connectMetaAccount({ configId });
      } else {
        throw new Error('此平台沒有留言／私訊授權');
      }
    })
  );
}
