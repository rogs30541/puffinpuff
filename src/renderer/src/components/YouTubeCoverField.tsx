import { useState } from 'react';
import { Alert, Box, Button, Group, Slider, Stack, Text } from '@mantine/core';
import { IconMovie, IconPhoto, IconTrash } from '@tabler/icons-react';
import type { VideoSpec } from '../../../shared/types';

function toMediaUrl(filePath: string): string {
  return `puffin-media:///${encodeURI(filePath.replace(/\\/g, '/'))}`;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
}

interface Props {
  video: VideoSpec;
  value?: string;
  onChange: (path: string | undefined) => void;
}

export function YouTubeCoverField({ video, value, onChange }: Props) {
  const maxSec = Math.max(0, Math.floor((video.durationSec - 0.1) * 10) / 10);
  const [capturing, setCapturing] = useState(false);
  const [sec, setSec] = useState(Math.min(1, maxSec));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const landscape = video.width > video.height;

  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    try {
      const path = await job();
      if (path) onChange(path);
      return path;
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const capture = (at: number) => run(() => window.puffin.media.captureCover(video.filePath, at));

  const warnings: string[] = [];
  if (value && size) {
    if (size.w > size.h !== landscape) {
      warnings.push(landscape ? '影片是橫式，建議用 16:9 的封面' : '影片是直式，建議用 9:16 的封面');
    }
    if ((landscape ? size.w : size.h) < 640) {
      warnings.push(landscape ? '圖片寬度低於 640' : '圖片高度低於 640');
    }
  }

  return (
    <Box>
      <Text size="sm" fw={500}>封面</Text>
      <Text size="xs" c="dimmed" mb="xs">
        {landscape ? '建議 16:9' : '建議 9:16'}、JPG 或 PNG、50MB 以內。沒設定就由 YouTube 自動挑。
      </Text>
      <Group align="flex-start" gap="md" wrap="nowrap">
        {value && (
          <img
            src={toMediaUrl(value)}
            alt="YouTube 封面預覽"
            onLoad={(e) =>
              setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
            onError={() => setError('封面檔案讀不到，請重新選擇')}
            style={{
              width: landscape ? 240 : 124,
              aspectRatio: landscape ? '16/9' : '9/16',
              objectFit: 'contain',
              backgroundColor: '#000',
              borderRadius: 10,
              flexShrink: 0
            }}
          />
        )}
        <Stack gap="xs" style={{ flex: 1, minWidth: 0 }}>
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              leftSection={<IconPhoto size={14} />}
              disabled={busy}
              onClick={async () => {
                if (await run(() => window.puffin.media.pickCover())) setCapturing(false);
              }}
            >
              選擇圖片
            </Button>
            <Button
              size="xs"
              variant={capturing ? 'filled' : 'light'}
              leftSection={<IconMovie size={14} />}
              disabled={busy}
              onClick={async () => {
                setCapturing(true);
                await capture(sec);
              }}
            >
              從影片截取
            </Button>
            {value && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                leftSection={<IconTrash size={14} />}
                disabled={busy}
                onClick={() => {
                  setCapturing(false);
                  setError(null);
                  setSize(null);
                  onChange(undefined);
                }}
              >
                移除
              </Button>
            )}
          </Group>
          {capturing && (
            <Box>
              <Text size="xs" c="dimmed" mb={4}>
                拖到想要的畫面：{formatTime(sec)}
                {busy ? '，截取中…' : ''}
              </Text>
              <Slider
                thumbLabel="截取時間"
                min={0}
                max={maxSec}
                step={0.1}
                value={sec}
                label={formatTime}
                disabled={busy}
                onChange={setSec}
                onChangeEnd={capture}
              />
            </Box>
          )}
          {warnings.map((w) => (
            <Text key={w} size="xs" c="orange.8">{w}</Text>
          ))}
          {error && (
            <Alert color="red" p="xs">
              <Text size="xs">{error}</Text>
            </Alert>
          )}
        </Stack>
      </Group>
    </Box>
  );
}
