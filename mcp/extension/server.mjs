#!/usr/bin/env node
/**
 * 海鸚泡芙 PuffinPuff MCP 連接器 — 零相依 stdio MCP server
 *
 * Claude 桌面版啟動這支程式；它把工具呼叫轉給 App 的本機控制服務
 * http://127.0.0.1:39890（海鸚泡芙要開著）。金鑰從 App 使用者資料夾的 mcp-token.txt 讀。
 */
import { createInterface } from 'node:readline'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const CONTROL_URL = process.env.PUFFIN_CONTROL_URL || 'http://127.0.0.1:39890'
const VERSION = (() => {
  try { return JSON.parse(readFileSync(new URL('./manifest.json', import.meta.url), 'utf8')).version } catch {}
  try { return JSON.parse(readFileSync(new URL('./extension/manifest.json', import.meta.url), 'utf8')).version } catch {}
  return '0.0.0'
})()

function tokenPaths() {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return [
    process.env.PUFFIN_TOKEN_FILE,
    join(appData, '海鸚泡芙 PuffinPuff', 'mcp-token.txt'),
    join(homedir(), 'Library', 'Application Support', '海鸚泡芙 PuffinPuff', 'mcp-token.txt')
  ].filter(Boolean)
}
function readToken() {
  for (const p of tokenPaths()) {
    try { const t = readFileSync(p, 'utf8').trim(); if (t) return t } catch {}
  }
  return ''
}

