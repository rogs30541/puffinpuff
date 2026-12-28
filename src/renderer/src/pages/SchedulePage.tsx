import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import {
  Stack,
  Title,
  Text,
  Badge,
  Group,
  Card,
  Center,
  Loader,
  Button,
  Modal,
  Table,
  ScrollArea,
  Avatar,
  Divider,
  TextInput,
  NumberInput,
  Checkbox,
  Box,
  Textarea,
  Radio,
  SegmentedControl,
  Alert,
  Select
} from '@mantine/core';
import { DateTimePicker, DatePickerInput, TimeInput } from '@mantine/dates';
import { Calendar, dayjsLocalizer, Views, type View, type ToolbarProps } from 'react-big-calendar';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-tw';
import { notifications } from '@mantine/notifications';
import {
  IconCalendarEvent,
  IconCalendarTime,
  IconClock,
  IconTrash,
  IconFolder,
  IconAlertTriangle,
  IconCheck,
  IconBrandYoutube,
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandThreads,
  IconBrandTiktok,
  IconShieldCheck,
  type Icon
} from '@tabler/icons-react';
import {
  BRAND_DEFAULTS,
  substituteTitleFilename,
  isPlatformOn,
  accountLabel,
  resolvePreset,
  type AccountPublic,
  type BulkScheduleRow,
  type FolderVideoFile,
  type CaptionFile,
  type PostRecord
} from '../../../shared/types';
import { getLastPresetId, rememberPreset, useAccountPresets } from '../lib/accountPresets';
import { VideoPreviewModal } from '../components/VideoPreviewModal';
import { ImagePostBulkModal } from '../components/ImagePostBulkModal';
import { WatchersModal } from '../components/WatchersModal';
import { TemplateApplyBar } from '../components/TemplateApplyBar';
import { AiBatchCaptionButton } from '../components/AiBatchCaptionButton';

/** v0.16.0：批量影片可選的平台＝目前開放的；圖文只有 FB／IG，Meta 隱藏時整個藏起來 */
const BULK_PLATFORMS = (['youtube', 'facebook', 'instagram'] as const).filter((p) => isPlatformOn(p));
const IMAGE_POSTS_ENABLED = isPlatformOn('facebook') || isPlatformOn('instagram');

const PLATFORM_ICON: Record<
  'youtube' | 'facebook' | 'instagram' | 'threads' | 'tiktok',
  { icon: Icon; color: string; name: string }
> = {
  youtube: { icon: IconBrandYoutube, color: '#FF0000', name: 'YouTube' },
  facebook: { icon: IconBrandFacebook, color: '#1877F2', name: 'Facebook' },
  instagram: { icon: IconBrandInstagram, color: '#E4405F', name: 'Instagram' },
  threads: { icon: IconBrandThreads, color: '#000000', name: 'Threads' },
  tiktok: { icon: IconBrandTiktok, color: '#010101', name: 'TikTok' }
};

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function timeUntil(ts: number): string {
  const diff = ts - Date.now();
  if (diff < 0) return '已過時';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} 分鐘後`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小時 ${mins % 60} 分後`;
  const days = Math.floor(hours / 24);
  return `${days} 天 ${hours % 24} 小時後`;
}

