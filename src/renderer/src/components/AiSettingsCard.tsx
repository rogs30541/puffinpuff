/** v0.17.0：設定頁「AI 寫貼文」——服務商、模型、金鑰（Windows DPAPI 加密存在本機） */
import { useEffect, useState } from 'react';
import { Button, Card, Divider, Group, PasswordInput, SegmentedControl, Stack, Text, TextInput, Title, Badge } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconSparkles } from '@tabler/icons-react';
import type { AiConfigPublic, AiProvider } from '../../../shared/types';

const DEFAULT_MODEL: Record<AiProvider, string> = { anthropic: 'claude-opus-5-6', openai: '' };

export function AiSettingsCard(): JSX.Element {
  const [cfg, setCfg] = useState<AiConfigPublic | null>(null);
  const [provider, setProvider] = useState<AiProvider>('anthropic');
  const [model, setModel] = useState(DEFAULT_MODEL.anthropic);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.puffin.ai.getConfig().then((c) => {
      setCfg(c);
      setProvider(c.provider);
      setModel(c.model);
    });
  }, []);

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const c = await window.puffin.ai.setConfig({ provider, model, apiKey: key || undefined });
      setCfg(c);
      setKey('');
      notifications.show({ title: '已儲存', message: c.hasKey ? '金鑰已加密存在本機' : '還沒填金鑰', color: 'mint' });
    } catch (e) {
      notifications.show({ title: '儲存失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Stack gap="md">
        <Group gap="sm">
          <IconSparkles size={20} color="#6FBF9D" />
          <Title order={4} c="walnut.7">AI 寫貼文</Title>
          {cfg?.hasKey ? <Badge color="mint" variant="light">已設定</Badge> : <Badge color="gray" variant="light">未設定</Badge>}
        </Group>
        <Divider />
        <Text size="xs" c="dimmed">
          發布頁可以讓 AI 看影片畫面寫標題、說明與 hashtag。用你自己的金鑰，費用由你的帳戶支付；金鑰用 Windows DPAPI 加密存在本機，不會上傳到海鸚的伺服器。
          用 MCP 連接的 AI（例如 Claude）也可以自己寫好再發，不需要這裡的金鑰。
        </Text>
        <SegmentedControl
          value={provider}
          onChange={(v) => {
            const p = v as AiProvider;
            setProvider(p);
            setModel(p === cfg?.provider ? cfg.model : DEFAULT_MODEL[p]);
          }}
          data={[
            { value: 'anthropic', label: 'Claude（Anthropic）' },
            { value: 'openai', label: 'OpenAI' }
          ]}
        />
        <TextInput
          label="模型"
          description={
            provider === 'anthropic'
              ? '預設 claude-opus-5-6（需要帳戶開啟 30 天資料保留；不行就改 claude-opus-5-5）。被安全機制擋下時會自動改用合適的模型重寫。'
              : '填你帳戶可用、支援看圖與結構化輸出的模型名稱'
          }
          value={model}
          onChange={(e) => setModel(e.currentTarget.value)}
        />
        <PasswordInput
          label="API 金鑰"
          description={cfg?.hasKey ? '已存一組金鑰；留空就沿用，填新的會覆蓋' : provider === 'anthropic' ? '到 Claude Console（platform.claude.com）建立' : '到 OpenAI 平台建立'}
          value={key}
          onChange={(e) => setKey(e.currentTarget.value)}
          autoComplete="off"
        />
        <Group justify="flex-end">
          {cfg?.hasKey && (
            <Button
              variant="default"
              color="red"
              onClick={async () => {
                await window.puffin.ai.clearKey();
                setCfg(await window.puffin.ai.getConfig());
              }}
            >
              清除金鑰
            </Button>
          )}
          <Button color="mint" loading={busy} onClick={save}>儲存</Button>
        </Group>
      </Stack>
    </Card>
  );
}
