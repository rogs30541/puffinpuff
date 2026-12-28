/**
 * v0.17.0：App 內的 AI 寫貼文（使用者自己的 Claude 或 OpenAI 金鑰）
 *
 * 給 AI 的材料只有：檔名、使用者的提示、品牌共用文案（當語氣參考）、影片 3 張截圖。
 * 明確要求不准自己補事實（數字、法條、案例），只能用上面這些。
 */
import Anthropic from '@anthropic-ai/sdk';
import { app } from 'electron';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { getSetting, setSetting, deleteSetting } from './settingsRepo';
import { decryptString, encryptString } from './safeStorage';
import { probeMedia } from './mediaProbe';
import { runFfmpeg } from './thumbnailer';
import type { CaptionFile } from '../../shared/captionFile';
import type { AiProvider, AiConfigPublic, WriteCaptionArgs } from '../../shared/types';

export type { AiProvider, AiConfigPublic, WriteCaptionArgs };

/** Claude 預設用最新的 Opus；設定頁可以改 */
export const DEFAULT_MODELS: Record<AiProvider, string> = {
  anthropic: 'claude-opus-5-6',
  openai: ''
};

const KEY_CONFIG = 'ai_config';
const KEY_SECRET = 'ai_api_key';

interface StoredConfig {
  provider: AiProvider;
  model: string;
}

function readConfig(): StoredConfig {
  try {
    const raw = getSetting(KEY_CONFIG);
    if (raw) {
      const c = JSON.parse(raw) as StoredConfig;
      if (c.provider === 'anthropic' || c.provider === 'openai') return c;
    }
  } catch {
    /* 壞掉就用預設 */
  }
  return { provider: 'anthropic', model: DEFAULT_MODELS.anthropic };
}

function readKey(): string | null {
  const enc = getSetting(KEY_SECRET);
  if (!enc) return null;
  try {
    return decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return null;
  }
}

export function getAiConfig(): AiConfigPublic {
  const c = readConfig();
  return { provider: c.provider, model: c.model, hasKey: !!readKey() };
}

export function setAiConfig(input: { provider: AiProvider; model: string; apiKey?: string }): AiConfigPublic {
  const prev = readConfig();
  const model = input.model.trim() || DEFAULT_MODELS[input.provider];
  if (!model) throw new Error('請填模型名稱');
  setSetting(KEY_CONFIG, JSON.stringify({ provider: input.provider, model }));
  // 換服務商時舊金鑰不能沿用
  if (prev.provider !== input.provider && !input.apiKey) deleteSetting(KEY_SECRET);
  if (input.apiKey?.trim()) {
    setSetting(KEY_SECRET, Buffer.from(encryptString(input.apiKey.trim())).toString('base64'));
  }
  return getAiConfig();
}

export function clearAiKey(): void {
  deleteSetting(KEY_SECRET);
}

/* ---------------- 素材：影片截圖 ---------------- */

async function grabFrames(videoPath: string): Promise<string[]> {
  const spec = await probeMedia(videoPath);
  const dur = Math.max(0.5, spec.type === 'video' ? spec.durationSec || 1 : 1);
  const dir = join(app.getPath('temp'), `puffin-ai-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const frames: string[] = [];
  try {
    for (const [i, r] of [0.15, 0.5, 0.85].entries()) {
      const out = join(dir, `f${i}.jpg`);
      const at = Math.min(dur * r, Math.max(0, dur - 0.1)).toFixed(2);
      try {
        // 縮到長邊 768，夠 AI 看懂畫面又省流量
        await runFfmpeg(['-ss', at, '-i', videoPath, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'", '-q:v', '4', '-y', out]);
        frames.push(readFileSync(out).toString('base64'));
      } catch {
        /* 某一格截不到就略過 */
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return frames;
}

/* ---------------- 提示詞 ---------------- */

const SYSTEM_PROMPT = `你是台灣的短影音小編，替影片寫上架用的標題、說明與 hashtag。
規則：
- 一律用台灣繁體中文、台灣慣用語。
- 只能根據使用者給的材料寫：影片檔名、使用者提示、品牌文案參考、影片截圖。
- 不准自己補任何材料裡沒有的事實：數字、金額、法條條號、合約條款、案例、人名、見證、日期都不能編。不確定就寫得概括一點。
- 品牌文案參考只用來抓語氣、固定的結尾或聯絡方式；裡面的固定段落可以照用。
- YouTube 標題 100 字以內，前 30 字要讓人想點；說明 2 到 5 段，第一段就講重點；hashtag 3 到 6 個，用空格分開，每個都以 # 開頭。`;

function buildUserText(args: WriteCaptionArgs, fileName: string, frameCount: number): string {
  const lines = [`影片檔名：${fileName}`];
  if (args.hint?.trim()) lines.push(`使用者提示：\n${args.hint.trim()}`);
  if (args.styleReference?.trim()) lines.push(`品牌文案參考：\n${args.styleReference.trim()}`);
  lines.push(frameCount ? `附上影片前段、中段、後段共 ${frameCount} 張截圖。` : '這支影片截不到畫面，只能依檔名與提示寫。');
  const wantTikTok = args.platforms?.includes('tiktok');
  lines.push(wantTikTok ? '請寫 YouTube 用的標題、說明、hashtag，另外寫一版 TikTok 用的內文與 hashtag（TikTok 沒有標題）。' : '請寫 YouTube 用的標題、說明、hashtag。');
  return lines.join('\n\n');
}

const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    hashtags: { type: 'string' },
    tiktok_description: { type: 'string' },
    tiktok_hashtags: { type: 'string' }
  },
  required: ['title', 'description', 'hashtags', 'tiktok_description', 'tiktok_hashtags']
} as const;

