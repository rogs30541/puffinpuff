import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Checkbox,
  Group,
  Loader,
  Modal,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
  UnstyledButton
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconLock, IconRefresh, IconSend } from '@tabler/icons-react';
import {
  isPlatformOn,
  accountLabel,
  type AccountPublic,
  type CommentAction,
  type EngagementResult,
  type InboxComment,
  type InboxConversation,
  type Platform
} from '../../../shared/types';

type Tab = 'comments' | 'messages';
type Failure = { kind: 'permission' | 'error'; message: string };

const PLATFORM_NAME: Record<Platform, string> = {
  youtube: 'YouTube',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  tiktok: 'TikTok'
};
const COMMENT_PLATFORMS: Platform[] = ['facebook', 'instagram', 'threads', 'youtube'];
const MESSAGE_PLATFORMS: Platform[] = ['facebook', 'instagram'];
/** v0.16.0：私訊只有 FB／IG，Meta 隱藏時整個分頁藏起來 */
const MESSAGES_ENABLED = MESSAGE_PLATFORMS.some((p) => isPlatformOn(p));

const ACTION_LABEL: Record<CommentAction | 'unhide', string> = {
  hide: '隱藏',
  unhide: '取消隱藏',
  delete: '刪除',
  reject: '移除',
  approve: '核准'
};

const META_PERMISSIONS =
  'pages_show_list、pages_read_engagement、pages_manage_posts、publish_video、instagram_basic、instagram_content_publish、business_management、pages_read_user_content、pages_manage_engagement、instagram_manage_comments、pages_messaging、pages_manage_metadata、instagram_manage_messages';

function formatTime(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function showError(title: string, message: string): void {
  notifications.show({ title, message, color: 'red', icon: <IconAlertTriangle size={18} /> });
}

const needsReply = (c: InboxComment): boolean => !c.isMine && !c.replies.some((r) => r.isMine);

interface AuthorizePanelProps {
  platform: Platform;
  message?: string;
  onDone: () => void;
}

function AuthorizePanel({ platform, message, onDone }: AuthorizePanelProps) {
  const isMeta = platform === 'facebook' || platform === 'instagram';
  const [configId, setConfigId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isMeta) window.puffin.engagement.getMetaConfigId().then(setConfigId).catch(() => {});
  }, [isMeta]);

  const authorize = async () => {
    setBusy(true);
    const r = await window.puffin.engagement.authorize(platform, configId);
    setBusy(false);
    if (r.ok) onDone();
    else showError('授權失敗', r.message);
  };

  return (
    <Alert color="mango" radius="lg" icon={<IconLock size={18} />} title={message ? '還沒有留言／私訊權限' : '留言／私訊授權'}>
      <Stack gap="sm">
        <Text size="sm">這和發布用的授權是分開的，需要另外授權一次。</Text>
        {isMeta && (
          <>
            <Text size="sm">
              先在 Meta 開發者後台「商家專用 Facebook 登入 → 設定」新增一組登入設定，勾選這些權限，再把設定編號貼到下面：
            </Text>
            <Text size="xs" c="dimmed" style={{ userSelect: 'text' }}>
              {META_PERMISSIONS}
            </Text>
            <TextInput
              label="登入設定編號"
              value={configId}
              onChange={(e) => setConfigId(e.currentTarget.value)}
            />
            <Text size="sm">
              App 通過 Meta 審查前，私訊只能和在 App 裡有角色的人往來，一般客人的訊息讀不到。
            </Text>
          </>
        )}
        {platform === 'youtube' && (
          <Text size="sm">
            這個權限不在已通過的 Google 驗證範圍內，授權時可能出現「未經驗證」的提醒。
          </Text>
        )}
        {platform === 'threads' && (
          <Text size="sm">
            Meta 後台的 Threads 使用案例要先加入 threads_read_replies 和 threads_manage_replies。
          </Text>
        )}
        {message && (
          <Text size="xs" c="dimmed">
            平台回應：{message}
          </Text>
        )}
        <Group>
          <Button
            color="mint"
            loading={busy}
            onClick={authorize}
            disabled={isMeta && !configId.trim()}
          >
            授權 {isMeta ? 'Facebook／Instagram' : PLATFORM_NAME[platform]}
          </Button>
        </Group>
      </Stack>
    </Alert>
  );
}

interface CommentCardProps {
  comment: InboxComment;
  accountId: number;
  onChanged: () => void;
}

