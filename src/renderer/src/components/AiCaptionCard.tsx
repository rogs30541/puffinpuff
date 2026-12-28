/**
 * v0.17.0：發布頁「AI 寫貼文」——用使用者自己的 Claude／OpenAI 金鑰，看影片截圖寫標題、說明、hashtag
 */
import { useEffect, useState } from 'react';
import { Button, Card, Group, Stack, Text, Textarea, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconSparkles, IconDeviceFloppy } from '@tabler/icons-react';
import type { AiConfigPublic, CaptionFile, PublishContent } from '../../../shared/types';

interface Props {
  videoPath: string;
  content: PublishContent;
  /** 已經從同檔名貼文檔帶入 */
  hasCaptionFile: boolean;
  onApply(caption: CaptionFile): void;
}

export function AiCaptionCard({ videoPath, content, hasCaptionFile, onApply }: Props): JSX.Element | null {
  const [cfg, setCfg] = useState<AiConfigPublic | null>(null);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<CaptionFile | null>(null);

  useEffect(() => {
    window.puffin.ai.getConfig().then(setCfg).catch(() => setCfg(null));
  }, []);

  const write = async (): Promise<void> => {
    setBusy(true);
    try {
      const caption = await window.puffin.ai.writeCaption({
        videoPath,
        hint,
        styleReference: content.common.description,
        platforms: ['youtube']
      });
      setLast(caption);
      onApply(caption);
      notifications.show({ title: 'AI 寫好了', message: '已填進下方標題、說明與 hashtag，可以再自己改', color: 'mint' });
    } catch (e) {
      notifications.show({ title: 'AI 寫貼文失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };

  const save = async (): Promise<void> => {
    if (!last) return;
    try {
      const p = await window.puffin.ai.saveCaption(videoPath, last);
      notifications.show({ title: '已存成貼文檔', message: p, color: 'mint' });
    } catch (e) {
      notifications.show({ title: '沒有存檔', message: (e as Error).message, color: 'orange' });
    }
  };

  return (
    <Card>
      <Stack gap="sm">
        <Group justify="space-between">
          <Group gap="xs">
            <IconSparkles size={18} color="#6FBF9D" />
            <Title order={5} c="walnut.8">AI 寫貼文</Title>
          </Group>
          {hasCaptionFile && <Text size="xs" c="mint.7">已帶入影片旁的同檔名貼文檔</Text>}
        </Group>
        {!cfg?.hasKey ? (
          <Text size="sm" c="dimmed">
            到「設定 → AI 寫貼文」填入自己的 Claude 或 OpenAI 金鑰，就能讓 AI 看影片畫面幫你寫標題、說明與 hashtag。
          </Text>
        ) : (
          <>
            <Textarea
              label="想強調什麼（選填）"
              description="例：重點是加班費三個條件、對象是中小企業老闆、語氣輕鬆。AI 只會用你給的資料，不會自己補數字或法條。下方「描述」已有的品牌文字會當語氣參考。"
              value={hint}
              onChange={(e) => setHint(e.currentTarget.value)}
              autosize
              minRows={2}
              maxRows={5}
            />
            <Group justify="flex-end">
              {last && (
                <Button variant="default" leftSection={<IconDeviceFloppy size={16} />} onClick={save}>
                  存成同檔名 .txt
                </Button>
              )}
              <Button color="mint" leftSection={<IconSparkles size={16} />} loading={busy} onClick={write}>
                {last ? '再寫一版' : 'AI 寫貼文'}
              </Button>
            </Group>
            <Text size="xs" c="dimmed">使用 {cfg.provider === 'anthropic' ? 'Claude' : 'OpenAI'}・{cfg.model}，費用由你的金鑰帳戶支付。</Text>
          </>
        )}
      </Stack>
    </Card>
  );
}