interface RawResult {
  title: string;
  description: string;
  hashtags: string;
  tiktok_description: string;
  tiktok_hashtags: string;
}

function toCaption(r: RawResult, wantTikTok: boolean): CaptionFile {
  const out: CaptionFile = {
    common: { title: r.title.trim(), description: r.description.trim(), hashtags: r.hashtags.trim() },
    perPlatform: {}
  };
  if (wantTikTok && (r.tiktok_description.trim() || r.tiktok_hashtags.trim())) {
    out.perPlatform.tiktok = { description: r.tiktok_description.trim(), hashtags: r.tiktok_hashtags.trim() };
  }
  return out;
}

/* ---------------- Claude ---------------- */

async function writeWithClaude(key: string, model: string, userText: string, frames: string[]): Promise<RawResult> {
  const client = new Anthropic({ apiKey: key });
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...frames.map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
    { type: 'text', text: userText }
  ];
  // 被安全機制擋下時，伺服器自動改用合適的模型重寫（server-side fallback）
  const res = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: RESULT_SCHEMA } },
    messages: [{ role: 'user', content }]
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (res.stop_reason === 'refusal') throw new Error('Claude 不願意寫這支影片的貼文，請改一下提示再試');
  if ((res.stop_reason as string) === 'schema_enforcement_failed') throw new Error('Claude 回傳的格式不對，請再按一次');
  if (res.stop_reason === 'max_tokens') throw new Error('AI 寫太長被截斷，請再按一次');
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return JSON.parse(text) as RawResult;
}

/* ---------------- OpenAI ---------------- */

async function writeWithOpenAI(key: string, model: string, userText: string, frames: string[]): Promise<RawResult> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            ...frames.map((d) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${d}` } })),
            { type: 'text', text: userText }
          ]
        }
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'caption', strict: true, schema: RESULT_SCHEMA } }
    })
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: { message?: { content?: string; refusal?: string } }[];
  };
  if (!res.ok) throw new Error(`OpenAI 回應錯誤（${res.status}）：${body.error?.message ?? '未知錯誤'}`);
  const msg = body.choices?.[0]?.message;
  if (msg?.refusal) throw new Error(`OpenAI 拒絕：${msg.refusal}`);
  if (!msg?.content) throw new Error('OpenAI 沒有回傳內容');
  return JSON.parse(msg.content) as RawResult;
}

/* ---------------- 對外 ---------------- */

export async function writeCaption(args: WriteCaptionArgs): Promise<CaptionFile> {
  const cfg = readConfig();
  const key = readKey();
  if (!key) throw new Error('還沒設定 AI 金鑰，請到「設定 → AI 寫貼文」填入');
  const fileName = args.videoPath.split(/[\\/]/).pop() ?? args.videoPath;
  const frames = await grabFrames(args.videoPath).catch(() => [] as string[]);
  const userText = buildUserText(args, fileName, frames.length);
  try {
    const raw = cfg.provider === 'anthropic'
      ? await writeWithClaude(key, cfg.model, userText, frames)
      : await writeWithOpenAI(key, cfg.model, userText, frames);
    return toCaption(raw, !!args.platforms?.includes('tiktok'));
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Claude 金鑰無效，請到設定頁重新填');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Claude 請求太頻繁，稍等一下再試');
    if (e instanceof Anthropic.NotFoundError) throw new Error(`找不到模型「${cfg.model}」，請到設定頁確認模型名稱`);
    if (e instanceof Anthropic.APIError) throw new Error(`Claude 回應錯誤（${e.status}）：${e.message}`);
    if (e instanceof SyntaxError) throw new Error('AI 回傳的內容看不懂，請再按一次');
    throw e;
  }
}