function CommentCard({ comment, accountId, onChanged }: CommentCardProps) {
  const [draft, setDraft] = useState('');
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ c: InboxComment; action: CommentAction } | null>(null);

  const run = async (title: string, fn: () => Promise<EngagementResult<void>>) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) {
      showError(`${title}失敗`, r.message);
      return false;
    }
    notifications.show({ title: `${title}完成`, message: '', color: 'mint' });
    onChanged();
    return true;
  };

  const act = (c: InboxComment, action: CommentAction | 'unhide') =>
    run(ACTION_LABEL[action], () => window.puffin.engagement.moderate(accountId, c.id, action));

  const sendReply = async () => {
    const ok = await run('回覆', () =>
      window.puffin.engagement.reply(accountId, comment.id, draft)
    );
    if (ok) {
      setDraft('');
      setReplying(false);
    }
  };

  const row = (c: InboxComment) => (
    <Box>
      <Group gap="xs">
        <Text size="sm" fw={600}>
          {c.author}
        </Text>
        <Text size="xs" c="dimmed">
          {formatTime(c.createdAt)}
        </Text>
        {c.isMine && <Badge size="xs" color="mint" variant="light">我</Badge>}
        {c.hidden && <Badge size="xs" color="walnut" variant="light">已隱藏</Badge>}
        {c.held && <Badge size="xs" color="mango" variant="light">待審核</Badge>}
      </Group>
      <Text
        size="sm"
        style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text' }}
      >
        {c.text || '（沒有文字）'}
      </Text>
      <Group gap={4} mt={4}>
        {c === comment && !c.held && (
          <Button
            size="compact-xs"
            variant="subtle"
            color="mint"
            onClick={() => setReplying(!replying)}
          >
            回覆
          </Button>
        )}
        {c.actions.map((a) => {
          const action = a === 'hide' && c.hidden ? 'unhide' : a;
          const destructive = a === 'delete' || a === 'reject';
          return (
            <Button
              key={a}
              size="compact-xs"
              variant="subtle"
              color={destructive ? 'red' : 'walnut'}
              disabled={busy}
              onClick={() => (destructive ? setConfirm({ c, action: a }) : act(c, action))}
            >
              {ACTION_LABEL[action]}
            </Button>
          );
        })}
      </Group>
    </Box>
  );

  return (
    <Card>
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap">
          <Text size="xs" c="dimmed" lineClamp={1}>
            貼文：{comment.postTitle || '（沒有文字）'}
          </Text>
          {comment.postUrl && (
            <Anchor size="xs" href={comment.postUrl} target="_blank" style={{ flexShrink: 0 }}>
              開啟貼文
            </Anchor>
          )}
        </Group>
        {row(comment)}
        {comment.replies.length > 0 && (
          <Stack gap="sm" pl="md" style={{ borderLeft: '2px solid #E5DCD3' }}>
            {comment.replies.map((r) => (
              <div key={r.id}>{row(r)}</div>
            ))}
          </Stack>
        )}
        {replying && (
          <Group align="flex-end" wrap="nowrap">
            <Textarea
              style={{ flex: 1 }}
              aria-label="回覆內容"
              placeholder={`回覆 ${comment.author}`}
              autosize
              minRows={1}
              maxRows={6}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
            <Button color="mint" loading={busy} disabled={!draft.trim()} onClick={sendReply}>
              送出
            </Button>
          </Group>
        )}
      </Stack>
      <Modal
        opened={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm ? `${ACTION_LABEL[confirm.action]}這則留言？` : ''}
        centered
      >
        <Stack>
          <Text size="sm" lineClamp={4}>
            {confirm?.c.author}：{confirm?.c.text}
          </Text>
          <Text size="sm" c="red">
            這個動作無法復原。
          </Text>
          <Group justify="flex-end">
            <Button variant="subtle" color="walnut" onClick={() => setConfirm(null)}>
              取消
            </Button>
            <Button
              color="red"
              loading={busy}
              onClick={async () => {
                if (confirm && (await act(confirm.c, confirm.action))) setConfirm(null);
              }}
            >
              {confirm ? ACTION_LABEL[confirm.action] : ''}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}

interface ConversationsProps {
  items: InboxConversation[];
  accountId: number;
  onChanged: () => void;
}