function postCommand(action, params) {
  return new Promise((resolve) => {
    const token = readToken()
    if (!token) return resolve({ ok: false, error: '找不到海鸚泡芙的連接金鑰：請先打開海鸚泡芙 v0.17.0 以上一次' })
    const body = JSON.stringify({ action, params: params || {} })
    const req = http.request(`${CONTROL_URL}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Puffin-Token': token },
      timeout: 120000
    }, (res) => {
      let data = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (data += c))
      res.on('end', () => { try { resolve(JSON.parse(data)) } catch { resolve({ ok: false, error: `App 回應看不懂（HTTP ${res.statusCode}）` }) } })
    })
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: '等 App 回應逾時：先用 get_publish_status／list_schedules 查狀態，不要直接重送' }) })
    req.on('error', () => resolve({ ok: false, error: '連不到海鸚泡芙：請先打開 App（要 v0.17.0 以上）' }))
    req.write(body)
    req.end()
  })
}

/* ---------------- 工具 ---------------- */

const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false })
const str = (description) => ({ type: 'string', description })
const CONTENT_PROPS = {
  videoPath: str('影片完整路徑'),
  title: str('YouTube 標題（100 字內）。不給就用影片旁同檔名貼文檔的標題，再沒有就用 App 的品牌標題模板'),
  description: str('YouTube 說明。不給就用貼文檔或 App 預設'),
  hashtags: str('hashtag，空格分開，例：#勞基法 #加班費 #shorts'),
  privacy: { type: 'string', enum: ['public', 'private'], description: 'public 公開／private 不公開（預設看 App 設定）' },
  youtubeAccountId: { type: 'integer', description: 'YouTube 頻道帳號 id（list_accounts）；只有一個頻道可以不給' },
  coverPath: str('封面圖完整路徑（選填；jpg／png）'),
  useCaptionFile: { type: 'boolean', description: '是否讀影片旁的同檔名 .txt／.md 貼文檔（預設 true）' }
}

const TOOLS = [
  { name: 'get_status', description: '海鸚泡芙狀態：版本、各平台開放狀態（目前只發 YouTube）、App 內 AI 寫貼文是否設定', inputSchema: S({}) },
  { name: 'list_accounts', description: '列出已連結、可發的帳號（id、平台、名稱）', inputSchema: S({}) },
  { name: 'list_presets', description: '列出帳號組合（每組對應哪個 YouTube 頻道）', inputSchema: S({}) },
  {
    name: 'inspect_video',
    description: '看一支影片：解析度、長度、會發成 Shorts 還是一般影片、平台規格檢查，以及影片旁同檔名貼文檔的內容。寫貼文前先看這個',
    inputSchema: S({ videoPath: str('影片完整路徑') }, ['videoPath'])
  },
  {
    name: 'save_caption_file',
    description: '把你寫好的貼文存成影片旁的同檔名 .txt（之後發布、批量排程、監聽資料夾都會自動讀）。不會覆蓋既有檔，除非 overwrite=true（覆蓋前先問使用者）。只能用使用者給的資料寫，不要自己補數字、法條或案例',
    inputSchema: S({
      videoPath: str('影片完整路徑'),
      title: str('標題'),
      description: str('說明'),
      hashtags: str('hashtag，空格分開'),
      tiktokDescription: str('TikTok 版內文（選填；TikTok 即將開放）'),
      tiktokHashtags: str('TikTok 版 hashtag（選填）'),
      overwrite: { type: 'boolean' }
    }, ['videoPath'])
  },
  {
    name: 'publish_now',
    description: '立刻把影片發到 YouTube（對外公開動作）。呼叫前先把標題、說明、頻道、公開或不公開講給使用者確認。回傳 jobId，用 get_publish_status 查進度',
    inputSchema: S(CONTENT_PROPS, ['videoPath'])
  },
  {
    name: 'get_publish_status',
    description: '查發布進度；給 jobId 查單筆，不給列出進行中的全部',
    inputSchema: S({ jobId: str('publish_now 回傳的 jobId') })
  },
  {
    name: 'schedule_post',
    description: '排程把影片發到 YouTube。scheduledAt 用含時區的 ISO 時間（台灣：+08:00）。建立前先跟使用者確認時間、標題、頻道',
    inputSchema: S({ ...CONTENT_PROPS, scheduledAt: str('發布時間，例 2026-12-30T20:00:00+08:00') }, ['videoPath', 'scheduledAt'])
  },
  { name: 'list_schedules', description: '列出排程中的貼文（id、時間、標題、檔名）', inputSchema: S({}) },
  {
    name: 'reschedule_post',
    description: '改一筆排程的發布時間',
    inputSchema: S({ postId: { type: 'integer' }, scheduledAt: str('新時間，ISO 含時區') }, ['postId', 'scheduledAt'])
  },
  {
    name: 'cancel_schedule',
    description: '取消一筆排程（先跟使用者確認）',
    inputSchema: S({ postId: { type: 'integer' } }, ['postId'])
  },
  {
    name: 'list_history',
    description: '最近發過或失敗的貼文',
    inputSchema: S({ limit: { type: 'integer', minimum: 1, maximum: 100 } })
  }
]

/* ---------------- MCP stdio ---------------- */

const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\n')
const reply = (id, result) => write({ jsonrpc: '2.0', id, result })
const fail = (id, code, message) => write({ jsonrpc: '2.0', id, error: { code, message } })

async function handle(msg) {
  const { id, method, params } = msg
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'puffinpuff', version: VERSION },
      instructions: '海鸚泡芙連接器：目前只發 YouTube（TikTok 即將開放）。發布與排程是對外動作，先跟使用者確認內容再呼叫。貼文只能用使用者給的資料寫，不要編數字、法條、案例或見證。'
    })
  }
  if (method === 'notifications/initialized' || method?.startsWith('notifications/')) return
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') return reply(id, { tools: TOOLS })
  if (method === 'tools/call') {
    const name = params?.name
    if (!TOOLS.some((t) => t.name === name)) return fail(id, -32602, `沒有這個工具：${name}`)
    const r = await postCommand(name, params?.arguments || {})
    const text = r.ok ? JSON.stringify(r.data, null, 2) : `錯誤：${r.error}`
    return reply(id, { content: [{ type: 'text', text }], isError: !r.ok })
  }
  if (id !== undefined) fail(id, -32601, `Method not found: ${method}`)
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (!line.trim()) return
  let msg
  try { msg = JSON.parse(line) } catch { return }
  handle(msg).catch((e) => msg.id !== undefined && fail(msg.id, -32603, String(e?.message || e)))
})
