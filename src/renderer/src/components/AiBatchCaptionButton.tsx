/** v0.17.0：批量影片——讓 AI 替還沒有貼文檔的影片一支一支寫 */
import { useEffect, useState } from 'react';
import { Button, Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconSparkles } from '@tabler/icons-react';
import type { CaptionFile, FolderVideoFile } from '../../../shared/types';

interface Props {
  files: FolderVideoFile[];
  styleReference: string;
  onWritten(path: string, caption: CaptionFile): void;
}

export function AiBatchCaptionButton({ files, styleReference, onWritten }: Props): JSX.Element | null {
  const [hasKey, setHasKey] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [save, setSave] = useState(true);

  useEffect(() => {
    window.puffin.ai.getConfig().then((c) => setHasKey(c.hasKey)).catch(() => {});
  }, []);

  if (!hasKey || files.length === 0) return null;

  const run = async (): Promise<void> => {
    const list = [...files];
    setProgress({ done: 0, total: list.length });
    let failed = 0;
    for (const [i, f] of list.entries()) {
      try {
        const c = await window.puffin.ai.writeCaption({ videoPath: f.path, styleReference, platforms: ['youtube'] });
        onWritten(f.path, c);
        if (save) await window.puffin.ai.saveCaption(f.path, c).catch(() => {});
      } catch (e) {
        failed++;
        console.warn('[ai] batch caption failed', f.name, e);
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setProgress(null);
    notifications.show({
      title: 'AI 寫完了',
      message: failed ? `${list.length - failed} 支完成，${failed} 支失敗（可再按一次重試）` : `${list.length} 支都寫好了`,
      color: failed ? 'orange' : 'mint'
    });
  };

  return (
    <Group gap="sm">
      <Button size="xs" variant="light" color="mint" leftSection={<IconSparkles size={14} />} loading={!!progress} onClick={run}>
        AI 替 {files.length} 支沒有貼文檔的影片寫
      </Button>
      {progress ? (
        <Text size="xs" c="dimmed">{progress.done} / {progress.total}</Text>
      ) : (
        <Text size="xs" c="dimmed" style={{ cursor: 'pointer' }} onClick={() => setSave(!save)}>
          {save ? '☑' : '☐'} 寫完存成同檔名 .txt
        </Text>
      )}
    </Group>
  );
}