function Conversations({ items, accountId, onChanged }: ConversationsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const current = items.find((c) => c.id === openId) ?? items[0];
  const draft = drafts[current.id] ?? '';
  const canReply =
    current.recipientId !== null && current.replyUntil !== null && current.replyUntil > Date.now();

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [current.id, current.messages.length]);

  const send = async () => {
    if (!current.recipientId) return;
    setBusy(true);
    const r = await window.puffin.engagement.send(accountId, current.recipientId, draft);
    setBusy(false);
    if (!r.ok) {
      showError('訊息沒有送出', r.message);
      return;
    }
    setOpenId(current.id); // 重新整理後排序會變，固定留在同一個對話
    setDrafts((d) => ({ ...d, [current.id]: '' }));
    onChanged();
  };

  return (
    <Card p={0}>
      <Group gap={0} wrap="nowrap" align="stretch" h={520}>
        <ScrollArea w={260} style={{ borderRight: '1px solid #E5DCD3', flexShrink: 0 }}>
          {items.map((c) => {
            const last = c.messages[c.messages.length - 1];
            return (
              <UnstyledButton
                key={c.id}
                w="100%"
                p="sm"
                aria-current={c.id === current.id}
                onClick={() => setOpenId(c.id)}
                style={{ backgroundColor: c.id === current.id ? '#E2F5EC' : undefined }}
              >
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <Text size="sm" fw={600} lineClamp={1}>
                    {c.name}
                  </Text>
                  {last && !last.isMine && (
                    <Badge size="xs" color="mango" variant="light" style={{ flexShrink: 0 }}>
                      待回覆
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {last?.text ?? ''}
                </Text>
                <Text size="xs" c="dimmed">
                  {formatTime(c.updatedAt)}
                </Text>
              </UnstyledButton>
            );
          })}
        </ScrollArea>
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text fw={600} p="sm" style={{ borderBottom: '1px solid #E5DCD3' }}>
            {current.name}
          </Text>
          <ScrollArea style={{ flex: 1 }} p="sm">
            <Stack gap="xs">
              {current.messages.map((m) => (
                <Box
                  key={m.id}
                  style={{ alignSelf: m.isMine ? 'flex-end' : 'flex-start', maxWidth: '75%' }}
                >
                  <Box
                    px="sm"
                    py={6}
                    style={{ borderRadius: 14, backgroundColor: m.isMine ? '#E2F5EC' : '#F4EEE7' }}
                  >
                    <Text
                      size="sm"
                      style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text' }}
                    >
                      {m.text}
                    </Text>
                  </Box>
                  <Text size="xs" c="dimmed" ta={m.isMine ? 'right' : 'left'}>
                    {formatTime(m.createdAt)}
                  </Text>
                </Box>
              ))}
              <div ref={bottom} />
            </Stack>
          </ScrollArea>
          <Box p="sm" style={{ borderTop: '1px solid #E5DCD3' }}>
            {canReply ? (
              <Group align="flex-end" wrap="nowrap">
                <Textarea
                  style={{ flex: 1 }}
                  aria-label="訊息內容"
                  placeholder="輸入訊息"
                  description={`可回覆到 ${formatTime(current.replyUntil ?? 0)}`}
                  autosize
                  minRows={1}
                  maxRows={5}
                  value={draft}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    setDrafts((d) => ({ ...d, [current.id]: v }));
                  }}
                />
                <Button
                  color="mint"
                  loading={busy}
                  disabled={!draft.trim()}
                  onClick={send}
                  leftSection={<IconSend size={16} />}
                >
                  送出
                </Button>
              </Group>
            ) : (
              <Text size="sm" c="dimmed">
                對方最後一則訊息已超過 24 小時，這裡不能回覆。請到{' '}
                <Anchor href="https://business.facebook.com/latest/inbox" target="_blank">
                  Meta 收件匣
                </Anchor>{' '}
                處理。
              </Text>
            )}
          </Box>
        </Stack>
      </Group>
    </Card>
  );
}