function formatSize(b: number): string {
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

dayjs.locale('zh-tw');
const localizer = dayjsLocalizer(dayjs);

const CALENDAR_MESSAGES = {
  today: '今天',
  previous: '◀',
  next: '▶',
  month: '月',
  week: '週',
  day: '天',
  agenda: '天', // v0.9.5：agenda 清單檢視取代 24 小時格線當「天」
  date: '日期',
  time: '時間',
  event: '排程',
  noEventsInRange: '此區間沒有排程',
  showMore: (total: number) => `+${total} 更多`,
  allDay: '全天',
  yesterday: '昨天',
  tomorrow: '明天',
  work_week: '工作週'
};

interface CalendarEvent {
  id: number;
  title: string;
  start: Date;
  end: Date;
  resource: PostRecord;
}

function toMediaUrl(filePath: string | null): string | undefined {
  if (!filePath) return undefined;
  return `puffin-media:///${encodeURI(filePath.replace(/\\/g, '/'))}`;
}

function getEnabledPlatforms(
  post: PostRecord
): ('youtube' | 'facebook' | 'instagram' | 'threads' | 'tiktok')[] {
  if (!post.contentJson) return [];
  try {
    const c = JSON.parse(post.contentJson);
    const result: ('youtube' | 'facebook' | 'instagram' | 'threads' | 'tiktok')[] = [];
    if (c.perPlatform?.youtube?.enabled) result.push('youtube');
    if (c.perPlatform?.facebook?.enabled) result.push('facebook');
    if (c.perPlatform?.instagram?.enabled) result.push('instagram');
    if (c.perPlatform?.threads?.enabled) result.push('threads');
    if (c.perPlatform?.tiktok?.enabled) result.push('tiktok');
    return result;
  } catch {
    return [];
  }
}

interface BulkImportModalProps {
  opened: boolean;
  onClose: () => void;
  onImported: () => void;
}

function BulkImportModal({ opened, onClose, onImported }: BulkImportModalProps) {
  const [files, setFiles] = useState<FolderVideoFile[]>([]);
  const [folderPath, setFolderPath] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // 排程模式
  const [scheduleMode, setScheduleMode] = useState<'interval' | 'daily'>('daily');

  // 模式 A：間隔
  const [startAt, setStartAt] = useState<Date>(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 5);
    d.setSeconds(0, 0);
    return d;
  });
  const [intervalHours, setIntervalHours] = useState<number>(24);
  const [intervalMinutes, setIntervalMinutes] = useState<number>(0);

  // 模式 B：每日定時
  const [dailyStartDate, setDailyStartDate] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [postsPerDay, setPostsPerDay] = useState<number>(1);
  // 至多 3 個時段；長度恆 = postsPerDay
  const [dailyTimes, setDailyTimes] = useState<string[]>(['20:00', '14:00', '10:00']);
  const [daysGap, setDaysGap] = useState<number>(1);
  const [skipWeekends, setSkipWeekends] = useState<boolean>(false);

  const updateDailyTime = (slotIdx: number, value: string) => {
    setDailyTimes((prev) => {
      const next = [...prev];
      next[slotIdx] = value;
      return next;
    });
  };

  // 其他全域
  const [platforms, setPlatforms] = useState<('youtube' | 'facebook' | 'instagram')[]>(
    BULK_PLATFORMS
  );
  const [privacy, setPrivacy] = useState<'public' | 'private'>('public');
  const [description, setDescription] = useState('');
  const [hashtags, setHashtags] = useState(BRAND_DEFAULTS.hashtags);
  const [titleTemplate, setTitleTemplate] = useState(BRAND_DEFAULTS.titleTemplate);

  // v0.2.9：多帳號管理
  const [accounts, setAccounts] = useState<AccountPublic[]>([]);
  const [targetYouTube, setTargetYouTube] = useState<string | null>(null);
  const [targetFacebook, setTargetFacebook] = useState<string | null>(null);
  const [targetInstagram, setTargetInstagram] = useState<string | null>(null);

  // Modal 打開時載入帳號清單，並自動選第一個帳號當預設
  useEffect(() => {
    if (!opened) return;
    window.puffin.accounts.list().then((list) => {
      setAccounts(list);
      const firstYT = list.find((a) => a.platform === 'youtube');
      const firstFB = list.find((a) => a.platform === 'facebook');
      const firstIG = list.find((a) => a.platform === 'instagram');
      setTargetYouTube(firstYT ? String(firstYT.id) : null);
      setTargetFacebook(firstFB ? String(firstFB.id) : null);
      setTargetInstagram(firstIG ? String(firstIG.id) : null);
    }).catch((e) => {
      console.warn('load accounts failed', e);
    });
  }, [opened]);

  // 帳號組合：選了就自動帶平台與帳號；開啟時套上次用的
  const [presets] = useAccountPresets();
  const applyPresetById = (id: string | null) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    rememberPreset(preset.id);
    const r = resolvePreset(preset, accounts);
    setPlatforms(BULK_PLATFORMS.filter((p) => r[p] !== undefined));
    setTargetYouTube(r.youtube !== undefined ? String(r.youtube) : null);
    setTargetFacebook(r.facebook !== undefined ? String(r.facebook) : null);
    setTargetInstagram(r.instagram !== undefined ? String(r.instagram) : null);
  };
  useEffect(() => {
    if (opened && accounts.length > 0) applyPresetById(getLastPresetId());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, accounts, presets]);
  const currentPreset =
    presets.find((preset) => {
      const r = resolvePreset(preset, accounts);
      const want = BULK_PLATFORMS.filter((p) => r[p] !== undefined);
      return (
        want.length === platforms.length &&
        want.every((p) => platforms.includes(p)) &&
        (r.youtube === undefined || String(r.youtube) === targetYouTube) &&
        (r.facebook === undefined || String(r.facebook) === targetFacebook) &&
        (r.instagram === undefined || String(r.instagram) === targetInstagram)
      );
    }) ?? null;

  const ytAccounts = useMemo(() => accounts.filter((a) => a.platform === 'youtube'), [accounts]);
  const fbAccounts = useMemo(() => accounts.filter((a) => a.platform === 'facebook'), [accounts]);
  const igAccounts = useMemo(() => accounts.filter((a) => a.platform === 'instagram'), [accounts]);

  // 每筆可個別覆寫的標題
  const [titleOverrides, setTitleOverrides] = useState<Record<string, string>>({});

  // 同檔名圖片自動當 YouTube 封面
  const [useCovers, setUseCovers] = useState(true);
  // v0.17.0：每支影片自己的貼文（同檔名貼文檔；AI 代寫的放 captionOverrides）
  const [useCaptions, setUseCaptions] = useState(true);
  const [captionOverrides, setCaptionOverrides] = useState<Record<string, CaptionFile>>({});
  const captionOf = (f: FolderVideoFile): CaptionFile | undefined =>
    captionOverrides[f.path] ?? (useCaptions ? f.caption : undefined);
  const captionCount = files.filter((f) => f.caption).length;
  const coverCount = files.filter((f) => f.coverPath).length;
  const showCovers = platforms.includes('youtube') && coverCount > 0;

  const intervalMs = (intervalHours * 60 + intervalMinutes) * 60 * 1000;

  /** 計算第 idx 支影片的排程時間（基於 scheduleMode）*/
  const computeScheduledAt = (idx: number): number => {
    if (scheduleMode === 'interval') {
      return startAt.getTime() + idx * intervalMs;
    }
    // daily 模式：每天 postsPerDay 支，依 dailyTimes[slotIdx] 時段排
    const N = Math.max(1, postsPerDay);
    const groupIdx = Math.floor(idx / N); // 第幾天
    const slotIdx = idx % N; // 該天第幾個時段
    const slotTime = dailyTimes[slotIdx] ?? '20:00';
    const [hStr, mStr] = slotTime.split(':');
    const hour = parseInt(hStr ?? '20', 10);
    const minute = parseInt(mStr ?? '0', 10);

    const d = new Date(dailyStartDate);
    d.setHours(0, 0, 0, 0);

    // 推進 groupIdx 個 daysGap，含跳週末
    for (let i = 0; i < groupIdx; i++) {
      d.setDate(d.getDate() + daysGap);
      if (skipWeekends) {
        while (d.getDay() === 0 || d.getDay() === 6) {
          d.setDate(d.getDate() + 1);
        }
      }
    }
    // 起始日若也是週末且勾跳週末 → 推到下個工作日
    if (skipWeekends && groupIdx === 0) {
      while (d.getDay() === 0 || d.getDay() === 6) {
        d.setDate(d.getDate() + 1);
      }
    }

    d.setHours(hour, minute, 0, 0);
    return d.getTime();
  };

  // 計算每支影片排程時間
  const computedRows = useMemo<BulkScheduleRow[]>(() => {
    return files.map((file, idx) => {
      // 用標題模板替換 {檔名}（檔名自動去副檔名）
      const baseTitle = substituteTitleFilename(titleTemplate, file.name);
      const ownCaption = captionOf(file);
      const title = titleOverrides[file.path] ?? ownCaption?.common.title ?? baseTitle;
      // 表格裡手改過的標題優先，不被貼文檔蓋掉
      const caption = ownCaption && titleOverrides[file.path] !== undefined
        ? { ...ownCaption, common: { ...ownCaption.common, title: undefined } }
        : ownCaption;
      const scheduledAt = computeScheduledAt(idx);
      const errors: string[] = [];
      const warnings: string[] = [];
      if (!title.trim()) errors.push('title 必填');
      if (scheduledAt < Date.now()) warnings.push('時間在過去，會立即觸發');
      if (platforms.length === 0) errors.push('platforms 必填');
      // v0.2.9：缺帳號則 fail（避免 fallback 到錯帳號）
      if (platforms.includes('youtube') && !targetYouTube) {
        errors.push('YouTube 未選擇帳號');
      }
      if (platforms.includes('facebook') && !targetFacebook) {
        errors.push('Facebook 未選擇帳號');
      }
      if (platforms.includes('instagram') && !targetInstagram) {
        errors.push('Instagram 未選擇帳號');
      }
      return {
        rowIndex: idx + 1,
        videoPath: file.path,
        coverPath: useCovers && platforms.includes('youtube') ? file.coverPath : undefined,
        caption,
        title,
        description,
        hashtags,
        scheduledAt,
        platforms,
        privacy,
        targetAccounts: {
          ...(targetYouTube ? { youtube: parseInt(targetYouTube, 10) } : {}),
          ...(targetFacebook ? { facebook: parseInt(targetFacebook, 10) } : {}),
          ...(targetInstagram ? { instagram: parseInt(targetInstagram, 10) } : {})
        },
        errors,
        warnings
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    files,
    titleOverrides,
    scheduleMode,
    startAt,
    intervalMs,
    dailyStartDate,
    dailyTimes,
    postsPerDay,
    daysGap,
    skipWeekends,
    platforms,
    useCovers,
    useCaptions,
    captionOverrides,
    privacy,
    description,
    hashtags,
    titleTemplate,
    targetYouTube,
    targetFacebook,
    targetInstagram
  ]);

  const validCount = computedRows.filter((r) => r.errors.length === 0).length;
  const errorCount = computedRows.length - validCount;

  const resetState = () => {
    setFiles([]);
    setFolderPath('');
    setTitleOverrides({});
  };

  const handleFolderPicked = async (path: string) => {
    setScanning(true);
    try {
      const result = await window.puffin.schedule.scanFolder(path);
      setFolderPath(result.folderPath);
      setFiles(result.files);
      setTitleOverrides({});
      if (result.files.length === 0) {
        notifications.show({
          title: '沒找到影片檔',
          message: `「${result.folderPath}」內沒有 MP4 / MOV / WebM / MKV 等影片`,
          color: 'mango',
          icon: <IconAlertTriangle size={18} />
        });
      }
    } catch (e) {
      notifications.show({
        title: '掃描資料夾失敗',
        message: (e as Error).message,
        color: 'red',
        icon: <IconAlertTriangle size={18} />
      });
    } finally {
      setScanning(false);
    }
  };

  const handlePickFolder = async () => {
    const path = await window.puffin.schedule.openFolderDialog();
    if (path) await handleFolderPicked(path);
  };

  const handleFolderDrop = async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const items = Array.from(e.dataTransfer.files);
    if (items.length === 0) return;
    const dropped = items[0];
    const path = window.puffin.media.getPathForFile(dropped);
    if (!path) {
      notifications.show({
        title: '無法取得資料夾路徑',
        message: '請改用下方「選擇資料夾」按鈕',
        color: 'mango'
      });
      return;
    }
    await handleFolderPicked(path);
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      const validRows = computedRows.filter((r) => r.errors.length === 0);
      const ids = await window.puffin.schedule.bulkCreate(validRows);
      notifications.show({
        title: '批量匯入完成',
        message: `成功建立 ${ids.length} 筆排程${errorCount > 0 ? `（略過 ${errorCount} 筆錯誤）` : ''}`,
        color: 'mint',
        icon: <IconCheck size={18} />
      });
      resetState();
      onImported();
      onClose();
    } catch (e) {
      notifications.show({
        title: '匯入失敗',
        message: (e as Error).message,
        color: 'red'
      });
    } finally {
      setImporting(false);
    }
  };

  const togglePlatform = (p: 'youtube' | 'facebook' | 'instagram') => {
    setPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        resetState();
        onClose();
      }}
      title="批量匯入排程（資料夾模式）"
      size="92%"
      radius="xl"
    >
      <Stack gap="md">
        {/* Step 1：選/拖資料夾 */}
        {files.length === 0 && (
          <Box
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleFolderDrop}
            style={{
              backgroundColor: isDragOver ? '#E2F5EC' : '#FFFFFF',
              borderColor: isDragOver ? '#6FBF9D' : '#B8E0D2',
              borderWidth: 2,
              borderStyle: 'dashed',
              borderRadius: 18,
              padding: 40,
              textAlign: 'center'
            }}
          >
            <Stack align="center" gap="md">
              <IconFolder size={64} color={isDragOver ? '#6FBF9D' : '#B8E0D2'} stroke={1.5} />
              <div>
                <Text size="lg" fw={700}>
                  {isDragOver ? '放手吧 🐧' : '拖一整個資料夾到這裡'}
                </Text>
                <Text size="sm" c="dimmed" mt={4}>
                  自動抓 .mp4 / .mov / .webm / .mkv / .m4v / .avi
                </Text>
              </div>
              <Button
                color="mint"
                onClick={handlePickFolder}
                loading={scanning}
                leftSection={<IconFolder size={18} />}
              >
                選擇資料夾
              </Button>
            </Stack>
          </Box>
        )}

        {/* Step 2+3：全域預設 + 預覽 */}
        {files.length > 0 && (
          <>
            <Card padding="md">
              <Group justify="space-between" mb="sm">
                <Group gap="sm">
                  <IconFolder size={20} color="#B8E0D2" />
                  <div>
                    <Text fw={600} size="sm">{folderPath}</Text>
                    <Text size="xs" c="dimmed">{files.length} 個影片檔</Text>
                  </div>
                </Group>
                <Button variant="subtle" color="walnut" size="xs" onClick={resetState}>
                  換另一個資料夾
                </Button>
              </Group>
            </Card>

            {/* v0.6.7：套用範本 */}
            <Card padding="sm" withBorder>
              <TemplateApplyBar
                mode="video-reels"
                onApply={(t) => {
                  if (t.titleTemplate) setTitleTemplate(t.titleTemplate);
                  if (t.description !== null && t.description !== undefined) setDescription(t.description);
                  if (t.hashtags !== null && t.hashtags !== undefined) setHashtags(t.hashtags);
                  if (t.privacy === 'public' || t.privacy === 'private') setPrivacy(t.privacy);
                }}
                getCurrentSnapshot={() => ({
                  titleTemplate: titleTemplate || null,
                  description: description || null,
                  hashtags: hashtags || null,
                  privacy: privacy || null
                })}
              />
            </Card>

            <Card padding="md">
              <Stack gap="md">
                <Text fw={600} c="walnut.8">全域預設</Text>

                <Radio.Group
                  label="排程模式"
                  value={scheduleMode}
                  onChange={(v) => setScheduleMode(v as 'interval' | 'daily')}
                >
                  <Group mt={4}>
                    <Radio value="daily" label="每日定時（每天固定時間發一支）" color="lavender" />
                    <Radio value="interval" label="間隔模式（第一支起算每 X 小時）" color="mint" />
                  </Group>
                </Radio.Group>

                {scheduleMode === 'interval' ? (
                  <Group grow>
                    <DateTimePicker
                      label="第一支發送時間"
                      value={startAt}
                      onChange={(v) => v && setStartAt(new Date(v as unknown as string | Date))}
                      minDate={new Date()}
                      radius="md"
                      leftSection={<IconCalendarTime size={16} />}
                    />
                    <Group grow>
                      <NumberInput
                        label="間隔（小時）"
                        value={intervalHours}
                        onChange={(v) => setIntervalHours(typeof v === 'number' ? v : 0)}
                        min={0}
                        max={720}
                        radius="md"
                      />
                      <NumberInput
                        label="間隔（分鐘）"
                        value={intervalMinutes}
                        onChange={(v) => setIntervalMinutes(typeof v === 'number' ? v : 0)}
                        min={0}
                        max={59}
                        radius="md"
                      />
                    </Group>
                  </Group>
                ) : (
                  <Stack gap="sm">
                    <Group grow>
                      <DatePickerInput
                        label="起始日期"
                        value={dailyStartDate}
                        onChange={(v) => v && setDailyStartDate(new Date(v as unknown as string | Date))}
                        minDate={new Date()}
                        radius="md"
                        valueFormat="YYYY/MM/DD"
                        leftSection={<IconCalendarTime size={16} />}
                      />
                      <NumberInput
                        label="每 N 天一組"
                        description="例：1 = 每天、3 = 每三天、7 = 每週同一天"
                        value={daysGap}
                        onChange={(v) => setDaysGap(typeof v === 'number' && v > 0 ? v : 1)}
                        min={1}
                        max={30}
                        radius="md"
                      />
                    </Group>

                    <div>
                      <Text size="sm" mb={6}>每天發幾支（1–3）</Text>
                      <SegmentedControl
                        value={String(postsPerDay)}
                        onChange={(v) => setPostsPerDay(parseInt(v, 10))}
                        color="lavender"
                        radius="lg"
                        data={[
                          { value: '1', label: '1 支 / 天' },
                          { value: '2', label: '2 支 / 天' },
                          { value: '3', label: '3 支 / 天' }
                        ]}
                      />
                    </div>

                    <Group grow>
                      {Array.from({ length: postsPerDay }).map((_, slotIdx) => (
                        <TimeInput
                          key={slotIdx}
                          label={`第 ${slotIdx + 1} 個時段`}
                          value={dailyTimes[slotIdx] ?? '20:00'}
                          onChange={(e) => updateDailyTime(slotIdx, e.currentTarget.value)}
                          radius="md"
                          leftSection={<IconClock size={16} />}
                        />
                      ))}
                    </Group>

                    <Checkbox
                      label="跳過週六日（同一組的所有時段也會一起跳）"
                      checked={skipWeekends}
                      onChange={(e) => setSkipWeekends(e.currentTarget.checked)}
                      color="mint"
                    />

                    <Text size="xs" c="dimmed">
                      共 {files.length} 支影片，依排程會分到 {Math.ceil(files.length / postsPerDay)} 個發布日。
                      第 1 支發於 {dailyTimes[0]}、第 2 支發於 {dailyTimes[1] ?? '—'}、第 3 支發於 {dailyTimes[2] ?? '—'}（同一天內依序）。
                    </Text>
                  </Stack>
                )}

                <Select
                  label="帳號組合"
                  placeholder={presets.length ? '自訂（已手動調整）' : '尚未建立'}
                  description={
                    !presets.length
                      ? '到「帳號」頁建立組合，就不用每個平台手選帳號'
                      : currentPreset && resolvePreset(currentPreset, accounts).tiktok !== undefined
                        ? '批量匯入目前不發 TikTok，組合裡的 TikTok 帳號這次不會用到'
                        : '選一組，下面的平台與帳號自動帶入'
                  }
                  data={presets.map((p) => ({ value: p.id, label: p.name }))}
                  value={currentPreset?.id ?? null}
                  disabled={presets.length === 0}
                  allowDeselect={false}
                  onChange={applyPresetById}
                  radius="md"
                />

                <div>
                  <Text size="sm" mb={6}>發布平台</Text>
                  <Group gap="sm">
                    {BULK_PLATFORMS.map((p) => {
                      const meta = PLATFORM_ICON[p];
                      const Icon = meta.icon;
                      const enabled = platforms.includes(p);
                      return (
                        <Checkbox
                          key={p}
                          checked={enabled}
                          onChange={() => togglePlatform(p)}
                          color="mint"
                          label={
                            <Group gap={4} wrap="nowrap">
                              <Icon size={16} color={meta.color} />
                              <Text size="sm">{meta.name}</Text>
                            </Group>
                          }
                        />
                      );
                    })}
                  </Group>
                </div>

                {/* v0.2.9：每平台選目標帳號（整批用同一帳號）*/}
                <div>
                  <Text size="sm" mb={6} fw={600} c="walnut.7">
                    目標帳號（整批 {files.length} 支影片發到下列帳號）
                  </Text>
                  <Stack gap="xs">
                    {platforms.includes('youtube') && (
                      <Select
                        label={
                          <Group gap={4}>
                            <IconBrandYoutube size={14} color="#FF0000" />
                            <Text size="xs">YouTube 頻道</Text>
                          </Group>
                        }
                        placeholder={ytAccounts.length === 0 ? '請先到「帳號」頁連結 YouTube' : '選擇頻道'}
                        value={targetYouTube}
                        onChange={setTargetYouTube}
                        data={ytAccounts.map((a) => ({
                          value: String(a.id),
                          label: accountLabel(a)
                        }))}
                        disabled={ytAccounts.length === 0}
                        radius="md"
                        size="xs"
                      />
                    )}
                    {platforms.includes('facebook') && (
                      <Select
                        label={
                          <Group gap={4}>
                            <IconBrandFacebook size={14} color="#1877F2" />
                            <Text size="xs">Facebook 粉專</Text>
                          </Group>
                        }
                        placeholder={fbAccounts.length === 0 ? '請先到「帳號」頁連結 Facebook' : '選擇粉專'}
                        value={targetFacebook}
                        onChange={setTargetFacebook}
                        data={fbAccounts.map((a) => ({
                          value: String(a.id),
                          label: accountLabel(a)
                        }))}
                        disabled={fbAccounts.length === 0}
                        radius="md"
                        size="xs"
                      />
                    )}
                    {platforms.includes('instagram') && (
                      <Select
                        label={
                          <Group gap={4}>
                            <IconBrandInstagram size={14} color="#E4405F" />
                            <Text size="xs">Instagram 帳號</Text>
                          </Group>
                        }
                        placeholder={igAccounts.length === 0 ? '請先到「帳號」頁連結 Instagram' : '選擇 IG 帳號'}
                        value={targetInstagram}
                        onChange={setTargetInstagram}
                        data={igAccounts.map((a) => ({
                          value: String(a.id),
                          label: accountLabel(a)
                        }))}
                        disabled={igAccounts.length === 0}
                        radius="md"
                        size="xs"
                      />
                    )}
                  </Stack>
                  <Text size="xs" c="dimmed" mt={6}>
                    💡 想為同一支影片分散到多個客戶帳號？v0.3.0 的圖文模式 CSV 可逐篇指定。
                  </Text>
                </div>

                <Radio.Group
                  value={privacy}
                  onChange={(v) => setPrivacy(v as 'public' | 'private')}
                  label="預設隱私（僅 YouTube 套用）"
                >
                  <Group mt={4}>
                    <Radio value="public" label="公開" color="mint" />
                    <Radio value="private" label="不公開" color="mint" />
                  </Group>
                </Radio.Group>

                {platforms.includes('youtube') && (
                  <Checkbox
                    label="用同檔名的圖片當 YouTube 封面"
                    description={
                      coverCount > 0
                        ? `${files.length} 支影片中有 ${coverCount} 支找到封面，其餘由 YouTube 自動挑`
                        : '沒找到同檔名的圖片。例：0105.mp4 旁邊放 0105.jpg'
                    }
                    checked={useCovers && coverCount > 0}
                    disabled={coverCount === 0}
                    onChange={(e) => setUseCovers(e.currentTarget.checked)}
                    color="mint"
                  />
                )}

                <Checkbox
                  label="用同檔名的貼文檔（.txt／.md）當每支影片的貼文"
                  description={
                    captionCount > 0
                      ? `${files.length} 支影片中有 ${captionCount} 支找到貼文檔，那幾支用檔案裡的標題與內文，其餘用下面的共用文案`
                      : '沒找到同檔名的貼文檔。例：0105.mp4 旁邊放 0105.txt，第一行標題、後面內文，可用 [YouTube]、[TikTok] 分平台寫'
                  }
                  checked={useCaptions && captionCount > 0}
                  disabled={captionCount === 0}
                  onChange={(e) => setUseCaptions(e.currentTarget.checked)}
                  color="mint"
                />

                <AiBatchCaptionButton
                  files={files.filter((f) => !f.caption && !captionOverrides[f.path])}
                  styleReference={description}
                  onWritten={(path, c) => setCaptionOverrides((m) => ({ ...m, [path]: c }))}
                />

                <TextInput
                  label="標題模板"
                  description="用 {檔名} 表示要插入影片檔名（自動去副檔名）。預設套用品牌模板"
                  value={titleTemplate}
                  onChange={(e) => setTitleTemplate(e.currentTarget.value)}
                />

                <Textarea
                  label="共通描述"
                  placeholder="所有影片共用的描述..."
                  value={description}
                  onChange={(e) => setDescription(e.currentTarget.value)}
                  autosize
                  minRows={2}
                  maxRows={4}
                />

                <TextInput
                  label="共通 Hashtag"
                  placeholder="#shorts #fyp"
                  value={hashtags}
                  onChange={(e) => setHashtags(e.currentTarget.value)}
                />
              </Stack>
            </Card>

            <Divider />

            <Group justify="space-between">
              <Text size="sm" fw={600}>
                預覽 {computedRows.length} 筆 ·{' '}
                <Text component="span" c="mint.7">{validCount} 有效</Text>
                {errorCount > 0 && (
                  <>
                    {' / '}
                    <Text component="span" c="red.7">{errorCount} 有錯誤（會略過）</Text>
                  </>
                )}
              </Text>
              <Button
                color="lavender"
                onClick={handleImport}
                loading={importing}
                disabled={validCount === 0}
                leftSection={<IconCalendarTime size={16} />}
              >
                建立 {validCount} 筆排程
              </Button>
            </Group>

            <ScrollArea h={400}>
              <Table verticalSpacing="xs" striped>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>#</Table.Th>
                    <Table.Th>狀態</Table.Th>
                    {showCovers && <Table.Th>封面</Table.Th>}
                    <Table.Th>檔案</Table.Th>
                    <Table.Th>標題（可改）</Table.Th>
                    <Table.Th>時間</Table.Th>
                    <Table.Th>問題</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {computedRows.map((row, idx) => {
                    const file = files[idx];
                    return (
                      <Table.Tr key={file.path}>
                        <Table.Td>{row.rowIndex}</Table.Td>
                        <Table.Td>
                          {row.errors.length > 0 ? (
                            <Badge color="red" variant="light" size="sm">
                              ✕ 錯誤
                            </Badge>
                          ) : row.warnings.length > 0 ? (
                            <Badge color="mango" variant="light" size="sm">
                              ⚠ 警告
                            </Badge>
                          ) : (
                            <Badge color="mint" variant="light" size="sm">
                              ✓ OK
                            </Badge>
                          )}
                        </Table.Td>
                        {showCovers && (
                          <Table.Td>
                            {row.coverPath ? (
                              <img
                                src={toMediaUrl(row.coverPath)}
                                alt={`${file.name} 的封面`}
                                loading="lazy"
                                style={{ height: 48, maxWidth: 86, borderRadius: 4, display: 'block' }}
                              />
                            ) : (
                              <Text size="xs" c="dimmed">自動</Text>
                            )}
                          </Table.Td>
                        )}
                        <Table.Td>
                          <Stack gap={0}>
                            <Text size="xs" lineClamp={1} style={{ maxWidth: 200 }}>
                              {file.name}
                            </Text>
                            <Text size="xs" c="dimmed">
                              {formatSize(file.sizeBytes)}
                            </Text>
                          </Stack>
                        </Table.Td>
                        <Table.Td>
                          <TextInput
                            value={row.title}
                            onChange={(e) =>
                              setTitleOverrides((prev) => ({
                                ...prev,
                                [file.path]: e.currentTarget.value
                              }))
                            }
                            size="xs"
                            radius="sm"
                            style={{ minWidth: 240 }}
                          />
                        </Table.Td>
                        <Table.Td>
                          <Text size="xs">{formatDateTime(row.scheduledAt)}</Text>
                          <Text size="xs" c="dimmed">
                            {timeUntil(row.scheduledAt)}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          {row.errors.length > 0 && (
                            <Text size="xs" c="red.7">{row.errors.join('；')}</Text>
                          )}
                          {row.warnings.length > 0 && (
                            <Text size="xs" c="mango.7">{row.warnings.join('；')}</Text>
                          )}
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </>
        )}
      </Stack>
    </Modal>
  );
}

function getPlatformAccountId(post: PostRecord, p: string): number | undefined {
  try {
    return JSON.parse(post.contentJson ?? '{}').perPlatform?.[p]?.accountId;
  } catch {
    return undefined;
  }
}

interface EventDetailModalProps {
  post: PostRecord | null;
  onClose: () => void;
  onCancel: (id: number) => void;
  onChanged: (id: number) => Promise<void>;
}

function EventDetailModal({ post, onClose, onCancel, onChanged }: EventDetailModalProps) {
  const [previewOpened, setPreviewOpened] = useState(false);
  const [accounts, setAccounts] = useState<AccountPublic[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newTime, setNewTime] = useState<Date | null>(null);
  useEffect(() => {
    if (post) window.puffin.accounts.list().then(setAccounts).catch(() => {});
    setConfirming(null);
    setNewTime(post?.scheduledAt ? new Date(post.scheduledAt) : null);
  }, [post?.id, post?.scheduledAt]);
  if (!post) return null;
  const platforms = getEnabledPlatforms(post);
  const retime = async () => {
    if (!post || !newTime) return;
    setBusy(true);
    try {
      await window.puffin.schedule.retime(post.id, newTime.getTime());
      notifications.show({ title: '已改發布時間', message: formatDateTime(newTime.getTime()), color: 'mint' });
      await onChanged(post.id);
    } catch (e) {
      notifications.show({ title: '改時間失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };
  const duplicate = async () => {
    if (!post || !newTime) return;
    setBusy(true);
    try {
      await window.puffin.schedule.duplicate(post.id, newTime.getTime());
      notifications.show({ title: '已複製一筆排程', message: `新排程：${formatDateTime(newTime.getTime())}`, color: 'mint' });
      setNewTime(post.scheduledAt ? new Date(post.scheduledAt) : null);
      await onChanged(post.id);
    } catch (e) {
      notifications.show({ title: '複製失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };
  const changeAccount = async (p: string, name: string, accountId: number) => {
    try {
      await window.puffin.schedule.setPlatformAccount(post.id, p, accountId);
      notifications.show({ title: `已更換 ${name} 帳號`, message: '', color: 'mint' });
      await onChanged(post.id);
    } catch (e) {
      notifications.show({ title: '更換失敗', message: (e as Error).message, color: 'red' });
    }
  };
  const cancelOne = async (p: string, name: string) => {
    setBusy(true);
    try {
      const all = await window.puffin.schedule.cancelPlatform(post.id, p);
      notifications.show({
        title: all ? '已取消整筆排程' : `已撤銷 ${name}`,
        message: all ? '所有平台都撤銷了' : '其他平台照原時間發布',
        color: 'mint'
      });
      setConfirming(null);
      if (all) onClose();
      await onChanged(post.id);
    } catch (e) {
      notifications.show({ title: '撤銷失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title="排程細節" radius="xl" size="md">
      <Stack gap="md">
        <Group gap="md" wrap="nowrap" align="flex-start">
          <Avatar
            src={toMediaUrl(post.thumbnailPath)}
            radius="md"
            size={64}
            style={{ cursor: post.filePath ? 'pointer' : 'default' }}
            onClick={() => {
              if (post.filePath) setPreviewOpened(true);
            }}
          >
            {post.title[0] ?? '?'}
          </Avatar>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Text fw={700}>{post.title}</Text>
            <Text size="xs" c="dimmed" mt={2}>
              {post.fileName}
            </Text>
            <Group gap={6} mt={6}>
              <Badge color="lavender" variant="light" leftSection={<IconCalendarTime size={12} />}>
                {post.scheduledAt ? formatDateTime(post.scheduledAt) : '—'}
              </Badge>
              <Badge color="walnut" variant="light">
                {post.scheduledAt ? timeUntil(post.scheduledAt) : '—'}
              </Badge>
            </Group>
          </div>
        </Group>

        <div>
          <Text size="xs" c="dimmed" mb={4}>發布時間</Text>
          <Group gap="xs" wrap="nowrap" mb="sm">
            <DateTimePicker
              size="xs"
              style={{ flex: 1 }}
              value={newTime}
              onChange={(v) => setNewTime(v ? new Date(v as unknown as string | Date) : null)}
              minDate={new Date()}
              valueFormat="YYYY/MM/DD HH:mm"
            />
            <Button
              size="xs"
              color="mint"
              loading={busy}
              disabled={!newTime || newTime.getTime() === post.scheduledAt}
              onClick={retime}
            >
              改時間
            </Button>
            <Button
              size="xs"
              variant="light"
              color="mint"
              loading={busy}
              disabled={!newTime || newTime.getTime() === post.scheduledAt}
              onClick={duplicate}
            >
              複製到這個時間
            </Button>
          </Group>
          <Text size="xs" c="dimmed" mb="sm">選好時間後：「改時間」是搬過去，「複製到這個時間」是原本的留著、再多排一筆一模一樣的。</Text>
          <Text size="xs" c="dimmed" mb={4}>發布到（可個別換帳號或撤銷）</Text>
          <Stack gap={4}>
            {platforms.map((p) => {
              const meta = PLATFORM_ICON[p];
              const Icon = meta.icon;
              const curId = getPlatformAccountId(post, p);
              const options = accounts.filter((a) => a.platform === p);
              const missing = curId !== undefined && !options.some((a) => a.id === curId);
              return (
                <Group key={p} justify="space-between" wrap="nowrap" gap="xs">
                  <Group gap={6} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                    <Icon size={16} color={meta.color} />
                    <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{meta.name}</Text>
                    <Select
                      size="xs"
                      style={{ flex: 1, minWidth: 0 }}
                      data={options.map((a) => ({ value: String(a.id), label: accountLabel(a) }))}
                      value={curId !== undefined && !missing ? String(curId) : null}
                      placeholder={missing ? '帳號已移除，請重選' : '選擇帳號'}
                      error={missing || undefined}
                      allowDeselect={false}
                      disabled={busy}
                      onChange={(v) => v && Number(v) !== curId && changeAccount(p, meta.name, Number(v))}
                    />
                  </Group>
                  {confirming === p ? (
                    <Group gap={4} wrap="nowrap">
                      <Button size="compact-xs" variant="subtle" color="walnut" onClick={() => setConfirming(null)} disabled={busy}>
                        不要
                      </Button>
                      <Button size="compact-xs" color="red" loading={busy} onClick={() => cancelOne(p, meta.name)}>
                        {platforms.length === 1 ? '確定（整筆取消）' : '確定撤銷'}
                      </Button>
                    </Group>
                  ) : (
                    <Button size="compact-xs" variant="light" color="red" onClick={() => setConfirming(p)}>
                      撤銷
                    </Button>
                  )}
                </Group>
              );
            })}
          </Stack>
        </div>

        {post.description && (
          <div>
            <Text size="xs" c="dimmed" mb={2}>描述</Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{post.description}</Text>
          </div>
        )}

        {post.hashtags && (
          <div>
            <Text size="xs" c="dimmed" mb={2}>Hashtag</Text>
            <Text size="sm" c="sky.7">{post.hashtags}</Text>
          </div>
        )}

        <Divider />

        <Group justify="flex-end">
          <Button variant="subtle" color="walnut" onClick={onClose}>
            關閉
          </Button>
          <Button
            color="red"
            variant="light"
            leftSection={<IconTrash size={16} />}
            onClick={() => {
              onCancel(post.id);
              onClose();
            }}
          >
            取消此排程
          </Button>
        </Group>
      </Stack>

      <VideoPreviewModal
        opened={previewOpened}
        onClose={() => setPreviewOpened(false)}
        filePath={post.filePath}
        fileName={post.fileName}
        thumbnailPath={post.thumbnailPath}
      />
    </Modal>
  );
}

function RespaceModal({ opened, posts, onClose, onDone }: {
  opened: boolean;
  posts: PostRecord[];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const upcoming = useMemo(
    () => posts.filter((p) => p.status === 'scheduled' && p.scheduledAt).sort((a, b) => a.scheduledAt! - b.scheduledAt!),
    [posts]
  );
  const [selected, setSelected] = useState<number[]>([]);
  const [startAt, setStartAt] = useState<Date | null>(null);
  const [interval, setIntervalH] = useState<number>(24);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'move' | 'copy'>('move');
  const isCopy = mode === 'copy';
  useEffect(() => {
    if (!opened) return;
    setMode('move');
    setSelected(upcoming.map((p) => p.id));
    setStartAt(upcoming[0] ? new Date(upcoming[0].scheduledAt!) : null);
  }, [opened]);
  const order = upcoming.filter((p) => selected.includes(p.id));
  const newAt = (id: number) => {
    const i = order.findIndex((p) => p.id === id);
    return i < 0 || !startAt ? null : startAt.getTime() + i * interval * 3600_000;
  };
  const apply = async () => {
    if (!startAt) return;
    setBusy(true);
    try {
      if (isCopy) {
        const ids = await window.puffin.schedule.duplicateMany(order.map((p) => p.id), startAt.getTime(), interval);
        notifications.show({ title: `已複製 ${ids.length} 筆`, message: `原本的排程不動，新的每 ${interval} 小時 1 篇`, color: 'mint' });
      } else {
        const n = await window.puffin.schedule.respace(order.map((p) => p.id), startAt.getTime(), interval);
        notifications.show({ title: `已重排 ${n} 筆`, message: `每 ${interval} 小時 1 篇`, color: 'mint' });
      }
      await onDone();
      onClose();
    } catch (e) {
      notifications.show({ title: isCopy ? '複製失敗' : '重排失敗', message: (e as Error).message, color: 'red' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="調整發布時間與頻率" radius="xl" size="lg">
      <Stack gap="md">
        <SegmentedControl
          value={mode}
          onChange={(v) => {
            const m = v as 'move' | 'copy';
            setMode(m);
            // 複製預設接在最後一筆之後，避免複本和原排程撞在同一時間；搬移回到第一筆的時間
            const ref = m === 'copy' ? (order.length ? order : upcoming).at(-1) : upcoming[0];
            if (ref?.scheduledAt) setStartAt(new Date(ref.scheduledAt + (m === 'copy' ? interval * 3600_000 : 0)));
          }}
          data={[
            { value: 'move', label: '搬移（改原本的時間）' },
            { value: 'copy', label: '複製（原本的留著，另外多排一份）' }
          ]}
        />
        <Text size="sm" c="dimmed">
          {isCopy
            ? '勾選的排程會照原本的先後順序各複製一份，從第一篇的時間開始，每隔固定小時 1 篇；原本的排程不動。'
            : '勾選的排程會照原本的先後順序，從第一篇的時間開始，每隔固定小時發 1 篇。'}
        </Text>
        <Group grow>
          <DateTimePicker label="第 1 篇時間" value={startAt} minDate={new Date()} valueFormat="YYYY/MM/DD HH:mm"
            onChange={(v) => setStartAt(v ? new Date(v as unknown as string | Date) : null)} />
          <NumberInput label="間隔（小時）" description="24＝每天 1 篇" value={interval} min={0.5} max={720} step={1}
            onChange={(v) => setIntervalH(typeof v === 'number' && v > 0 ? v : 24)} />
        </Group>
        <ScrollArea.Autosize mah={360}>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={36}>
                  <Checkbox
                    checked={upcoming.length > 0 && selected.length === upcoming.length}
                    indeterminate={selected.length > 0 && selected.length < upcoming.length}
                    onChange={(e) => setSelected(e.currentTarget.checked ? upcoming.map((p) => p.id) : [])}
                  />
                </Table.Th>
                <Table.Th>標題</Table.Th>
                <Table.Th>原時間</Table.Th>
                <Table.Th>{isCopy ? '複製到' : '新時間'}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {upcoming.map((p) => {
                const n = newAt(p.id);
                return (
                  <Table.Tr key={p.id}>
                    <Table.Td>
                      <Checkbox checked={selected.includes(p.id)}
                        onChange={(e) => setSelected(e.currentTarget.checked ? [...selected, p.id] : selected.filter((x) => x !== p.id))} />
                    </Table.Td>
                    <Table.Td><Text size="xs" lineClamp={1}>{p.title}</Text></Table.Td>
                    <Table.Td><Text size="xs" c="dimmed">{formatDateTime(p.scheduledAt!)}</Text></Table.Td>
                    <Table.Td><Text size="xs" c={n ? 'mint.8' : 'dimmed'}>{n ? formatDateTime(n) : isCopy ? '不複製' : '不變'}</Text></Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </ScrollArea.Autosize>
        <Group justify="flex-end">
          <Button variant="subtle" color="walnut" onClick={onClose}>取消</Button>
          <Button color="mint" loading={busy} disabled={!startAt || order.length === 0} onClick={apply}>
            {isCopy ? '複製' : '重排'} {order.length} 筆
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function SchedulePage() {
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [importModalOpened, setImportModalOpened] = useState(false);
  const [imageImportModalOpened, setImageImportModalOpened] = useState(false);
  const [watchersModalOpened, setWatchersModalOpened] = useState(false);
  const [autoLaunch, setAutoLaunchState] = useState(false);
  const [view, setView] = useState<View>(Views.MONTH);
  // v0.9.6：天 / 週 都用 agenda 清單檢視，只差涵蓋天數（1 或 7）
  const [agendaSpan, setAgendaSpan] = useState<1 | 7>(1);
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [openedPost, setOpenedPost] = useState<PostRecord | null>(null);
  const [cancelAllConfirmOpened, setCancelAllConfirmOpened] = useState(false);
  const [cancelAllBusy, setCancelAllBusy] = useState(false);
  const [respaceOpened, setRespaceOpened] = useState(false);

  const calendarEvents = useMemo<CalendarEvent[]>(() => {
    return posts
      .filter((p) => p.scheduledAt)
      .map((post) => ({
        id: post.id,
        title: post.title,
        start: new Date(post.scheduledAt as number),
        end: new Date((post.scheduledAt as number) + 30 * 60 * 1000),
        resource: post
      }));
  }, [posts]);

  const refresh = useCallback(async () => {
    try {
      const list = await window.puffin.schedule.list();
      setPosts(list);
    } catch (e) {
      console.error('load scheduled posts failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  // 載入自動啟動狀態（用來顯示 Alert 顏色）
  useEffect(() => {
    window.puffin.system.getAutoLaunch().then(setAutoLaunchState).catch(() => {});
    const t = setInterval(() => {
      window.puffin.system.getAutoLaunch().then(setAutoLaunchState).catch(() => {});
    }, 10_000);
    return () => clearInterval(t);
  }, []);

  const handleCancel = async (id: number) => {
    try {
      await window.puffin.schedule.cancel(id);
      notifications.show({
        title: '已取消排程',
        message: '此排程已從佇列移除',
        color: 'mint'
      });
      await refresh();
    } catch (e) {
      notifications.show({
        title: '取消失敗',
        message: (e as Error).message,
        color: 'red'
      });
    }
  };

  const handleCancelAll = async () => {
    setCancelAllBusy(true);
    try {
      const count = await window.puffin.schedule.cancelAll();
      notifications.show({
        title: '已取消全部排程',
        message: `共取消 ${count} 筆排程`,
        color: 'mint',
        icon: <IconCheck size={18} />
      });
      await refresh();
    } catch (e) {
      notifications.show({
        title: '取消全部失敗',
        message: (e as Error).message,
        color: 'red'
      });
    } finally {
      setCancelAllBusy(false);
      setCancelAllConfirmOpened(false);
    }
  };

  return (
    <Stack gap="lg" py="md">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2} c="walnut.8">排程</Title>
          <Text c="dimmed" size="sm" mt={4}>
            指定時間自動發送，海鸚替你飛。
          </Text>
        </div>
        <Group>
          {loading && <Loader size="sm" color="mint" />}
          <Button
            color="lavender"
            leftSection={<IconFolder size={16} />}
            onClick={() => setImportModalOpened(true)}
          >
            批量影片
          </Button>
          {IMAGE_POSTS_ENABLED && (
            <Button
              color="sakura"
              leftSection={<IconFolder size={16} />}
              onClick={() => setImageImportModalOpened(true)}
            >
              批量圖文
            </Button>
          )}
          <Button
            color="sky"
            variant="light"
            leftSection={<IconFolder size={16} />}
            onClick={() => setWatchersModalOpened(true)}
          >
            📂 監聽資料夾
          </Button>
          <Button
            color="mint"
            variant="light"
            leftSection={<IconCalendarTime size={16} />}
            onClick={() => setRespaceOpened(true)}
            disabled={posts.length === 0}
          >
            調整時間與頻率
          </Button>
          <Button
            color="red"
            variant="light"
            leftSection={<IconTrash size={16} />}
            onClick={() => setCancelAllConfirmOpened(true)}
            disabled={posts.length === 0}
          >
            取消全部排程
          </Button>
        </Group>
      </Group>

      <Alert
        color={autoLaunch ? 'mint' : 'mango'}
        variant="light"
        radius="lg"
        icon={<IconShieldCheck size={20} />}
        title={autoLaunch ? '排程容錯保護已啟用' : '排程容錯保護未啟用'}
      >
        <Stack gap="xs">
          <Text size="sm">
            ✓ 所有排程都立即落盤到 SQLite，不怕意外關機<br />
            ✓ App 重啟時會自動恢復被中斷的紀錄、補發錯過的排程<br />
            {autoLaunch ? (
              <>✓ 電腦開機時 PuffinPuff 自動啟動，24/7 排程不錯過</>
            ) : (
              <>⚠ 「電腦開機自動啟動」目前未啟用 — 至「設定」→「排程容錯」打開以避免錯過排程</>
            )}
          </Text>
        </Stack>
      </Alert>

      <Card padding={0} style={{ overflow: 'hidden' }}>
        {/* v0.9.3：高度改隨視窗自適應（原寫死 720px 導致日/週檢視晚間排程被切掉看不到）*/}
        <div style={{ height: 'calc(100vh - 230px)', minHeight: 640 }}>
          <Calendar
            localizer={localizer}
            events={calendarEvents}
            messages={CALENDAR_MESSAGES}
            culture="zh-tw"
            // v0.9.6：「天」與「週」都改用 AGENDA 清單檢視 — 只顯示有排程的時間點，
            //         差別只在涵蓋天數（agendaSpan = 1 或 7）。
            //         24 小時時間格線（DAY / WEEK grid）已完全移除，
            //         其絕對定位在自訂主題下反覆出問題（v0.9.3 / v0.9.4 兩修無效）。
            views={[Views.AGENDA, Views.MONTH]}
            length={agendaSpan}
            view={view}
            onView={(v) => setView(v)}
            date={calendarDate}
            onNavigate={(d) => setCalendarDate(d)}
            defaultView={Views.MONTH}
            popup
            components={{
              // v0.9.6：自訂工具列 — 天 / 週 / 月 三顆按鈕（天、週共用 agenda，只換 span）
              toolbar: (tp: ToolbarProps<CalendarEvent, object>) => {
                const activeKey =
                  tp.view === Views.MONTH ? 'month' : agendaSpan === 7 ? 'week' : 'day';
                return (
                  <Group justify="space-between" align="center" mb="md" wrap="wrap">
                    <Group gap={6}>
                      <Button variant="light" color="walnut" size="xs" onClick={() => tp.onNavigate('TODAY')}>
                        今天
                      </Button>
                      <Button variant="light" color="walnut" size="xs" onClick={() => tp.onNavigate('PREV')}>
                        ◀
                      </Button>
                      <Button variant="light" color="walnut" size="xs" onClick={() => tp.onNavigate('NEXT')}>
                        ▶
                      </Button>
                    </Group>
                    <Text fw={700} size="md" c="walnut.8">{tp.label}</Text>
                    <Group gap={6}>
                      <Button
                        variant={activeKey === 'day' ? 'filled' : 'light'}
                        color="mint"
                        size="xs"
                        onClick={() => {
                          setAgendaSpan(1);
                          tp.onView(Views.AGENDA);
                        }}
                      >
                        天
                      </Button>
                      <Button
                        variant={activeKey === 'week' ? 'filled' : 'light'}
                        color="mint"
                        size="xs"
                        onClick={() => {
                          setAgendaSpan(7);
                          tp.onView(Views.AGENDA);
                        }}
                      >
                        週
                      </Button>
                      <Button
                        variant={activeKey === 'month' ? 'filled' : 'light'}
                        color="mint"
                        size="xs"
                        onClick={() => tp.onView(Views.MONTH)}
                      >
                        月
                      </Button>
                    </Group>
                  </Group>
                );
              }
            }}
            formats={{
              monthHeaderFormat: 'YYYY 年 M 月',
              agendaTimeFormat: 'HH:mm',
              // v0.9.5：清單只顯示「起始時間點」（不顯示範圍）
              agendaTimeRangeFormat: ({ start }) => dayjs(start).format('HH:mm'),
              agendaDateFormat: 'M/D（ddd）',
              // 天 = 單日標題；週 = 起訖範圍
              agendaHeaderFormat: ({ start, end }) =>
                dayjs(start).isSame(dayjs(end), 'day')
                  ? dayjs(start).format('M 月 D 日（dddd）')
                  : `${dayjs(start).format('M/D')} – ${dayjs(end).format('M/D')}`
            }}
            onSelectEvent={(e) => setOpenedPost(e.resource)}
            eventPropGetter={(event) => {
              const platforms = getEnabledPlatforms(event.resource);
              // 三個平台一起發 → 紫；少於 3 個 → 淡紫；只有 1 個 → 灰紫
              const intensity = platforms.length;
              return {
                style: {
                  backgroundColor:
                    intensity === 3 ? '#D8C6E8' : intensity === 2 ? '#E6DAEE' : '#F0E8F5'
                }
              };
            }}
          />
        </div>
      </Card>

      {posts.length === 0 && !loading && (
        <Card>
          <Center py="lg">
            <Stack align="center" gap="md">
              <IconCalendarEvent size={48} color="#D8C6E8" stroke={1.5} />
              <Text c="dimmed" ta="center" maw={420} size="sm">
                還沒有排程。到「發布」頁選「排程於特定時間」加入，或上方「批量匯入資料夾」。
              </Text>
            </Stack>
          </Center>
        </Card>
      )}

      <RespaceModal opened={respaceOpened} posts={posts} onClose={() => setRespaceOpened(false)} onDone={refresh} />

      <EventDetailModal
        post={openedPost}
        onClose={() => setOpenedPost(null)}
        onCancel={handleCancel}
        onChanged={async (id) => {
          const list = await window.puffin.schedule.list();
          setPosts(list);
          setOpenedPost((cur) => (cur?.id === id ? list.find((x) => x.id === id) ?? null : cur));
        }}
      />

      <BulkImportModal
        opened={importModalOpened}
        onClose={() => setImportModalOpened(false)}
        onImported={refresh}
      />

      <ImagePostBulkModal
        opened={imageImportModalOpened}
        onClose={() => setImageImportModalOpened(false)}
        onImported={refresh}
      />

      <WatchersModal
        opened={watchersModalOpened}
        onClose={() => {
          setWatchersModalOpened(false);
          refresh();
        }}
      />

      <Modal
        opened={cancelAllConfirmOpened}
        onClose={() => !cancelAllBusy && setCancelAllConfirmOpened(false)}
        title="確認取消全部排程"
        radius="xl"
        size="sm"
        closeOnClickOutside={!cancelAllBusy}
        closeOnEscape={!cancelAllBusy}
      >
        <Stack gap="md">
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            {`將取消目前所有 ${posts.length} 筆排程（從 scheduler 移除 + 從資料庫刪除）。\n\n已發布過的歷史紀錄、影片原檔、帳號授權都會保留。\n\n此動作無法復原。`}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="subtle"
              color="walnut"
              onClick={() => setCancelAllConfirmOpened(false)}
              disabled={cancelAllBusy}
            >
              不要
            </Button>
            <Button color="red" onClick={handleCancelAll} loading={cancelAllBusy}>
              全部取消
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
