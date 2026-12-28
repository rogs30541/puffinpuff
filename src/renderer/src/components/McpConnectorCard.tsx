/** v0.17.0：設定頁「MCP 連接器」——讓 Claude 等 AI 透過 MCP 操作海鸚泡芙發片 */
import { Button, Card, Code, Divider, Group, List, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlugConnected } from '@tabler/icons-react';

export function McpConnectorCard(): JSX.Element {
  const get = async (): Promise<void> => {
    try {
      const p = await window.puffin.mcp.saveConnector();
      notifications.show({ title: '已存到「下載」', message: p, color: 'mint' });
    } catch (e) {
      notifications.show({ title: '取得失敗', message: (e as Error).message, color: 'red' });
    }
  };
  return (
    <Card>
      <Stack gap="md">
        <Group gap="sm">
          <IconPlugConnected size={20} color="#6FBF9D" />
          <Title order={4} c="walnut.7">MCP 連接器</Title>
        </Group>
        <Divider />
        <Text size="xs" c="dimmed">
          裝好後可以直接跟 Claude 說「把 D:\影片\0105.mp4 寫好貼文、明晚八點排程發 YouTube」。AI 會先看影片、寫貼文，跟你確認後才發布或排程。
          連接器只連這台電腦上的海鸚泡芙（<Code>127.0.0.1:39890</Code>），App 要開著。
        </Text>
        <List size="xs" c="dimmed">
          <List.Item>按下方按鈕，連接器會存到「下載」資料夾</List.Item>
          <List.Item>Claude 桌面版 → 設定 → 擴充功能，把 PuffinPuff-Connector.mcpb 拖進去安裝</List.Item>
          <List.Item>可用工具：看影片、存同檔名貼文檔、立即發布、排程、改時間、取消排程、查進度與歷史</List.Item>
        </List>
        <Group justify="flex-end">
          <Button color="mint" onClick={get}>取得連接器</Button>
        </Group>
      </Stack>
    </Card>
  );
}