export function InboxPage() {
  const [accounts, setAccounts] = useState<AccountPublic[] | null>(null);
  const [tab, setTab] = useState<Tab>('comments');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [comments, setComments] = useState<InboxComment[]>([]);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const request = useRef(0);

  const loadAccounts = useCallback(async () => {
    setAccounts(await window.puffin.accounts.list());
  }, []);
  useEffect(() => {
    loadAccounts().catch((e) => showError('讀取帳號失敗', (e as Error).message));
  }, [loadAccounts]);

  const platforms = tab === 'comments' ? COMMENT_PLATFORMS : MESSAGE_PLATFORMS;
  const usable = (accounts ?? []).filter(
    (a) =>
      platforms.includes(a.platform) &&
      isPlatformOn(a.platform)
  );
  const selected = usable.find((a) => String(a.id) === accountId) ?? usable[0] ?? null;
  const selectedId = selected?.id ?? null;
  const key = `${tab}:${selectedId}`;

  const load = useCallback(async () => {
    if (selectedId === null) return;
    const mine = ++request.current;
    const api = window.puffin.engagement;
    setLoading(true);
    let fail: Failure | null = null;
    if (tab === 'comments') {
      const r = await api.comments(selectedId);
      if (mine !== request.current) return; // 已切到別的帳號，丟棄舊結果
      if (r.ok) setComments(r.data);
      else fail = r;
    } else {
      const r = await api.conversations(selectedId);
      if (mine !== request.current) return;
      if (r.ok) setConversations(r.data);
      else fail = r;
    }
    setFailure(fail);
    setLoading(false);
    setLoadedKey(`${tab}:${selectedId}`);
  }, [selectedId, tab]);
  useEffect(() => {
    load();
  }, [load]);

  const ready = loadedKey === key;
  const shown = onlyPending ? comments.filter(needsReply) : comments;
  const empty = (text: string) => (
    <Center py="xl">
      <Text c="dimmed">{text}</Text>
    </Center>
  );
  const spinner = (
    <Center py="xl">
      <Loader color="mint" />
    </Center>
  );

  const renderBody = () => {
    if (accounts === null) return spinner;
    if (!selected) {
      return empty(
        tab === 'comments'
          ? '還沒有可管理留言的帳號，請先到帳號頁連線。'
          : '還沒有 Facebook 或 Instagram 帳號，請先到帳號頁連線。'
      );
    }
    if (!ready) return spinner;
    if (showAuth || failure?.kind === 'permission') {
      return (
        <AuthorizePanel
          key={selected.platform}
          platform={selected.platform}
          message={failure?.message}
          onDone={() => {
            setShowAuth(false);
            loadAccounts();
            load();
          }}
        />
      );
    }
    if (failure) {
      return (
        <Alert color="red" radius="lg" icon={<IconAlertTriangle size={18} />} title="讀取失敗">
          {failure.message}
        </Alert>
      );
    }
    if (tab === 'messages') {
      if (conversations.length === 0) return empty('沒有對話。');
      return (
        <Conversations
          key={key}
          items={conversations}
          accountId={selected.id}
          onChanged={load}
        />
      );
    }
    if (shown.length === 0) {
      return empty(onlyPending ? '沒有待回覆的留言。' : '最近的貼文沒有留言。');
    }
    return (
      <Stack gap="sm">
        {shown.map((c) => (
          <CommentCard key={c.id} comment={c} accountId={selected.id} onChanged={load} />
        ))}
      </Stack>
    );
  };

  return (
    <Stack gap="lg" py="md">
      <div>
        <Title order={2} c="walnut.8">
          互動
        </Title>
        <Text c="dimmed" size="sm" mt={4}>
          {MESSAGES_ENABLED ? '查看並回覆最近貼文的留言，以及 Facebook、Instagram 私訊。' : '查看並回覆 YouTube 影片的留言。'}
        </Text>
      </div>
      <Group>
        {MESSAGES_ENABLED && <SegmentedControl
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          data={[
            { value: 'comments', label: '留言' },
            { value: 'messages', label: '私訊' }
          ]}
        />}
        <Select
          style={{ flex: 1 }}
          aria-label="帳號"
          placeholder="選擇帳號"
          allowDeselect={false}
          value={selected ? String(selected.id) : null}
          onChange={(v) => {
            setShowAuth(false);
            setAccountId(v);
          }}
          data={platforms
            .map((p) => ({
              group: PLATFORM_NAME[p],
              items: usable
                .filter((a) => a.platform === p)
                .map((a) => ({ value: String(a.id), label: accountLabel(a) }))
            }))
            .filter((g) => g.items.length > 0)}
        />
        <Button
          variant="light"
          color="mint"
          leftSection={<IconRefresh size={16} />}
          loading={loading}
          disabled={!selected}
          onClick={load}
        >
          重新整理
        </Button>
        <Button
          variant="subtle"
          color="walnut"
          disabled={!selected}
          aria-expanded={showAuth}
          onClick={() => setShowAuth(!showAuth)}
        >
          授權
        </Button>
      </Group>
      {tab === 'comments' && ready && !failure && !showAuth && (
        <Checkbox
          color="mint"
          label={`只看待回覆（${comments.filter(needsReply).length}）`}
          checked={onlyPending}
          onChange={(e) => setOnlyPending(e.currentTarget.checked)}
        />
      )}
      {renderBody()}
    </Stack>
  );
}
