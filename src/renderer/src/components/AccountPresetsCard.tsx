import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Button, Card, Group, Select, Stack, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import {
  PRESET_PLATFORMS,
  PRESET_PLATFORM_NAMES,
  accountLabel,
  type AccountPreset,
  type AccountPublic
} from '../../../shared/types';
import { savePresets, useAccountPresets } from '../lib/accountPresets';

export function AccountPresetsCard({ accounts }: { accounts: AccountPublic[] }) {
  const [stored] = useAccountPresets();
  const [list, setList] = useState<AccountPreset[]>([]);
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) setList(stored);
  }, [stored]);

  // 改完 0.5 秒自動存
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => {
      savePresets(list.map((p) => ({ ...p, name: p.name.trim() || '未命名組合' })))
        .then(() => {
          dirty.current = false;
        })
        .catch((e) =>
          notifications.show({ title: '帳號組合儲存失敗', message: (e as Error).message, color: 'red' })
        );
    }, 500);
    return () => clearTimeout(t);
  }, [list]);

  const edit = (next: AccountPreset[]) => {
    dirty.current = true;
    setList(next);
  };
  const update = (id: string, patch: Partial<AccountPreset>) =>
    edit(list.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <Card>
      <Group justify="space-between" mb="xs">
        <div>
          <Title order={4} c="walnut.8">帳號組合</Title>
          <Text size="xs" c="dimmed" mt={2}>
            先把每個品牌在各平台的帳號綁成一組。發布和批量匯入時選組合，平台與帳號會自動帶入。
          </Text>
        </div>
        <Button
          size="xs"
          variant="light"
          color="mint"
          leftSection={<IconPlus size={14} />}
          onClick={() =>
            edit([
              ...list,
              { id: `p${Date.now().toString(36)}`, name: `組合 ${list.length + 1}`, accounts: {} }
            ])
          }
        >
          新增組合
        </Button>
      </Group>

      {list.length === 0 && (
        <Text size="sm" c="dimmed">還沒有組合。按「新增組合」開始。</Text>
      )}

      <Stack gap="sm">
        {list.map((preset) => (
          <Card key={preset.id} withBorder padding="sm" radius="md">
            <Group align="flex-end" gap="sm" wrap="wrap">
              <TextInput
                label="組合名稱"
                value={preset.name}
                onChange={(e) => update(preset.id, { name: e.currentTarget.value })}
                w={160}
                size="xs"
              />
              {PRESET_PLATFORMS.map((platform) => {
                const options = accounts.filter((a) => a.platform === platform);
                const id = preset.accounts[platform];
                const missing = id !== undefined && !options.some((a) => a.id === id);
                return (
                  <Select
                    key={platform}
                    label={PRESET_PLATFORM_NAMES[platform]}
                    placeholder={options.length ? '不發布' : '未連線'}
                    disabled={options.length === 0 && !missing}
                    data={options.map((a) => ({ value: String(a.id), label: accountLabel(a) }))}
                    value={id !== undefined && !missing ? String(id) : null}
                    error={missing ? '帳號已移除，請重選' : undefined}
                    clearable
                    onChange={(v) => {
                      const next = { ...preset.accounts };
                      if (v) next[platform] = Number(v);
                      else delete next[platform];
                      update(preset.id, { accounts: next });
                    }}
                    w={190}
                    size="xs"
                  />
                );
              })}
              <Tooltip label="刪除這個組合">
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={`刪除 ${preset.name}`}
                  onClick={() => edit(list.filter((p) => p.id !== preset.id))}
                >
                  <IconTrash size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>
          </Card>
        ))}
      </Stack>
    </Card>
  );
}
