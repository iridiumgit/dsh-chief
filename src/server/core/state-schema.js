/**
 * state-schema.js — 助手状态常量、纯归一化校验器、紧缩阈值解析、JSON 容错提取与水泡目录
 *
 * 【核心职责】
 *   集中存放 `chief-state.js` 中零磁盘锁依赖的纯数据契约与无副作用助手：
 *   常量配额、LLM 账本统计/归一化、思考深度对齐、Workspace/Fact/Suggestion/Mail/Ledger 归一化、
 *   上下文紧缩阈值解析（`COMPACT_*`）、容错 JSON 提取（`extractJsonObject`）、活跃工作追踪及官方外部 Harness 目录。
 *
 * 【边界与无环约定】
 *   - 只单向依赖 `node:path`、`node:crypto` 与 `./safety/index.js`；
 *   - 绝不导入 `chief-state.js`、`state-media.js` 或访问文件系统状态锁，严禁出现 `export let`。
 */


import path from 'node:path'
import {
  normalizeTeamPreset,
  normalizePresetCategory,
  normalizeTeamFormation,
  seedBuiltinPresets,
  builtinTeamPresetSeed,
} from './team-presets.js'
import {
  DEFAULT_CHIEF_PERMISSION_MODE,
  normalizePermissionMode,
  normalizeAuditRecord,
  resolveRoleCapabilities,
  buildCapabilityScope,
  validatePolicyPluginList,
} from '../safety/index.js'
import {
  DEFAULT_MANAGED_BUDGET_MAX_CALLS,
  DEFAULT_MANAGED_BUDGET_MAX_TOKENS,
  normalizeExternalMemoryConfig,
  normalizeTtsConfig,
  normalizeSttConfig,
  normalizePagerConfig,
  normalizeUiLang,
  normalizeUiSkinPref,
  normalizeServerCustomSkin,
} from './schema-media-ext.js'
import {
  normalizeChiefName,
  normalizeChatterMode,
  nextId,
  clamp,
  cleanMultiline,
  secretLike,
  computeApprovalPayloadHash,
  COMPACT_THRESHOLD_MIN_PCT,
  COMPACT_THRESHOLD_MAX_PCT,
  COMPACT_TOKEN_HARD_MIN,
  formatCompactTokenShort,
  normalizeBubbleHarness,
} from './schema-text-utils.js'

export const APPROVALS_CAP = 30

export const AUDIT_LOG_CAP = 80

export const RESUME_TASKS_CAP = 20

export const TASK_LEDGER_CAP = 30

export const DEFAULT_RESUME_TTL_MS = 30 * 60 * 1000

const STATE_VERSION = 1

const activeResumingTaskIds = new Set()

export function markTaskResumingActive(taskId) {
  const id = String(taskId || '').trim()
  if (id) activeResumingTaskIds.add(id)
}

export function unmarkTaskResumingActive(taskId) {
  const id = String(taskId || '').trim()
  if (id) activeResumingTaskIds.delete(id)
}

export const FACTS_CAP = 120

export const FACT_TEXT_MAX = 260

export const CHAT_CAP = 36

export const MAIL_CAP = 80

export const SUGGESTIONS_CAP = 6

export const MODEL_TIMEOUT_MS = 90_000

export const CATALOG_TTL_MS = 10_000

export const REVIEW_DELAY_MS = 2_800

export const AUTO_SUMMARY_COOLDOWN_MS = 5 * 60_000

export const SMART_REVIEW_COOLDOWN_MS = 3 * 60_000

export const AUTO_REVIEW_COOLDOWN_MS = 90_000

// Thinking models spend several thousand output tokens on internal reasoning before emitting text;
// small caps (e.g. 2k-4k) starve the visible answer to empty string.
export const SUMMARY_MAX_TOKENS = 16_384

export const SUMMARY_RETRY_MAX_TOKENS = 32_768

export const CHIEF_UPDATE_SOURCE = 'dsh-chief-update'

export const CHIEF_RELAY_SOURCE = 'dsh-chief-relay'

export const CHIEF_INQUIRY_SOURCE = 'dsh-chief-inquiry'

export const CHIEF_EXEC_REQ_SOURCE = 'dsh-chief-execution-request'

export const CHAT_OPPORTUNISTIC_SUMMARY_COOLDOWN_MS = 60_000

export const CHIEF_RUN_MODES = ['off', 'patrol', 'managed']

export const DEFAULT_MANAGED_IDLE_TIMEOUT_MS = 15 * 60 * 1000

export const CHIEF_THINKING_EFFORTS = ['auto', 'off', 'low', 'medium', 'high', 'xhigh']

export const ALERT_EVENTS_CAP = 20

export const LLM_LEDGER_RECENT_CAP = 20


export const CHIEF_UI_LANGS = ['auto', 'zh', 'en']

export const ADVISOR_MODEL_NONE = '__none__'

export const ADVISOR_CONSULT_TIMEOUT_MS = 300_000

export const ADVISOR_CONSULTS_CAP = 16

export const ADVISOR_CONTEXT_TIERS = ['compact', 'standard', 'wide']

export const ADVISOR_CONTEXT_TIER_SPECS = Object.freeze({
  compact: {
    id: 'compact',
    labelZh: '紧凑',
    labelEn: 'Compact',
    maxChars: 4000,
    maxMessages: 10,
    scanTail: 18,
    maxImages: 2,
    approxTokens: '~1.5K',
    costWarning: false,
  },
  standard: {
    id: 'standard',
    labelZh: '标准',
    labelEn: 'Standard',
    maxChars: 12000,
    maxMessages: 20,
    scanTail: 36,
    maxImages: 4,
    approxTokens: '~4.5K',
    costWarning: false,
  },
  wide: {
    id: 'wide',
    labelZh: '宽窗',
    labelEn: 'Wide',
    maxChars: 32000,
    maxMessages: 40,
    scanTail: 72,
    maxImages: 6,
    approxTokens: '~12K',
    costWarning: true,
  },
})

export function normalizeAdvisorContextTier(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (ADVISOR_CONTEXT_TIERS.includes(s)) return s
  return 'standard'
}

export function normalizeAdvisorConsultRecord(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' && raw.id ? raw.id.trim().slice(0, 64) : nextId('advc')
  const validStatuses = ['running', 'done', 'aborted', 'unavailable', 'throttled']
  const status = validStatuses.includes(raw.status) ? raw.status : 'done'
  const turnRaw = Number(raw.turn)
  const turn = Number.isFinite(turnRaw) && turnRaw > 0 ? Math.round(turnRaw) : 0
  const startedAt = Math.max(0, Number(raw.startedAt) || Date.now())
  const finishedAt = Math.max(0, Number(raw.finishedAt) || (status === 'running' ? 0 : startedAt))
  const elapsedMs = Math.max(0, Number(raw.elapsedMs) || (finishedAt > startedAt ? finishedAt - startedAt : 0))
  return {
    id,
    turn,
    stage: clamp(raw.stage || 'general', 32) || 'general',
    stageLabel: clamp(raw.stageLabel || '通用复核', 32) || '通用复核',
    modelRef: clamp(raw.modelRef || '', 120),
    modelLabel: clamp(raw.modelLabel || raw.modelRef || '', 64),
    status,
    question: clamp(raw.question || '', 300),
    advice: cleanMultiline(raw.advice || '', 2400),
    truncated: Boolean(raw.truncated),
    imageCount: Math.max(0, Math.round(Number(raw.imageCount) || 0)),
    degradedToTextOnly: Boolean(raw.degradedToTextOnly),
    contextTier: normalizeAdvisorContextTier(raw.contextTier),
    startedAt,
    finishedAt,
    elapsedMs,
    reason: clamp(raw.reason || '', 160),
  }
}


export function normalizeManagedBudgetCalls(raw) {
  if (raw === 0 || raw === '0') return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_MANAGED_BUDGET_MAX_CALLS
  if (n <= 0) return 0
  return Math.min(500, Math.max(3, Math.round(n)))
}

export function normalizeManagedBudgetTokens(raw) {
  if (raw === 0 || raw === '0') return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_MANAGED_BUDGET_MAX_TOKENS
  if (n <= 0) return 0
  return Math.min(5_000_000, Math.max(10_000, Math.round(n)))
}

export function classifyChiefLlmCategory(reasonKind = '') {
  const rk = String(reasonKind || '').trim().toLowerCase()
  if (!rk) return 'chat'
  if (
    rk === 'dream_roam'
    || rk === 'precipitate'
    || rk === 'distill'
    || rk.startsWith('archive_')
  ) {
    return 'dream'
  }
  if (
    rk === 'turn_review'
    || rk === 'auto_summary'
    || rk === 'chat_summary'
    || rk === 'wall_blocked'
    || rk === 'strong_intervention'
    || rk === 'hazard_diagnosis'
    || rk === 'advisor_consult'
    || rk === 'idle_watchdog'
    || rk === 'config_activated'
  ) {
    return 'review'
  }
  if (
    rk === 'ask_chief'
    || rk === 'ask_chat'
    || rk === 'voice_chat'
    || rk === 'quick_status'
    || rk === 'consult_chief'
    || rk === 'blank_explore'
    || rk === 'craft_wall'
    || rk === 'extract_bounds'
    || rk === 'consolidate_bounds'
    || rk === 'suggest_objective'
    || rk === 'recommend_compact'
  ) {
    return 'chat'
  }
  return 'other'
}

export const LLM_LEDGER_CALLS_MAX = 1_000_000
export const LLM_LEDGER_TOKENS_MAX = 1_000_000_000

export function emptyLlmLedger() {
  return {
    totalCalls: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTokens: 0,
    byCategory: {
      chat: { calls: 0, tokens: 0 },
      review: { calls: 0, tokens: 0 },
      dream: { calls: 0, tokens: 0 },
      other: { calls: 0, tokens: 0 },
    },
    managedRun: {
      startedAt: 0,
      calls: 0,
      tokens: 0,
      tripped: false,
      trippedAt: 0,
      trippedReason: '',
    },
    recent: [],
  }
}

export function normalizeLlmLedger(raw) {
  const base = emptyLlmLedger()
  if (!raw || typeof raw !== 'object') return base
  const nonNegTs = v => Math.max(0, Math.round(Number(v) || 0))
  const clampCalls = v => Math.min(LLM_LEDGER_CALLS_MAX, Math.max(0, Math.round(Number(v) || 0)))
  const clampTokens = v => Math.min(LLM_LEDGER_TOKENS_MAX, Math.max(0, Math.round(Number(v) || 0)))
  base.totalCalls = clampCalls(raw.totalCalls)
  base.totalInputTokens = clampTokens(raw.totalInputTokens)
  base.totalOutputTokens = clampTokens(raw.totalOutputTokens)
  base.totalTokens = clampTokens(raw.totalTokens) || clampTokens(base.totalInputTokens + base.totalOutputTokens)
  const rawCats = raw.byCategory && typeof raw.byCategory === 'object' ? raw.byCategory : {}
  for (const k of ['chat', 'review', 'dream', 'other']) {
    const c = rawCats[k] && typeof rawCats[k] === 'object' ? rawCats[k] : {}
    base.byCategory[k] = { calls: clampCalls(c.calls), tokens: clampTokens(c.tokens) }
  }
  const mr = raw.managedRun && typeof raw.managedRun === 'object' ? raw.managedRun : {}
  base.managedRun = {
    startedAt: nonNegTs(mr.startedAt),
    calls: clampCalls(mr.calls),
    tokens: clampTokens(mr.tokens),
    tripped: Boolean(mr.tripped),
    trippedAt: nonNegTs(mr.trippedAt),
    trippedReason: clamp(mr.trippedReason || '', 220),
  }
  base.recent = (Array.isArray(raw.recent) ? raw.recent : [])
    .filter(r => r && typeof r === 'object')
    .slice(-LLM_LEDGER_RECENT_CAP)
    .map(r => {
      const inTok = clampTokens(r.inputTokens)
      const outTok = clampTokens(r.outputTokens)
      return {
        id: typeof r.id === 'string' && r.id ? r.id : nextId('llm'),
        at: nonNegTs(r.at) || Date.now(),
        category: ['chat', 'review', 'dream', 'other'].includes(r.category) ? r.category : 'other',
        reasonKind: clamp(r.reasonKind || '', 40),
        modelRef: clamp(r.modelRef || '', 80),
        inputTokens: inTok,
        outputTokens: outTok,
        totalTokens: clampTokens(r.totalTokens) || clampTokens(inTok + outTok),
        estimated: Boolean(r.estimated),
        ok: r.ok !== false,
      }
    })
  return base
}

export function summarizeLlmLedger(rawLedger, cfg = null) {
  const ledger = normalizeLlmLedger(rawLedger)
  const maxCalls = cfg && cfg.managedBudgetMaxCalls !== undefined
    ? normalizeManagedBudgetCalls(cfg.managedBudgetMaxCalls)
    : DEFAULT_MANAGED_BUDGET_MAX_CALLS
  const maxTokens = cfg && cfg.managedBudgetMaxTokens !== undefined
    ? normalizeManagedBudgetTokens(cfg.managedBudgetMaxTokens)
    : DEFAULT_MANAGED_BUDGET_MAX_TOKENS
  return {
    totalCalls: ledger.totalCalls,
    totalInputTokens: ledger.totalInputTokens,
    totalOutputTokens: ledger.totalOutputTokens,
    totalTokens: ledger.totalTokens,
    byCategory: {
      chat: { ...ledger.byCategory.chat },
      review: { ...ledger.byCategory.review },
      dream: { ...ledger.byCategory.dream },
      other: { ...ledger.byCategory.other },
    },
    managedRun: { ...ledger.managedRun },
    budget: {
      maxCalls,
      maxTokens,
    },
    recent: ledger.recent.slice(-8),
  }
}

export function normalizeAlertEvent(raw) {
  if (!raw || typeof raw !== 'object') return null
  const title = clamp(raw.title || '', 100)
  if (!title) return null
  const validKinds = [
    'pending_approval',
    'pending_elevation',
    'guard_wall_blocked',
    'safety_guard_blocked',
    'auto_continue_rescue',
    'managed_auto_sleep',
    'budget_circuit_break',
    'hazard_halt',
    'blocker_halt',
  ]
  const kind = validKinds.includes(raw.kind) ? raw.kind : 'pending_approval'
  const level = ['info', 'warn', 'danger', 'success'].includes(raw.level) ? raw.level : 'info'
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('alt'),
    kind,
    level,
    title,
    body: clamp(raw.body || '', 220),
    dedupeKey: clamp(raw.dedupeKey || '', 100),
    at: Number(raw.at) || Date.now(),
  }
}

const chiefLifecycleSinks = new Set()

export function registerChiefLifecycleSink(fn) {
  if (typeof fn !== 'function') return () => {}
  chiefLifecycleSinks.add(fn)
  return () => {
    chiefLifecycleSinks.delete(fn)
  }
}

export function emitChiefLifecycleEvent(type, payload = {}) {
  if (!type || chiefLifecycleSinks.size === 0) return 0
  let delivered = 0
  for (const fn of Array.from(chiefLifecycleSinks)) {
    try {
      fn(String(type), payload && typeof payload === 'object' ? payload : {})
      delivered += 1
    } catch {
      // fail-open lifecycle sink
    }
  }
  return delivered
}

const alertEventListeners = []

export function registerAlertEventListener(fn) {
  if (typeof fn !== 'function') return () => {}
  if (!alertEventListeners.includes(fn)) {
    alertEventListeners.push(fn)
  }
  return () => {
    const idx = alertEventListeners.indexOf(fn)
    if (idx >= 0) alertEventListeners.splice(idx, 1)
  }
}

export function pushAlertEventToWs(ws, spec = {}) {
  if (!ws || typeof ws !== 'object') return null
  if (!Array.isArray(ws.alertEvents)) ws.alertEvents = []
  const norm = normalizeAlertEvent(spec)
  if (!norm) return null
  if (norm.dedupeKey) {
    const dup = ws.alertEvents.find(
      a => a && a.dedupeKey === norm.dedupeKey && Math.abs(norm.at - (Number(a.at) || 0)) < 5_000,
    )
    if (dup) return dup
  }
  ws.alertEvents.push(norm)
  if (ws.alertEvents.length > ALERT_EVENTS_CAP) {
    ws.alertEvents = ws.alertEvents.slice(-ALERT_EVENTS_CAP)
  }
  for (const listener of alertEventListeners) {
    try {
      listener(norm, ws)
    } catch {}
  }
  return norm
}

export function normalizeRunMode(raw, fallbackCfg = null) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (s === 'off' || s === 'patrol' || s === 'managed') return s
  if (s === 'stopped' || s === 'manual') return 'off'
  if (s === 'smart') return 'patrol'
  if (s === 'auto' || s === 'autopilot') return 'managed'
  if (fallbackCfg && typeof fallbackCfg === 'object') {
    if (fallbackCfg.stopped || fallbackCfg.paceMode === 'stopped') return 'off'
    if (fallbackCfg.autoPilot || fallbackCfg.paceMode === 'auto') return 'managed'
    if (fallbackCfg.paceMode === 'smart') return 'patrol'
  }
  return 'off'
}

export function normalizeThinkingEffort(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (CHIEF_THINKING_EFFORTS.includes(s)) return s
  return 'auto'
}

export function normalizeTeamEffortMode(raw) {
  return String(raw || '').trim().toLowerCase() === 'manual' ? 'manual' : 'auto'
}

export function normalizeLockedModelEfforts(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = String(k || '').trim().slice(0, 64)
    if (!cleanKey) continue
    if (v === true) out[cleanKey] = true
  }
  return out
}

const EFFORT_ORDER_LADDER = ['off', 'low', 'medium', 'high', 'xhigh']

export function resolveAlignedModelEffort(desiredEffort, supportedEfforts = []) {
  const list = Array.isArray(supportedEfforts)
    ? supportedEfforts.map(e => (typeof e === 'string' ? e : (e && e.id ? String(e.id) : ''))).filter(Boolean)
    : []
  if (!list.length) return undefined
  const want = String(desiredEffort || '').trim().toLowerCase()
  if (!want || want === 'auto') {
    if (list.includes('medium')) return 'medium'
    return list[Math.floor(list.length / 2)] || list[0]
  }
  if (list.includes(want)) return want
  const wantIdx = EFFORT_ORDER_LADDER.indexOf(want)
  if (wantIdx < 0) return list[0]
  for (let d = 1; d < EFFORT_ORDER_LADDER.length; d += 1) {
    if (wantIdx - d >= 0 && list.includes(EFFORT_ORDER_LADDER[wantIdx - d])) {
      return EFFORT_ORDER_LADDER[wantIdx - d]
    }
    if (wantIdx + d < EFFORT_ORDER_LADDER.length && list.includes(EFFORT_ORDER_LADDER[wantIdx + d])) {
      return EFFORT_ORDER_LADDER[wantIdx + d]
    }
  }
  return list[0]
}


export function normalizeChiefRiskAck(raw) {
  if (!raw || typeof raw !== 'object' || raw.acknowledged !== true) return null
  const at = Number(raw.at) || 0
  if (at <= 0) return null
  return {
    acknowledged: true,
    at,
    by: clamp(raw.by || 'operator', 40),
    version: clamp(raw.version || '1.2.1', 20),
  }
}

export function hasValidChiefRiskAck(ws) {
  return Boolean(ws && ws.chiefRiskAck && ws.chiefRiskAck.acknowledged === true && Number(ws.chiefRiskAck.at) > 0)
}

export function normalizePendingApproval(raw) {
  if (!raw || typeof raw !== 'object') return null
  const opLabel = clamp(raw.operationLabel || raw.operation || '', 80)
  if (!opLabel) return null
  const validStatuses = ['pending', 'approved', 'rejected', 'executed', 'failed', 'expired']
  const status = validStatuses.includes(raw.status) ? raw.status : 'pending'
  const validKinds = ['tool', 'relay', 'compact', 'auto_continue', 'archive_op', 'model_effort']
  const kind = validKinds.includes(raw.kind) ? raw.kind : 'tool'
  const validCategories = ['workspace_file', 'system_command', 'main_workflow', 'subagent_workflow']
  const category = validCategories.includes(raw.category) ? raw.category : 'workspace_file'
  const payload = raw.payload && typeof raw.payload === 'object' ? raw.payload : {}
  const payloadHash = typeof raw.payloadHash === 'string' && raw.payloadHash.trim()
    ? raw.payloadHash.trim()
    : computeApprovalPayloadHash(kind, payload)
  const taskId = clamp(raw.taskId || raw.resumeTaskId || '', 80)
  const capabilityScope = raw.capabilityScope && typeof raw.capabilityScope === 'object'
    ? raw.capabilityScope
    : buildCapabilityScope({
        kind,
        tool: payload.tool || kind,
        args: payload.args || {},
        cwd: payload.cwd || '',
        target: payload.target || '',
      })
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('apr'),
    status,
    category,
    operationLabel: opLabel,
    targetLabel: clamp(raw.targetLabel || raw.target || '', 120),
    reason: clamp(raw.reason || '', 240),
    impact: clamp(raw.impact || '', 220),
    preview: cleanMultiline(raw.preview || '', 420),
    kind,
    payload,
    payloadHash,
    capabilityScope,
    taskId,
    resumeTaskId: taskId,
    expiresAt: Math.max(0, Number(raw.expiresAt) || 0),
    dedupeKey: clamp(raw.dedupeKey || '', 120),
    by: clamp(raw.by || 'chief', 40),
    createdAt: Number(raw.createdAt) || Date.now(),
    resolvedAt: Number(raw.resolvedAt) || 0,
    resolvedBy: clamp(raw.resolvedBy || '', 40),
    resultMessage: clamp(raw.resultMessage || '', 260),
  }
}

export function normalizePendingElevation(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (raw.status && raw.status !== 'pending') return null
  const targetMode = normalizePermissionMode(raw.targetMode)
  if (targetMode === 'advisor') return null
  const createdAt = Number(raw.createdAt) || Date.now()
  const taskId = clamp(raw.taskId || raw.resumeTaskId || '', 80)
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('elv'),
    status: 'pending',
    fromMode: normalizePermissionMode(raw.fromMode || 'advisor'),
    targetMode,
    reason: clamp(raw.reason || '当前任务需要更高助手权限才能继续执行', 260),
    requestedActionSummary: clamp(raw.requestedActionSummary || '', 220),
    requestedCapabilities: Array.isArray(raw.requestedCapabilities)
      ? raw.requestedCapabilities.map(c => clamp(c, 60)).filter(Boolean).slice(0, 12)
      : [],
    taskId,
    resumeTaskId: taskId,
    expiresAt: Math.max(0, Number(raw.expiresAt) || (createdAt + DEFAULT_RESUME_TTL_MS)),
    by: clamp(raw.by || 'chief', 40),
    createdAt,
  }
}

export const VALID_TASK_LEDGER_STATUSES = [
  'proposed',
  'awaiting_elevation',
  'awaiting_approval',
  'awaiting_inquiry',
  'dispatched',
  'running',
  'resuming',
  'verifying',
  'completed',
  'interrupted',
  'rejected',
  'cancelled',
  'expired',
  'failed',
]

export function normalizeTaskLedgerEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const spec = raw.resumeSpec && typeof raw.resumeSpec === 'object' ? raw.resumeSpec : {}
  const originalText = cleanMultiline(spec.originalText || raw.originalText || '', 2000)
  if (!originalText) return null
  const status = VALID_TASK_LEDGER_STATUSES.includes(raw.status) ? raw.status : 'awaiting_approval'
  const createdAt = Number(raw.createdAt) || Date.now()
  const updatedAt = Number(raw.updatedAt) || createdAt
  const taskId = typeof (raw.taskId || raw.id) === 'string' && (raw.taskId || raw.id)
    ? String(raw.taskId || raw.id)
    : nextId('rtask')
  const validKinds = ['approval_resume', 'elevation_resume', 'tool_execution', 'inquiry', 'auto_continue']
  const kind = validKinds.includes(raw.kind)
    ? raw.kind
    : (raw.elevationId || status === 'awaiting_elevation' ? 'elevation_resume' : 'approval_resume')
  const forcedTarget = clamp(spec.forcedTarget !== undefined ? spec.forcedTarget : (raw.forcedTarget || ''), 64)
  const forcedModeRaw = spec.forcedMode !== undefined ? spec.forcedMode : raw.forcedMode
  const forcedMode = ['steer', 'followup', 'silent'].includes(forcedModeRaw) ? forcedModeRaw : 'steer'
  const rawImages = Array.isArray(spec.savedImagePaths) ? spec.savedImagePaths : raw.savedImagePaths
  const savedImagePaths = Array.isArray(rawImages)
    ? rawImages.slice(0, 4).filter(p => p && typeof p.path === 'string').map(p => ({
        index: Number(p.index) || 1,
        path: String(p.path),
        name: clamp(p.name || '', 80),
        mediaType: clamp(p.mediaType || '', 40),
        bytes: Math.max(0, Number(p.bytes) || 0),
      }))
    : []
  const rawCompleted = Array.isArray(spec.completedActions) ? spec.completedActions : raw.completedActions
  const completedActions = Array.isArray(rawCompleted)
    ? rawCompleted.map(x => clamp(x, 220)).filter(Boolean).slice(-12)
    : []
  const retryCount = Math.max(0, Math.min(4, Math.round(Number(raw.retryCount !== undefined ? raw.retryCount : raw.resumeDepth) || 0)))
  const capabilityScope = raw.capabilityScope && typeof raw.capabilityScope === 'object' ? raw.capabilityScope : null
  const payloadHash = typeof raw.payloadHash === 'string' ? raw.payloadHash.trim() : ''
  return {
    id: taskId,
    taskId,
    kind,
    status,
    capabilityScope,
    payloadHash,
    resumeSpec: {
      originalText,
      forcedTarget,
      forcedMode,
      savedImagePaths,
      completedActions,
    },
    originalText,
    forcedTarget,
    forcedMode,
    savedImagePaths,
    completedActions,
    pendingApprovalIds: Array.isArray(raw.pendingApprovalIds)
      ? [...new Set(raw.pendingApprovalIds.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 12)
      : [],
    elevationId: clamp(raw.elevationId || '', 80),
    inquiryId: clamp(raw.inquiryId || '', 80),
    lastReceipt: cleanMultiline(raw.lastReceipt || '', 300),
    retryCount,
    resumeDepth: retryCount,
    createdAt,
    updatedAt,
    expiresAt: Math.max(0, Number(raw.expiresAt) || (createdAt + DEFAULT_RESUME_TTL_MS)),
    resolvedAt: Math.max(0, Number(raw.resolvedAt) || 0),
  }
}

export function recoverTaskLedgerEntriesOnDiskLoad(entries, now = Date.now()) {
  if (!Array.isArray(entries)) return []
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry
    const tid = entry.taskId || entry.id
    if (
      (entry.status === 'running' || entry.status === 'resuming' || entry.status === 'verifying')
      && !activeResumingTaskIds.has(tid)
    ) {
      return {
        ...entry,
        status: 'interrupted',
        updatedAt: now,
        lastReceipt: entry.lastReceipt || '检测到上次运行中断，已安全降级为 interrupted 等待人工确认恢复',
      }
    }
    if (
      (entry.status === 'proposed' || entry.status === 'awaiting_approval' || entry.status === 'awaiting_elevation' || entry.status === 'awaiting_inquiry')
      && entry.expiresAt > 0
      && now > entry.expiresAt
    ) {
      return {
        ...entry,
        status: 'expired',
        updatedAt: now,
        resolvedAt: entry.resolvedAt || now,
      }
    }
    return entry
  })
}

export function normalizeAuditEntry(raw) {
  return normalizeAuditRecord(raw, DEFAULT_CHIEF_PERMISSION_MODE)
}


export function emptyWorkspace() {
  const sharedLedger = []
  return {
    config: null,
    chiefRiskAck: null,
    pendingApprovals: [],
    pendingElevation: null,
    taskLedger: sharedLedger,
    resumeTasks: sharedLedger,
    auditLog: [],
    facts: [],
    narrative: { hash: '', text: '', at: 0, byModel: '', clusterSig: '', formatRev: '', conciseBrief: false },
    suggestions: [],
    advisorConsults: [],
    inquiries: [],
    chat: [],
    mailbox: [],
    seenMailAt: {},
    seenFactsAt: {},
    reviewCursors: {},
    runtimeGuard: {
      lastCompactedSeq: 0,
      lastCompactedAt: 0,
      lastColdCompactAt: 0,
      lastSubagentRetireAt: 0,
      interventionTurns: 0,
      lastDigestHash: '',
      unchangedCount: 0,
      cooldownUntil: 0,
      circuitBroken: false,
      circuitReason: '',
      hazardAlert: null,
      lastGoalAchievedSig: '',
      autoPilotStartedAt: 0,
      autoPilotHadTurn: false,
      managedStartedAt: 0,
      lastActivityAt: 0,
      lastDreamRoamAt: 0,
      lastAutoArchiveOrgAt: 0,
    },
    archivedSubagents: [],
    subagentFinishedAt: {},
    flippedPrecipitatedIds: [],
    llmLedger: emptyLlmLedger(),
    alertEvents: [],
    bubbleHarnesses: [],
    bubbleLock: { manualLocked: false, lockedAt: 0, reason: '' },
  }
}

export function normalizeArchivedSubagentEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = clamp(raw.name || '', 64)
  const id = clamp(raw.id || '', 128)
  if (!name && !id) return null
  return {
    id,
    name: name || id.slice(0, 24),
    parentId: clamp(raw.parentId || '', 128),
    finishedAt: Math.max(0, Number(raw.finishedAt) || 0),
    archivedAt: Math.max(0, Number(raw.archivedAt) || Date.now()),
    archiveEntryId: clamp(raw.archiveEntryId || '', 80),
    summary: cleanMultiline(raw.summary || '', 400),
    pitfalls: cleanMultiline(raw.pitfalls || '', 300),
    taskCount: Math.max(0, Math.round(Number(raw.taskCount) || 0)),
    mode: clamp(raw.mode || 'continuable', 24),
    manual: Boolean(raw.manual),
  }
}

export function normalizeSubagentFinishedAtMap(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const pairs = Object.entries(raw)
    .map(([k, v]) => [clamp(k, 128), Math.max(0, Math.round(Number(v) || 0))])
    .filter(([k, ts]) => Boolean(k) && ts > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 80)
  const out = {}
  for (const [k, ts] of pairs) out[k] = ts
  return out
}

export const DEFAULT_EXTENSIONS_CONFIG = Object.freeze({
  allDisconnected: false,
  disabledSatellites: [],
  extContextMaxTokens: 1500,
  presenceDnd: false,
  entertainmentDailyMaxCalls: 20,
  entertainmentDailyMaxTokens: 40_000,
  entertainmentLedger: { date: '', calls: 0, tokens: 0, bySatellite: {} },
})

export function normalizeExtensionsConfig(raw, prev = null) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const prevCfg = prev && typeof prev === 'object' ? prev : DEFAULT_EXTENSIONS_CONFIG
  const disabledRaw = Array.isArray(src.disabledSatellites)
    ? src.disabledSatellites
    : (Array.isArray(prevCfg.disabledSatellites) ? prevCfg.disabledSatellites : [])
  const disabledSatellites = [...new Set(disabledRaw.map(x => String(x || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 64)
  const maxCtxRaw = src.extContextMaxTokens !== undefined ? src.extContextMaxTokens : prevCfg.extContextMaxTokens
  const extContextMaxTokens = Math.min(3000, Math.max(300, Math.round(Number(maxCtxRaw) || DEFAULT_EXTENSIONS_CONFIG.extContextMaxTokens)))
  const callsRaw = src.entertainmentDailyMaxCalls !== undefined ? src.entertainmentDailyMaxCalls : prevCfg.entertainmentDailyMaxCalls
  const entertainmentDailyMaxCalls = Number(callsRaw) === 0
    ? 0
    : Math.min(200, Math.max(1, Math.round(Number(callsRaw) || DEFAULT_EXTENSIONS_CONFIG.entertainmentDailyMaxCalls)))
  const tokRaw = src.entertainmentDailyMaxTokens !== undefined ? src.entertainmentDailyMaxTokens : prevCfg.entertainmentDailyMaxTokens
  const entertainmentDailyMaxTokens = Number(tokRaw) === 0
    ? 0
    : Math.min(500_000, Math.max(1000, Math.round(Number(tokRaw) || DEFAULT_EXTENSIONS_CONFIG.entertainmentDailyMaxTokens)))
  const rawLed = src.entertainmentLedger && typeof src.entertainmentLedger === 'object'
    ? src.entertainmentLedger
    : (prevCfg.entertainmentLedger && typeof prevCfg.entertainmentLedger === 'object' ? prevCfg.entertainmentLedger : {})
  const bySat = {}
  if (rawLed.bySatellite && typeof rawLed.bySatellite === 'object') {
    for (const [sid, val] of Object.entries(rawLed.bySatellite).slice(0, 24)) {
      const ck = String(sid || '').trim().slice(0, 64)
      if (!ck || !val || typeof val !== 'object') continue
      bySat[ck] = {
        calls: Math.max(0, Math.round(Number(val.calls) || 0)),
        tokens: Math.max(0, Math.round(Number(val.tokens) || 0)),
      }
    }
  }
  return {
    allDisconnected: typeof src.allDisconnected === 'boolean' ? src.allDisconnected : Boolean(prevCfg.allDisconnected),
    disabledSatellites,
    extContextMaxTokens,
    presenceDnd: typeof src.presenceDnd === 'boolean' ? src.presenceDnd : Boolean(prevCfg.presenceDnd),
    entertainmentDailyMaxCalls,
    entertainmentDailyMaxTokens,
    entertainmentLedger: {
      date: typeof rawLed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawLed.date.trim()) ? rawLed.date.trim() : '',
      calls: Math.max(0, Math.round(Number(rawLed.calls) || 0)),
      tokens: Math.max(0, Math.round(Number(rawLed.tokens) || 0)),
      bySatellite: bySat,
    },
  }
}

export function normalizeFact(raw) {
  if (!raw || typeof raw !== 'object') return null
  const text = clamp(raw.text, FACT_TEXT_MAX)
  if (!text || secretLike(text)) return null
  const validCategories = ['discipline', 'architecture', 'progress', 'preference', 'team']
  const category = validCategories.includes(raw.category) ? raw.category : 'discipline'
  const peerRootIds = Array.isArray(raw.peerRootIds)
    ? [...new Set(raw.peerRootIds.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 16)
    : []
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('fact'),
    text,
    category,
    by: clamp(raw.by || 'chief', 36),
    source: clamp(raw.source || '', 60),
    originRootId: typeof raw.originRootId === 'string' ? raw.originRootId.trim() : '',
    ...(peerRootIds.length ? { peerRootIds } : {}),
    pinned: Boolean(raw.pinned),
    addedAt: Number(raw.addedAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Number(raw.addedAt) || Date.now(),
  }
}

export function normalizeSuggestion(raw) {
  if (!raw || typeof raw !== 'object') return null
  const title = clamp(raw.title, 90)
  if (!title) return null
  const kind = ['bound', 'board', 'goal_approval', 'relay', 'advice', 'guard_wall', 'wall_removal', 'archive_op', 'model_effort', 'support_request'].includes(raw.kind) ? raw.kind : 'relay'
  const boundField = ['forbidden', 'allowed', 'notes'].includes(raw.boundField) ? raw.boundField : 'forbidden'
  const replaces = Array.isArray(raw.replaces)
    ? raw.replaces.map(x => String(x || '').trim()).filter(Boolean).slice(0, 20)
    : []
  const wallSpec = raw.wallSpec && typeof raw.wallSpec === 'object' ? { ...raw.wallSpec } : null
  const wallRemovalSpec = raw.wallRemovalSpec && typeof raw.wallRemovalSpec === 'object' ? { ...raw.wallRemovalSpec } : null
  const supportSpecRaw = raw.supportSpec && typeof raw.supportSpec === 'object' ? raw.supportSpec : null
  const supportSpec = (kind === 'support_request' || supportSpecRaw)
    ? {
        category: ['resource', 'auth', 'unblock_rule'].includes(supportSpecRaw && supportSpecRaw.category)
          ? supportSpecRaw.category
          : 'resource',
        wallId: clamp((supportSpecRaw && supportSpecRaw.wallId) || '', 64),
        wallTitle: clamp((supportSpecRaw && supportSpecRaw.wallTitle) || '', 80),
        resourceHint: clamp((supportSpecRaw && supportSpecRaw.resourceHint) || '', 240),
      }
    : null
  const archiveSpec = (raw.archiveSpec && typeof raw.archiveSpec === 'object')
    ? { ...raw.archiveSpec }
    : ((raw.archiveOp && typeof raw.archiveOp === 'object') ? { ...raw.archiveOp } : null)
  const effortSpec = (raw.effortSpec && typeof raw.effortSpec === 'object')
    ? { ...raw.effortSpec }
    : ((raw.effortOp && typeof raw.effortOp === 'object') ? { ...raw.effortOp } : null)
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('sug'),
    kind,
    boundField,
    replaces,
    pinGlobal: Boolean(raw.pinGlobal),
    ...(wallSpec ? { wallSpec } : {}),
    ...(wallRemovalSpec ? { wallRemovalSpec } : {}),
    ...(supportSpec ? { supportSpec } : {}),
    ...(archiveSpec ? { archiveSpec } : {}),
    ...(effortSpec ? { effortSpec } : {}),
    fromAgent: clamp(raw.fromAgent || '', 48),
    title,
    reason: clamp(raw.reason || '', 220),
    target: clamp(raw.target || (kind === 'bound' ? 'bounds' : (kind === 'guard_wall' || kind === 'wall_removal') ? 'guard_walls' : kind === 'support_request' ? 'support' : kind === 'goal_approval' ? 'board' : kind === 'archive_op' ? 'archive' : kind === 'model_effort' ? 'lead' : 'lead'), 64),
    targetLabel: clamp(raw.targetLabel || raw.target || (kind === 'bound' ? '工作边界' : kind === 'guard_wall' ? '自定义拦截规则' : kind === 'wall_removal' ? '关闭拦截规则申请' : kind === 'support_request' ? '请求支持与放行' : kind === 'goal_approval' ? '目标结项批示' : kind === 'advice' ? '助手建议' : kind === 'archive_op' ? '档案与桌面调配' : kind === 'model_effort' ? '模型思考强度调节' : '主对话'), 40),
    mode: ['steer', 'followup', 'silent'].includes(raw.mode) ? raw.mode : (kind === 'advice' ? 'followup' : 'steer'),
    draftText: cleanMultiline(raw.draftText || '', 600),
    evidence: cleanMultiline(raw.evidence || '', 600),
    missing: clamp(raw.missing || '', 300),
    boardOp: raw.boardOp && typeof raw.boardOp === 'object' ? raw.boardOp : null,
    popup: Boolean(raw.popup || kind === 'advice' || kind === 'wall_removal' || kind === 'support_request'),
    urgency: ['normal', 'high'].includes(raw.urgency) ? raw.urgency : ((kind === 'wall_removal' || kind === 'support_request') ? 'high' : 'normal'),
    status: ['pending', 'applied', 'dismissed'].includes(raw.status) ? raw.status : 'pending',
    ...(typeof raw.linkedApprovalId === 'string' && raw.linkedApprovalId.trim() ? { linkedApprovalId: raw.linkedApprovalId.trim().slice(0, 64) } : {}),
    createdAt: Number(raw.createdAt) || Date.now(),
  }
}

export function normalizeInquiryItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const question = cleanMultiline(raw.question || raw.text || '', 600)
  if (!question) return null
  const status = ['pending', 'delivered', 'answered', 'expired'].includes(raw.status) ? raw.status : 'pending'
  const inquiryId = typeof (raw.inquiryId || raw.id) === 'string' && (raw.inquiryId || raw.id)
    ? String(raw.inquiryId || raw.id)
    : nextId('inq')
  return {
    id: inquiryId,
    inquiryId,
    taskId: clamp(raw.taskId || '', 80),
    target: clamp(raw.target || 'lead', 64),
    question,
    context: clamp(raw.context || '', 220),
    answer: cleanMultiline(raw.answer || '', 1200),
    status,
    by: clamp(raw.by || 'chief', 40),
    answeredBy: clamp(raw.answeredBy || '', 40),
    createdAt: Number(raw.createdAt) || Date.now(),
    deliveredAt: Number(raw.deliveredAt) || 0,
    answeredAt: Number(raw.answeredAt) || 0,
    expiresAt: Number(raw.expiresAt) || ((Number(raw.createdAt) || Date.now()) + DEFAULT_RESUME_TTL_MS),
  }
}

export function normalizeMail(raw) {
  if (!raw || typeof raw !== 'object') return null
  const imageCount = Math.max(0, Math.round(Number(raw.imageCount) || 0))
  const text = cleanMultiline(raw.text, 1500) || (imageCount > 0 ? `[附图 ×${imageCount}]` : '')
  if (!text) return null
  const participantRoots = Array.isArray(raw.participantRoots)
    ? [...new Set(raw.participantRoots.map(x => String(x || '').trim()).filter(Boolean))].sort().slice(0, 24)
    : []
  const validChannels = ['internal', 'pair', 'multi', 'broadcast']
  const channelType = validChannels.includes(raw.channelType) ? raw.channelType : ''
  const validRoutedStatuses = ['delivered', 'queued', 'unrouted', 'stale_target']
  const routedStatus = validRoutedStatuses.includes(raw.routedStatus) ? raw.routedStatus : ''
  const resolvedAgentId = typeof raw.resolvedAgentId === 'string' ? raw.resolvedAgentId.trim().slice(0, 128) : ''
  const resolvedVia = typeof raw.resolvedVia === 'string' ? raw.resolvedVia.trim().slice(0, 64) : ''
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('mail'),
    from: clamp(raw.from || 'agent', 48),
    fromSession: String(raw.fromSession || ''),
    fromRootId: String(raw.fromRootId || ''),
    to: clamp(raw.to || 'lead', 64),
    toSession: String(raw.toSession || ''),
    toRootId: String(raw.toRootId || ''),
    ...(participantRoots.length ? { participantRoots } : {}),
    ...(channelType ? { channelType } : {}),
    ...(raw.broadcastId ? { broadcastId: String(raw.broadcastId) } : {}),
    subject: clamp(raw.subject || '', 80),
    text,
    ...(imageCount > 0 ? { imageCount } : {}),
    mode: ['steer', 'followup', 'silent'].includes(raw.mode) ? raw.mode : 'steer',
    deliveredPhysical: Boolean(raw.deliveredPhysical),
    ...(routedStatus ? { routedStatus } : {}),
    ...(resolvedAgentId ? { resolvedAgentId } : {}),
    ...(resolvedVia ? { resolvedVia } : {}),
    readBy: Array.isArray(raw.readBy) ? raw.readBy.map(String).slice(0, 32) : [],
    at: Number(raw.at) || Date.now(),
  }
}

export function normalizeWorkspace(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const base = emptyWorkspace()
  base.facts = (Array.isArray(src.facts) ? src.facts : []).map(normalizeFact).filter(Boolean).slice(-FACTS_CAP)
  if (src.narrative && typeof src.narrative === 'object') {
    base.narrative = {
      hash: String(src.narrative.hash || ''),
      text: String(src.narrative.text || ''),
      at: Number(src.narrative.at) || 0,
      byModel: String(src.narrative.byModel || ''),
      clusterSig: String(src.narrative.clusterSig || ''),
      formatRev: String(src.narrative.formatRev || ''),
      conciseBrief: Boolean(src.narrative.conciseBrief),
    }
  }
  base.suggestions = (Array.isArray(src.suggestions) ? src.suggestions : [])
    .map(normalizeSuggestion)
    .filter(Boolean)
    .slice(-SUGGESTIONS_CAP * 2)
  base.advisorConsults = (Array.isArray(src.advisorConsults) ? src.advisorConsults : [])
    .map(normalizeAdvisorConsultRecord)
    .filter(Boolean)
    .slice(-ADVISOR_CONSULTS_CAP)
  base.inquiries = (Array.isArray(src.inquiries) ? src.inquiries : [])
    .map(normalizeInquiryItem)
    .filter(Boolean)
    .slice(-24)
  base.chat = (Array.isArray(src.chat) ? src.chat : [])
    .filter(item => item && typeof item === 'object' && typeof item.text === 'string')
    .slice(-CHAT_CAP)
    .map(item => {
      const imageCount = Math.max(0, Math.round(Number(item.imageCount) || 0))
      const kind = item.kind === 'receipt'
        ? 'receipt'
        : (item.kind === 'qa' ? 'qa' : (item.kind === 'chatter' ? 'chatter' : (item.kind === 'consult' ? 'consult' : '')))
      const resumeTaskId = item.resumeTaskId ? String(item.resumeTaskId) : ''
      const thinkingEffort = typeof item.thinkingEffort === 'string' && item.thinkingEffort ? item.thinkingEffort : ''
      const thinkingEffortMode = item.thinkingEffortMode === 'auto' || item.thinkingEffortMode === 'manual' ? item.thinkingEffortMode : ''
      return {
        id: String(item.id || nextId('chat')),
        role: item.role === 'user' ? 'user' : 'chief',
        text: cleanMultiline(item.text, 2000),
        target: item.target ? String(item.target) : '',
        ...(kind ? { kind } : {}),
        ...(resumeTaskId ? { resumeTaskId } : {}),
        ...(thinkingEffort ? { thinkingEffort } : {}),
        ...(thinkingEffortMode ? { thinkingEffortMode } : {}),
        ...(item.isOneStopReport ? { isOneStopReport: true } : {}),
        ...(imageCount > 0 ? { imageCount } : {}),
        actions: Array.isArray(item.actions) ? item.actions.slice(0, 8) : [],
        at: Number(item.at) || Date.now(),
      }
    })
  base.mailbox = (Array.isArray(src.mailbox) ? src.mailbox : []).map(normalizeMail).filter(Boolean).slice(-MAIL_CAP)
  base.seenMailAt = src.seenMailAt && typeof src.seenMailAt === 'object' ? { ...src.seenMailAt } : {}
  base.seenFactsAt = src.seenFactsAt && typeof src.seenFactsAt === 'object' ? { ...src.seenFactsAt } : {}
  base.reviewCursors = src.reviewCursors && typeof src.reviewCursors === 'object' ? { ...src.reviewCursors } : {}
  const rg = src.runtimeGuard && typeof src.runtimeGuard === 'object' ? src.runtimeGuard : {}
  base.runtimeGuard = {
    lastCompactedSeq: Math.max(0, Math.round(Number(rg.lastCompactedSeq) || 0)),
    lastCompactedAt: Math.max(0, Number(rg.lastCompactedAt) || 0),
    lastColdCompactAt: Math.max(0, Number(rg.lastColdCompactAt) || 0),
    lastSubagentRetireAt: Math.max(0, Number(rg.lastSubagentRetireAt) || 0),
    compactRejectedAt: Math.max(0, Number(rg.compactRejectedAt) || 0),
    lastDowngradedAt: Math.max(0, Number(rg.lastDowngradedAt) || 0),
    autoCompactCount: Math.max(0, Math.round(Number(rg.autoCompactCount) || 0)),
    pendingSmartCompact: rg.pendingSmartCompact && typeof rg.pendingSmartCompact === 'object'
      ? {
          at: Number(rg.pendingSmartCompact.at) || Date.now(),
          reason: clamp(rg.pendingSmartCompact.reason || '', 240),
          by: clamp(rg.pendingSmartCompact.by || 'lead', 40),
        }
      : null,
    interventionTurns: Math.max(0, Math.round(Number(rg.interventionTurns) || 0)),
    lastDigestHash: String(rg.lastDigestHash || ''),
    unchangedCount: Math.max(0, Math.round(Number(rg.unchangedCount) || 0)),
    cooldownUntil: Math.max(0, Number(rg.cooldownUntil) || 0),
    circuitBroken: Boolean(rg.circuitBroken),
    circuitReason: String(rg.circuitReason || ''),
    hazardAlert: rg.hazardAlert && typeof rg.hazardAlert === 'object' && (rg.hazardAlert.reason || rg.hazardAlert.title)
      ? {
          id: String(rg.hazardAlert.id || ''),
          category: clamp(rg.hazardAlert.category || 'irreversible_risk', 40),
          title: clamp(rg.hazardAlert.title || '强介入安全煞停', 120),
          reason: cleanMultiline(rg.hazardAlert.reason || '', 600),
          objective: clamp(rg.hazardAlert.objective || '', 300),
          at: Math.max(0, Number(rg.hazardAlert.at) || 0),
        }
      : null,
    lastGoalAchievedSig: String(rg.lastGoalAchievedSig || ''),
    autoPilotStartedAt: Math.max(0, Number(rg.autoPilotStartedAt) || 0),
    autoPilotHadTurn: Boolean(rg.autoPilotHadTurn),
    managedStartedAt: Math.max(0, Number(rg.managedStartedAt) || Number(rg.autoPilotStartedAt) || 0),
    lastActivityAt: Math.max(0, Number(rg.lastActivityAt) || 0),
    lastDreamRoamAt: Math.max(0, Number(rg.lastDreamRoamAt) || 0),
    lastAutoArchiveOrgAt: Math.max(0, Number(rg.lastAutoArchiveOrgAt) || 0),
    peerDropState: rg.peerDropState && typeof rg.peerDropState === 'object' && Number(rg.peerDropState.at) > 0
      ? {
          at: Math.max(0, Number(rg.peerDropState.at) || 0),
          reason: clamp(rg.peerDropState.reason || '', 180),
          trigger: clamp(rg.peerDropState.trigger || '', 60),
          skipped: clamp(rg.peerDropState.skipped || '', 60),
        }
      : null,
  }
  base.chiefRiskAck = normalizeChiefRiskAck(src.chiefRiskAck)
  base.pendingApprovals = (Array.isArray(src.pendingApprovals) ? src.pendingApprovals : [])
    .map(normalizePendingApproval)
    .filter(Boolean)
    .slice(-APPROVALS_CAP)
  base.pendingElevation = normalizePendingElevation(src.pendingElevation)
  const rawLedgerSrc = Array.isArray(src.taskLedger) && src.taskLedger.length > 0
    ? src.taskLedger
    : (Array.isArray(src.resumeTasks) ? src.resumeTasks : [])
  const normalizedLedger = rawLedgerSrc
    .map(normalizeTaskLedgerEntry)
    .filter(Boolean)
    .slice(-TASK_LEDGER_CAP)
  base.taskLedger = normalizedLedger
  base.resumeTasks = normalizedLedger
  base.auditLog = (Array.isArray(src.auditLog) ? src.auditLog : [])
    .map(normalizeAuditEntry)
    .filter(Boolean)
    .slice(-AUDIT_LOG_CAP)
  const ackOk = hasValidChiefRiskAck(base)
  if (src.config && typeof src.config === 'object') {
    const validPaces = ['manual', 'smart', 'auto', 'stopped']
    const pm = validPaces.includes(src.config.paceMode) ? src.config.paceMode : undefined
    const rawStopped = typeof src.config.stopped === 'boolean' ? src.config.stopped : (pm === 'stopped')
    const rm = normalizeRunMode(src.config.runMode, { ...src.config, stopped: rawStopped, paceMode: pm })
    const rawPerm = typeof src.config.permissionMode === 'string'
      ? normalizePermissionMode(src.config.permissionMode, { requireAck: true, hasChiefRiskAck: ackOk })
      : DEFAULT_CHIEF_PERMISSION_MODE
    const plugCheck = validatePolicyPluginList(src.config.policyPlugins)
    const policyPlugins = plugCheck.ok ? plugCheck.plugins : []
    const lockedModelEfforts = normalizeLockedModelEfforts(src.config.lockedModelEfforts)
    const managedIdleTimeoutMs = Number.isFinite(Number(src.config.managedIdleTimeoutMs)) && Number(src.config.managedIdleTimeoutMs) >= 50
      ? Math.min(2 * 60 * 60 * 1000, Math.round(Number(src.config.managedIdleTimeoutMs)))
      : DEFAULT_MANAGED_IDLE_TIMEOUT_MS
    base.config = {
      ...(typeof src.config.modelRef === 'string'
        ? {
            modelRef: src.config.modelRef.trim() === ADVISOR_MODEL_NONE ? '' : src.config.modelRef.trim(),
            ...(src.config.modelRef.trim() === ADVISOR_MODEL_NONE ? { advisorDisabled: true } : {}),
          }
        : {}),
      ...(typeof src.config.advisorDisabled === 'boolean' ? { advisorDisabled: src.config.advisorDisabled } : {}),
      ...(typeof src.config.advisorContextTier === 'string' ? { advisorContextTier: normalizeAdvisorContextTier(src.config.advisorContextTier) } : {}),
      ...(typeof src.config.advisorVision === 'boolean' ? { advisorVision: src.config.advisorVision } : {}),
      ...(typeof src.config.sessionEnabled === 'boolean' ? { sessionEnabled: src.config.sessionEnabled } : {}),
      permissionMode: rawPerm,
      runMode: rm,
      managedIdleTimeoutMs,
      ...(typeof src.config.notifyEnabled === 'boolean' ? { notifyEnabled: src.config.notifyEnabled } : {}),
      ...(typeof src.config.notifySound === 'boolean' ? { notifySound: src.config.notifySound } : {}),
      ...(typeof src.config.uiLang === 'string' ? { uiLang: normalizeUiLang(src.config.uiLang) } : {}),
      ...(src.config.managedBudgetMaxCalls !== undefined ? { managedBudgetMaxCalls: normalizeManagedBudgetCalls(src.config.managedBudgetMaxCalls) } : {}),
      ...(src.config.managedBudgetMaxTokens !== undefined ? { managedBudgetMaxTokens: normalizeManagedBudgetTokens(src.config.managedBudgetMaxTokens) } : {}),
      ...(typeof src.config.thinkingEffort === 'string' ? { thinkingEffort: normalizeThinkingEffort(src.config.thinkingEffort) } : {}),
      ...(typeof src.config.teamEffortMode === 'string' ? { teamEffortMode: normalizeTeamEffortMode(src.config.teamEffortMode) } : {}),
      ...(Object.keys(lockedModelEfforts).length ? { lockedModelEfforts } : {}),
      ...(typeof src.config.stopped === 'boolean' || pm === 'stopped' ? { stopped: rawStopped } : {}),
      ...(pm ? { paceMode: pm, autoPilot: !rawStopped && pm === 'auto', autoReview: !rawStopped && pm !== 'manual' } : {}),
      ...(policyPlugins.length > 0 ? { policyPlugins } : {}),
      ...(src.config.tacticalModes && typeof src.config.tacticalModes === 'object'
        ? { tacticalModes: normalizeTacticalModes(src.config.tacticalModes) }
        : {}),
    }
  }
  base.flippedPrecipitatedIds = Array.isArray(src.flippedPrecipitatedIds)
    ? [...new Set(src.flippedPrecipitatedIds.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 20)
    : []
  base.archivedSubagents = (Array.isArray(src.archivedSubagents) ? src.archivedSubagents : [])
    .map(normalizeArchivedSubagentEntry)
    .filter(Boolean)
    .slice(-40)
  base.subagentFinishedAt = normalizeSubagentFinishedAtMap(src.subagentFinishedAt)
  base.llmLedger = normalizeLlmLedger(src.llmLedger)
  base.alertEvents = (Array.isArray(src.alertEvents) ? src.alertEvents : [])
    .map(normalizeAlertEvent)
    .filter(Boolean)
    .slice(-ALERT_EVENTS_CAP)
  const rawHarnesses = Array.isArray(src.bubbleHarnesses) ? src.bubbleHarnesses : []
  const seenHarnesses = new Set()
  base.bubbleHarnesses = []
  for (const hItem of rawHarnesses) {
    const normH = normalizeBubbleHarness(hItem)
    if (!normH || seenHarnesses.has(normH.provider)) continue
    seenHarnesses.add(normH.provider)
    base.bubbleHarnesses.push(normH)
    if (base.bubbleHarnesses.length >= 12) break
  }
  const rawBl = src.bubbleLock && typeof src.bubbleLock === 'object' ? src.bubbleLock : {}
  base.bubbleLock = {
    manualLocked: Boolean(rawBl.manualLocked),
    lockedAt: Math.max(0, Number(rawBl.lockedAt) || 0),
    reason: clamp(rawBl.reason || '', 120),
  }
  return base
}


let missionRetiredChecker = null

export function registerMissionRetiredChecker(fn) {
  missionRetiredChecker = typeof fn === 'function' ? fn : null
}

let missionIdResolver = null

export function registerMissionIdResolver(fn) {
  missionIdResolver = typeof fn === 'function' ? fn : null
}

export function resolveMissionKey(rootId) {
  const key = String(rootId || 'global').trim() || 'global'
  if (key === 'global' || typeof missionIdResolver !== 'function') return key
  try {
    return String(missionIdResolver(key) || key).trim() || key
  } catch {
    return key
  }
}

export function isMissionRetiredSession(sessionId = '') {
  const sid = String(sessionId || '').trim()
  if (!sid || sid === 'global' || typeof missionRetiredChecker !== 'function') return false
  try {
    return Boolean(missionRetiredChecker(sid))
  } catch {
    return false
  }
}

export function isChiefSessionEnabled(state, sessionId = '') {
  const safeState = state && typeof state === 'object' ? state : {}
  const base = safeState.config && typeof safeState.config === 'object' ? safeState.config : {}
  const sid = String(sessionId || '').trim()
  if (!sid || sid === 'global') return Boolean(base.defaultAutoEnableSessions === true)
  if (typeof missionRetiredChecker === 'function' && missionRetiredChecker(sid)) return false
  const ws = safeState.workspaces && safeState.workspaces[sid] ? safeState.workspaces[sid] : null
  const wsCfg = ws && ws.config && typeof ws.config === 'object' ? ws.config : null
  if (wsCfg && typeof wsCfg.sessionEnabled === 'boolean') {
    return wsCfg.sessionEnabled
  }
  if (wsCfg) return true
  if (
    ws
    && (
      (Array.isArray(ws.chat) && ws.chat.length > 0)
      || (Array.isArray(ws.facts) && ws.facts.length > 0)
      || (Array.isArray(ws.mailbox) && ws.mailbox.length > 0)
      || (Array.isArray(ws.bubbleHarnesses) && ws.bubbleHarnesses.length > 0)
    )
  ) {
    return true
  }
  if (safeState.links && typeof safeState.links === 'object') {
    if (Array.isArray(safeState.links[sid]) && safeState.links[sid].length > 0) return true
    for (const arr of Object.values(safeState.links)) {
      if (Array.isArray(arr) && arr.includes(sid)) return true
    }
  }
  return Boolean(base.defaultAutoEnableSessions === true)
}

/** Resolve effective Chief config for a specific root session (isolates `intervention` and `permissionMode` per session). */
export function resolveWorkspaceConfig(state, sessionId = '') {
  const safeState = state && typeof state === 'object' ? state : {}
  const base = safeState.config && typeof safeState.config === 'object' ? safeState.config : {}
  const baseTactical = normalizeTacticalModes(base.tacticalModes)
  const sid = String(sessionId || '').trim()
  const ws = sid && safeState.workspaces && safeState.workspaces[sid] ? safeState.workspaces[sid] : null
  const wsCfg = ws && ws.config && typeof ws.config === 'object' ? ws.config : null
  const validPaces = ['manual', 'smart', 'auto', 'stopped']
  const basePaceSafe = validPaces.includes(base.paceMode) && !(sid && base.paceMode === 'auto')
    ? base.paceMode
    : 'manual'
  const rawPaceMode = wsCfg && validPaces.includes(wsCfg.paceMode)
    ? wsCfg.paceMode
    : basePaceSafe
  const explicitStopped = wsCfg && typeof wsCfg.stopped === 'boolean'
    ? wsCfg.stopped
    : (typeof base.stopped === 'boolean' ? base.stopped : false)
  const stopped = rawPaceMode === 'stopped' || explicitStopped
  const paceMode = stopped ? 'stopped' : rawPaceMode
  const advisorEnabled = base.advisorEnabled !== false
  const advisorDefaultModelRef = typeof base.advisorDefaultModelRef === 'string' ? base.advisorDefaultModelRef.trim() : ''
  const rawWsModelRef = wsCfg && typeof wsCfg.modelRef === 'string' ? wsCfg.modelRef.trim() : undefined
  const advisorDisabled = Boolean(wsCfg && (wsCfg.advisorDisabled === true || rawWsModelRef === ADVISOR_MODEL_NONE))
  const advisorEffectiveEnabled = Boolean(advisorEnabled && !advisorDisabled)
  const advisorContextTier = normalizeAdvisorContextTier((wsCfg && wsCfg.advisorContextTier) || base.advisorContextTier)
  const advisorVision = typeof (wsCfg && wsCfg.advisorVision) === 'boolean'
    ? wsCfg.advisorVision
    : (base.advisorVision !== false)
  const modelRef = rawWsModelRef !== undefined
    ? (rawWsModelRef === ADVISOR_MODEL_NONE ? '' : rawWsModelRef)
    : (advisorDefaultModelRef || (typeof base.modelRef === 'string' ? base.modelRef.trim() : ''))
  const globalSafetyGuardEnabled = baseTactical.safetyGuardEnabled !== false
  const sessionSafetyGuardEnabled = !(wsCfg && wsCfg.tacticalModes && wsCfg.tacticalModes.safetyGuardEnabled === false)
  const mergedTactical = wsCfg && wsCfg.tacticalModes
    ? normalizeTacticalModes({ ...baseTactical, ...wsCfg.tacticalModes })
    : { ...baseTactical, ...(sid ? { intervention: false } : {}) }
  mergedTactical.safetyGuardEnabled = globalSafetyGuardEnabled && sessionSafetyGuardEnabled
  const ackOk = hasValidChiefRiskAck(ws)
  const rawPerm = (wsCfg && typeof wsCfg.permissionMode === 'string')
    ? wsCfg.permissionMode
    : DEFAULT_CHIEF_PERMISSION_MODE
  const globalPlugCheck = validatePolicyPluginList(base.policyPlugins)
  const wsPlugCheck = validatePolicyPluginList(wsCfg && wsCfg.policyPlugins)
  const policyPlugins = [
    ...(globalPlugCheck.ok ? globalPlugCheck.plugins : []),
    ...(wsPlugCheck.ok ? wsPlugCheck.plugins : []),
  ]
  const resolvedRoleCaps = resolveRoleCapabilities(rawPerm, {
    hasChiefRiskAck: ackOk,
    policyPlugins,
  })
  const permissionMode = resolvedRoleCaps.role
  const chiefRiskVerified = permissionMode === 'chief' ? ackOk : false
  const runMode = stopped
    ? 'off'
    : (wsCfg && typeof wsCfg.runMode === 'string' && CHIEF_RUN_MODES.includes(wsCfg.runMode)
        ? wsCfg.runMode
        : normalizeRunMode(undefined, { stopped, paceMode, autoPilot: paceMode === 'auto' }))
  const thinkingEffort = normalizeThinkingEffort(
    (wsCfg && typeof wsCfg.thinkingEffort === 'string' && wsCfg.thinkingEffort)
      || (typeof base.thinkingEffort === 'string' && base.thinkingEffort)
      || 'auto',
  )
  const teamEffortMode = normalizeTeamEffortMode(
    (wsCfg && typeof wsCfg.teamEffortMode === 'string' && wsCfg.teamEffortMode)
      || (typeof base.teamEffortMode === 'string' && base.teamEffortMode)
      || 'auto',
  )
  const lockedModelEfforts = normalizeLockedModelEfforts(wsCfg && wsCfg.lockedModelEfforts)
  const managedIdleTimeoutMs = wsCfg && Number.isFinite(Number(wsCfg.managedIdleTimeoutMs)) && Number(wsCfg.managedIdleTimeoutMs) >= 50
    ? Math.min(2 * 60 * 60 * 1000, Math.round(Number(wsCfg.managedIdleTimeoutMs)))
    : (Number.isFinite(Number(base.managedIdleTimeoutMs)) && Number(base.managedIdleTimeoutMs) >= 50
        ? Math.min(2 * 60 * 60 * 1000, Math.round(Number(base.managedIdleTimeoutMs)))
        : DEFAULT_MANAGED_IDLE_TIMEOUT_MS)
  const notifyEnabled = typeof (wsCfg && wsCfg.notifyEnabled) === 'boolean'
    ? wsCfg.notifyEnabled
    : (typeof base.notifyEnabled === 'boolean' ? base.notifyEnabled : true)
  const notifySound = typeof (wsCfg && wsCfg.notifySound) === 'boolean'
    ? wsCfg.notifySound
    : (typeof base.notifySound === 'boolean' ? base.notifySound : false)
  const uiLang = normalizeUiLang(
    (wsCfg && typeof wsCfg.uiLang === 'string' && wsCfg.uiLang)
      || (typeof base.uiLang === 'string' && base.uiLang)
      || 'auto',
  )
  const managedBudgetMaxCalls = (wsCfg && wsCfg.managedBudgetMaxCalls !== undefined)
    ? normalizeManagedBudgetCalls(wsCfg.managedBudgetMaxCalls)
    : (base.managedBudgetMaxCalls !== undefined
        ? normalizeManagedBudgetCalls(base.managedBudgetMaxCalls)
        : DEFAULT_MANAGED_BUDGET_MAX_CALLS)
  const managedBudgetMaxTokens = (wsCfg && wsCfg.managedBudgetMaxTokens !== undefined)
    ? normalizeManagedBudgetTokens(wsCfg.managedBudgetMaxTokens)
    : (base.managedBudgetMaxTokens !== undefined
        ? normalizeManagedBudgetTokens(base.managedBudgetMaxTokens)
        : DEFAULT_MANAGED_BUDGET_MAX_TOKENS)
  return {
    modelRef,
    advisorEnabled,
    advisorDefaultModelRef,
    advisorDisabled,
    advisorEffectiveEnabled,
    advisorContextTier,
    advisorVision,
    chiefName: normalizeChiefName(base.chiefName),
    chatterMode: normalizeChatterMode((wsCfg && wsCfg.chatterMode) || base.chatterMode),
    sessionEnabled: isChiefSessionEnabled(safeState, sid),
    defaultAutoEnableSessions: Boolean(base.defaultAutoEnableSessions === true),
    paceMode,
    runMode,
    managedIdleTimeoutMs,
    notifyEnabled,
    notifySound,
    uiLang,
    uiSkin: normalizeUiSkinPref(base.uiSkin),
    customSkin: normalizeServerCustomSkin(base.customSkin),
    managedBudgetMaxCalls,
    managedBudgetMaxTokens,
    thinkingEffort,
    teamEffortMode,
    lockedModelEfforts,
    stopped,
    permissionMode,
    capabilities: resolvedRoleCaps.capabilities,
    policyPlugins,
    chiefRiskVerified,
    autoPilot: !stopped && runMode === 'managed',
    autoReview: !stopped && runMode === 'managed',
    globalSafetyGuardEnabled,
    sessionSafetyGuardEnabled,
    externalMemory: normalizeExternalMemoryConfig(base.externalMemory),
    tts: normalizeTtsConfig(base.tts),
    stt: normalizeSttConfig(base.stt),
    remotePager: normalizePagerConfig(base.remotePager),
    extensions: normalizeExtensionsConfig(base.extensions),
    tacticalModes: mergedTactical,
  }
}

export const DEFAULT_TACTICAL_MODES = {
  intervention: false,
  autoCompact: false,
  smartCompact: false,
  compactThresholdMode: 'pct',
  compactThresholdPct: 80,
  compactThresholdTokens: 64_000,
  compactThresholdInput: '64K',
  strictVerify: false,
  redlineSentinel: false,
  conciseBrief: false,
  safetyGuardEnabled: true,
  maxInterventionTurns: 10,
  coldResumeEnabled: true,
  coldResumeAutoSilent: false,
  coldCacheTtlMin: 60,
  coldResumeMinTokens: 60_000,
  subagentAutoRetireEnabled: true,
  subagentRetireAfterMin: 30,
}

export function normalizeTacticalModes(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const pct = Math.round(Number(src.compactThresholdPct) || DEFAULT_TACTICAL_MODES.compactThresholdPct)
  const mode = src.compactThresholdMode === 'tokens' ? 'tokens' : 'pct'
  const rawTokens = Math.round(Number(src.compactThresholdTokens) || DEFAULT_TACTICAL_MODES.compactThresholdTokens)
  const compactThresholdTokens = Math.max(COMPACT_TOKEN_HARD_MIN, rawTokens)
  const compactThresholdInput = typeof src.compactThresholdInput === 'string' && src.compactThresholdInput.trim()
    ? src.compactThresholdInput.trim()
    : formatCompactTokenShort(compactThresholdTokens)
  const rawTurns = src.maxInterventionTurns
  const isZeroTurns = rawTurns === 0 || rawTurns === '0'
  const parsedTurns = isZeroTurns
    ? 0
    : Math.min(30, Math.max(1, Math.round(Number(rawTurns) || DEFAULT_TACTICAL_MODES.maxInterventionTurns)))
  const coldCacheTtlMin = Math.min(720, Math.max(5, Math.round(Number(src.coldCacheTtlMin) || DEFAULT_TACTICAL_MODES.coldCacheTtlMin)))
  const coldResumeMinTokens = Math.min(500_000, Math.max(20_000, Math.round(Number(src.coldResumeMinTokens) || DEFAULT_TACTICAL_MODES.coldResumeMinTokens)))
  const subagentRetireAfterMin = Math.min(1440, Math.max(5, Math.round(Number(src.subagentRetireAfterMin) || DEFAULT_TACTICAL_MODES.subagentRetireAfterMin)))
  return {
    intervention: Boolean(src.intervention),
    autoCompact: Boolean(src.autoCompact),
    smartCompact: Boolean(src.smartCompact),
    compactThresholdMode: mode,
    compactThresholdPct: Math.min(COMPACT_THRESHOLD_MAX_PCT, Math.max(COMPACT_THRESHOLD_MIN_PCT, pct)),
    compactThresholdTokens,
    compactThresholdInput,
    strictVerify: Boolean(src.strictVerify),
    redlineSentinel: Boolean(src.redlineSentinel),
    conciseBrief: Boolean(src.conciseBrief),
    safetyGuardEnabled: src.safetyGuardEnabled !== false,
    maxInterventionTurns: parsedTurns,
    coldResumeEnabled: src.coldResumeEnabled !== false,
    coldResumeAutoSilent: Boolean(src.coldResumeAutoSilent),
    coldCacheTtlMin,
    coldResumeMinTokens,
    subagentAutoRetireEnabled: src.subagentAutoRetireEnabled !== false,
    subagentRetireAfterMin,
  }
}

export const TEAM_MEMBER_EFFORTS = ['off', 'low', 'medium', 'high', 'xhigh']

export function normalizeTeamMember(raw) {
  const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || /^(lead|agent|operator|user|human|chief)$|^session-/.test(name) || name.endsWith('-')) return null
  return {
    name,
    role: clamp(raw.role, 80),
    prompt: cleanMultiline(raw.prompt, 4000),
    provider: clamp(raw.provider, 80) || 'spawn',
    preset: clamp(raw.preset, 80),
    effort: TEAM_MEMBER_EFFORTS.includes(raw.effort) ? raw.effort : '',
  }
}

const DEFAULT_TEAM_MEMBERS = [
  { name: 'researcher', role: '研究员', prompt: '调查任务范围内的资料与现状，区分事实、推断和未知项，并附上可复核的来源。' },
  { name: 'engineer', role: '工程师', prompt: '按任务范围实现改动，沿用项目约定，验证结果并汇报改动和测试。' },
  { name: 'reviewer', role: '审查员', prompt: '独立核对交付物与验收条件，按严重程度报告可复核的问题和未验证项。' },
  { name: 'qa', role: '测试员', prompt: '依据验收条件执行验证，记录步骤、结果、失败证据及未覆盖范围。' },
]

// ---------------------------------------------------------------------------
// Team stores: GLOBAL preset/category/member libraries (instance-wide, shared
// across every DSH workspace) plus PER-SESSION formation (the dynamic/fixed
// roster choice). Historically these lived per workspace scope
// (config.teamPresetLibraries[scope] etc.); resolveGlobalTeamStores() migrates
// those legacy per-scope maps into one global set the first time it runs, then
// reads the already-globalized keys on every later call (idempotent).
// ---------------------------------------------------------------------------

/** Content-equality for presets, ignoring id/revision/builtin bookkeeping. */
/** Content fingerprint over the semantic (non-id) fields of a normalized preset. */
function presetFingerprint(p) {
  return p ? JSON.stringify({
    name: p.name, description: p.description, category: p.category,
    metadata: p.metadata, officialSkills: p.officialSkills,
    captain: p.captain, members: p.members,
  }) : 'null'
}

function samePresetData(a, b) {
  return presetFingerprint(a) === presetFingerprint(b)
}

/** The shipped seed for `id` normalized the same way a stored row is, so the
 * pristine-vs-custom comparison is apples-to-apples (raw seed metadata differs). */
function normalizedBuiltinSeed(id) {
  const raw = builtinTeamPresetSeed(id)
  return raw ? (normalizeTeamPreset(raw) || null) : null
}

/** Build a valid id of length <= maxLen by trimming the stem before a "-k" suffix. */
function truncSuffix(base, used, maxLen, startK = 2) {
  const b = String(base || '')
  let k = startK
  while (true) {
    const suf = '-' + k
    const stem = b.slice(0, Math.max(0, maxLen - suf.length)).replace(/-+$/, '')
    let cand = stem + suf
    if (!/^[a-z0-9]/i.test(cand)) cand = 'x' + cand
    if (!used.has(cand) && cand.length <= maxLen) return cand
    k += 1
  }
}

/**
 * Merge every legacy per-scope preset library into one, resolving id clashes.
 * `catRemap` (from mergeCategories) is applied to each preset's category BEFORE
 * fingerprinting, so the content fingerprint reflects the final category id.
 *
 * Migration rules:
 *  - SAME (post-remap) content -> ONE canonical row, even across DIFFERENT ids.
 *    The old id in each scope is recorded as an alias in `remap`
 *    (`remap[`${scope}\u0000${oldId}`] = canonicalId`) so legacy archives can be
 *    rewritten. Only migration does this; builtin identity is NOT merged with an
 *    ordinary (non-builtin) mirror even when content matches.
 *  - SAME id + DIFFERENT content -> keep BOTH; the later one gets a fresh id. All
 *    source ids are pre-reserved so a rename never collides with another source
 *    id (preserving an initial id that legitimately keeps a distinct same-name
 *    content).
 *  - Builtin override -> customized variant wins; pristine duplicate dropped;
 *    two distinct customizations of one builtin -> both kept (2nd becomes custom).
 * Returns { rows, remap }.
 */
function mergePresetLibraries(map, catRemap) {
  const out = []
  const byId = new Map()
  const remap = new Map()
  const variants = new Map() // builtin origId -> [canonicalId, ...]
  const contentCanon = new Map() // fingerprint -> canonical preset (non-builtin only)

  const scopes = Object.keys(map && typeof map === 'object' ? map : {}).filter(s => Array.isArray(map[s])).sort()

  // Pre-occupy every genuine source id so truncSuffix renaming never steals one.
  const reserved = new Set()
  for (const scope of scopes) {
    for (const raw of map[scope]) {
      const np = normalizeTeamPreset(raw)
      if (np && np.id) reserved.add(np.id)
    }
  }
  const usedAll = () => new Set([...byId.keys(), ...reserved])

  const pick = (origId, p) => {
    const seedRaw = builtinTeamPresetSeed(origId)
    if (!seedRaw) {
      // Non-builtin: dedupe across ids purely by post-remap content.
      const fp = presetFingerprint(p)
      const canon = contentCanon.get(fp)
      if (canon) return canon
      let id = origId
      if (byId.has(id)) id = truncSuffix(origId, usedAll(), 64, 2)
      p.id = id; byId.set(id, p); out.push(p); contentCanon.set(fp, p); return p
    }
    // Builtin identity: never merged with ordinary mirrors; resolve per id.
    // Compare against the NORMALIZED seed: a materialised pristine row has been
    // through normalizeTeamPreset, so a raw seed would mis-compare its metadata.
    const seed = normalizedBuiltinSeed(origId)
    const ids = variants.get(origId) || []
    for (const id of ids) { if (samePresetData(byId.get(id), p)) return byId.get(id) }
    if (ids.length === 0) {
      let id = origId
      if (byId.has(id)) id = truncSuffix(origId, usedAll(), 64, 2)
      p.id = id; byId.set(id, p); out.push(p); variants.set(origId, [id]); return p
    }
    const canonId = ids[0]
    const canon = byId.get(canonId)
    if (canon && samePresetData(canon, seed) && !samePresetData(p, seed)) {
      p.id = canonId
      const idx = out.indexOf(canon)
      if (idx >= 0) out[idx] = p
      byId.set(canonId, p)
      return p
    }
    if (samePresetData(p, seed)) return canon // pristine dup of a customized builtin
    p.builtin = false // second distinct customization -> keep as a custom preset
    const id = truncSuffix(origId, usedAll(), 64, 2)
    p.id = id; byId.set(id, p); out.push(p); ids.push(id); variants.set(origId, ids); return p
  }

  for (const scope of scopes) {
    for (const raw of map[scope]) {
      const p = normalizeTeamPreset(raw)
      if (!p) continue
      // Rewrite the category reference to this scope's canonical category id
      // BEFORE dedup so per-scope category identity survives.
      if (catRemap && catRemap.size) {
        const key = `${scope}\u0000${p.category || ''}`
        const next = catRemap.get(key)
        if (next) p.category = next
      }
      const origId = p.id
      const stored = pick(origId, p)
      if (stored.id !== origId) remap.set(`${scope}\u0000${origId}`, stored.id)
    }
  }
  return { rows: out, remap }
}

/**
 * Global suppressed builtin ids = UNION of every scope's explicit delete
 * markers, MINUS any id that some scope carries as a customized builtin
 * override (customization always wins and must stay visible).
 *
 * Consequence (lead ruling): an auto-generated PRISTINE seed row in another
 * scope does NOT resurrect a deleted builtin (order of seed materialization is
 * irrelevant), while a real customized override of that builtin is kept visible
 * rather than silently merged away. A record that exists only in a suppression
 * map with no source keeps its deletion.
 */
function mergeSuppressed(librariesMap, suppressedMap, mergedPresets) {
  const supCast = suppressedMap && typeof suppressedMap === 'object' ? suppressedMap : {}
  const union = new Set()
  for (const scope of Object.keys(supCast)) {
    if (!Array.isArray(supCast[scope])) continue
    for (const id of supCast[scope]) { const s = String(id || '').trim(); if (s) union.add(s) }
  }
  if (!union.size) return []
  // Ids that a scope customized (kept as a real override) must stay visible.
  // Compare against the NORMALIZED seed so an auto-generated pristine row (which
  // has been through normalizeTeamPreset) is recognized as pristine, not custom.
  const customized = new Set()
  for (const p of (Array.isArray(mergedPresets) ? mergedPresets : [])) {
    if (!p || !p.id) continue
    const seedNorm = normalizedBuiltinSeed(p.id)
    if (seedNorm && !samePresetData(p, seedNorm)) customized.add(p.id)
  }
  return [...union].filter(id => !customized.has(id))
}

/** Merge categories; same id + different name keeps BOTH (fresh id) and returns remap. */
function mergeCategories(map) {
  const out = []
  const byId = new Map()
  const remap = new Map()
  const variants = new Map() // origId -> [id, ...]
  const scopes = Object.keys(map && typeof map === 'object' ? map : {}).sort()
  for (const scope of scopes) {
    if (!Array.isArray(map[scope])) continue
    for (const raw of map[scope]) {
      const c = normalizePresetCategory(raw)
      if (!c || c.id === 'plugin') continue
      const origId = c.id
      const ids = variants.get(origId) || []
      const dup = ids.find(id => byId.get(id) && byId.get(id).name === c.name)
      if (dup) { remap.set(`${scope}\u0000${origId}`, dup); continue }
      let id = origId
      if (byId.has(id)) id = truncSuffix(origId, new Set(byId.keys()), 64, 2)
      c.id = id; byId.set(id, c); out.push(c); ids.push(id); variants.set(origId, ids)
      if (id !== origId) remap.set(`${scope}\u0000${origId}`, id)
    }
  }
  return { rows: out, remap }
}

function sameMember(a, b) {
  return a.role === b.role && a.prompt === b.prompt && a.provider === b.provider
    && a.preset === b.preset && a.effort === b.effort
}

/**
 * Merge member libraries; identical templates (same original name + same body)
 * collapse into ONE regardless of scope order. Same name + DIFFERENT template
 * keeps BOTH under a unique name. Content dedup is checked against EVERY row
 * that shared the original name, so renamed variants never resurrect duplicates.
 */
function mergeMemberLibraries(map) {
  const out = []
  const usedNames = new Set()
  const variants = new Map() // origName -> [memberObject, ...]
  const scopes = Object.keys(map && typeof map === 'object' ? map : {}).sort()
  for (const scope of scopes) {
    if (!Array.isArray(map[scope])) continue
    for (const raw of map[scope]) {
      const m = normalizeTeamMember(raw)
      if (!m) continue
      const orig = m.name
      const group = variants.get(orig) || []
      if (group.some(x => sameMember(x, m))) continue // identical template already merged
      let name = orig
      let k = 2
      while (usedNames.has(name)) {
        const suf = '-' + k
        name = orig.slice(0, Math.max(1, 32 - suf.length)).replace(/-+$/, '') + suf
        k += 1
      }
      m.name = name
      usedNames.add(name)
      out.push(m)
      group.push(m)
      variants.set(orig, group)
    }
  }
  return out
}

function maxRevision(map) {
  let max = 0
  for (const value of Object.values(map && typeof map === 'object' ? map : {})) {
    const n = Number(value)
    if (Number.isFinite(n) && n > max) max = Math.trunc(n)
  }
  return max
}

/** Preserve a legacy formation record verbatim (no activation, no downgrade). */
function preserveFormation(row) {
  const src = row && typeof row === 'object' ? row : {}
  const mode = src.mode === 'fixed' ? 'fixed' : 'dynamic'
  return { mode, presetId: mode === 'fixed' && typeof src.presetId === 'string' ? src.presetId : '' }
}

/**
 * Resolve the instance-wide team stores from a (possibly legacy) config.
 * New global keys win when present; otherwise the legacy per-scope maps are
 * merged. This makes the migration run exactly once and never re-derive from
 * stale per-scope maps after a delete.
 */
function resolveGlobalTeamStores(cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {}
  // Categories first: their per-scope id remap must be applied to presets before
  // preset dedup, so one preset referenced from two scopes under different cat
  // names keeps both category references instead of collapsing.
  let categories
  let catRemap = new Map()
  if (Array.isArray(c.teamPresetCategoriesGlobal)) {
    categories = [...new Map(c.teamPresetCategoriesGlobal.map(normalizePresetCategory).filter(Boolean).map(r => [r.id, r])).values()].filter(r => r.id !== 'plugin')
  } else {
    const mc = mergeCategories(c.teamPresetCategories)
    categories = mc.rows
    catRemap = mc.remap
  }
  let presets
  let remap = new Map()
  if (Array.isArray(c.teamPresetLibrary)) {
    presets = [...new Map(c.teamPresetLibrary.map(normalizeTeamPreset).filter(Boolean).map(p => [p.id, p])).values()]
  } else {
    const merged = mergePresetLibraries(c.teamPresetLibraries, catRemap)
    presets = merged.rows
    remap = merged.remap
  }
  const suppressed = Array.isArray(c.teamPresetSuppressedGlobal)
    ? [...new Set(c.teamPresetSuppressedGlobal.map(id => String(id || '').trim()).filter(Boolean))]
    : mergeSuppressed(c.teamPresetLibraries, c.teamPresetSuppressed, presets)
  // Drop materialised PRISTINE seed rows whose id stays suppressed (seedBuiltinPresets
  // only prevents re-seeding, it does not remove an already-merged pristine row).
  // Customised overrides are never in `suppressed`, so they survive here.
  if (suppressed.length) presets = presets.filter(p => !suppressed.includes(p.id))
  const revision = Number.isFinite(Number(c.teamPresetRevision))
    ? Math.max(0, Math.trunc(Number(c.teamPresetRevision)))
    : maxRevision(c.teamPresetRevisions)
  let members
  let membersInitialized
  if (Array.isArray(c.teamMemberLibrary)) {
    // Presence of the global key means "explicitly configured" — an empty array
    // is a real emptied library (must stay empty), not "fall back to defaults".
    members = [...new Map(c.teamMemberLibrary.map(normalizeTeamMember).filter(Boolean).map(r => [r.name, r])).values()]
    membersInitialized = true
  } else {
    members = mergeMemberLibraries(c.teamMemberLibraries)
    membersInitialized = Object.values(c.teamMemberLibraries || {}).some(Array.isArray)
  }
  return { presets, suppressed, categories, revision, members, remap, membersInitialized }
}

/**
 * Global (instance-wide) presets with shipped seeds appended when missing.
 * On an already-normalized state the global key is authoritative, so we read it
 * directly instead of re-running the (O(n)) legacy merge over every preset.
 */
export function getGlobalTeamPresets(state) {
  const cfg = state && state.config ? state.config : {}
  if (Array.isArray(cfg.teamPresetLibrary)) {
    const suppressed = Array.isArray(cfg.teamPresetSuppressedGlobal) ? cfg.teamPresetSuppressedGlobal : []
    const rows = cfg.teamPresetLibrary.map(normalizeTeamPreset).filter(Boolean)
      .filter(p => !suppressed.includes(p.id))
    return seedBuiltinPresets(rows, suppressed)
  }
  const stores = resolveGlobalTeamStores(cfg)
  return seedBuiltinPresets(stores.presets, stores.suppressed)
}

export function getGlobalTeamCategories(state) {
  const cfg = state && state.config ? state.config : {}
  const defaults = [{ id: 'plugin', name: '插件内置', builtin: true }]
  if (Array.isArray(cfg.teamPresetCategoriesGlobal)) {
    return [...defaults, ...cfg.teamPresetCategoriesGlobal.map(normalizePresetCategory).filter(Boolean).filter(row => row.id !== 'plugin')]
  }
  const stores = resolveGlobalTeamStores(cfg)
  return [...defaults, ...stores.categories.filter(row => row && row.id !== 'plugin')]
}

export function getGlobalTeamPresetRevision(state) {
  const cfg = state && state.config ? state.config : {}
  if (Number.isFinite(Number(cfg.teamPresetRevision))) return Math.max(0, Math.trunc(Number(cfg.teamPresetRevision)))
  return resolveGlobalTeamStores(cfg).revision
}

export function getGlobalTeamMembers(state) {
  const cfg = state && state.config ? state.config : {}
  // Direct read of the normalized global key: an empty array is a real emptied
  // library (respect []), distinct from "never configured" which falls through.
  if (Array.isArray(cfg.teamMemberLibrary)) {
    return [...new Map(cfg.teamMemberLibrary.map(normalizeTeamMember).filter(Boolean).map(r => [r.name, r])).values()]
  }
  const stores = resolveGlobalTeamStores(cfg)
  return stores.membersInitialized ? stores.members : DEFAULT_TEAM_MEMBERS.map(normalizeTeamMember)
}

/** Per-session formation { mode, presetId }; fixed downgrades if preset is gone. */
export function getSessionTeamFormation(state, sessionId) {
  const cfg = state && state.config ? state.config : {}
  const sid = String(sessionId || '').trim()
  const stored = sid && cfg.teamFormationsBySession && cfg.teamFormationsBySession[sid] ? cfg.teamFormationsBySession[sid] : null
  return normalizeTeamFormation(stored, getGlobalTeamPresets(state))
}

// Backward-compatible name kept for callers that still import it: the "scope"
// argument is ignored and the instance-global member library is returned.
export function getTeamMembers(state, _owner) { return getGlobalTeamMembers(state) }

export function normalizeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const cfg = src.config && typeof src.config === 'object' ? src.config : {}
  const links = {}
  if (src.links && typeof src.links === 'object') {
    for (const [k, list] of Object.entries(src.links)) {
      if (!k || !Array.isArray(list)) continue
      const clean = [...new Set(list.map(v => String(v || '').trim()).filter(v => v && v !== k))]
      if (clean.length) links[k] = clean
    }
  }
  const workspaces = {}
  if (src.workspaces && typeof src.workspaces === 'object') {
    for (const [k, ws] of Object.entries(src.workspaces)) {
      if (!k) continue
      workspaces[k] = normalizeWorkspace(ws)
    }
  }
  const validPaces = ['manual', 'smart', 'auto', 'stopped']
  // Default to 'manual' (human-paced, zero background token burn) unless explicitly set to smart/auto
  const rawPace = validPaces.includes(cfg.paceMode) ? cfg.paceMode : 'manual'
  const stopped = rawPace === 'stopped' || Boolean(cfg.stopped)
  const paceMode = stopped ? 'stopped' : rawPace
  const globalPlugRes = validatePolicyPluginList(cfg.policyPlugins)
  // --- Team stores migration: global libraries + per-session formation ---
  const teamStores = resolveGlobalTeamStores(cfg)
  const teamPresetsSeeded = seedBuiltinPresets(teamStores.presets, teamStores.suppressed)
  const rawBySession = cfg.teamFormationsBySession && typeof cfg.teamFormationsBySession === 'object' ? cfg.teamFormationsBySession : {}
  const teamFormationsBySession = Object.fromEntries(Object.entries(rawBySession)
    .filter(([sid, row]) => sid && row && typeof row === 'object')
    .map(([sid, row]) => [sid, normalizeTeamFormation(row, teamPresetsSeeded)]))
  const legacyFormationSrc = cfg.teamFormationsLegacy && typeof cfg.teamFormationsLegacy === 'object'
    ? cfg.teamFormationsLegacy
    : (cfg.teamFormations && typeof cfg.teamFormations === 'object' ? cfg.teamFormations : {})
  const teamFormationsLegacy = Object.fromEntries(Object.entries(legacyFormationSrc)
    .filter(([scope, row]) => scope && row && typeof row === 'object')
    .map(([scope, row]) => {
      const kept = preserveFormation(row)
      // Rewrite a remapped presetId (same id, different data across scopes).
      const mapped = teamStores.remap.get(`${scope}\u0000${kept.presetId}`)
      return [scope, mapped ? { ...kept, presetId: mapped } : kept]
    }))
  // Inert, read-back snapshot of the legacy per-scope stores (kept once). It
  // also records migration conflict decisions (id remaps, suppression choices)
  // so a later reader can audit what was collapsed/kept without the old maps.
  const legacySnapshot = (cfg.teamStoresLegacySnapshot && typeof cfg.teamStoresLegacySnapshot === 'object')
    ? cfg.teamStoresLegacySnapshot
    : {
        teamPresetLibraries: cfg.teamPresetLibraries || {},
        teamPresetCategories: cfg.teamPresetCategories || {},
        teamPresetSuppressed: cfg.teamPresetSuppressed || {},
        teamPresetRevisions: cfg.teamPresetRevisions || {},
        teamMemberLibraries: cfg.teamMemberLibraries || {},
        teamFormations: cfg.teamFormations || {},
        migration: {
          presetIdRemap: Object.fromEntries(teamStores.remap),
          suppressedGlobal: teamStores.suppressed.slice(),
          suppressedPerSource: cfg.teamPresetSuppressed || {},
        },
      }
  return {
    version: STATE_VERSION,
    config: {
      modelRef: typeof cfg.modelRef === 'string' ? (cfg.modelRef.trim() === ADVISOR_MODEL_NONE ? '' : cfg.modelRef.trim()) : '',
      advisorEnabled: typeof cfg.advisorEnabled === 'boolean' ? cfg.advisorEnabled : true,
      advisorDefaultModelRef: typeof cfg.advisorDefaultModelRef === 'string' ? cfg.advisorDefaultModelRef.trim() : '',
      advisorContextTier: normalizeAdvisorContextTier(cfg.advisorContextTier),
      advisorVision: typeof cfg.advisorVision === 'boolean' ? cfg.advisorVision : true,
      chiefName: normalizeChiefName(cfg.chiefName),
      chatterMode: normalizeChatterMode(cfg.chatterMode),
      defaultAutoEnableSessions: Boolean(cfg.defaultAutoEnableSessions),
      paceMode,
      runMode: stopped ? 'off' : normalizeRunMode(cfg.runMode, { stopped, paceMode }),
      managedIdleTimeoutMs: Number.isFinite(Number(cfg.managedIdleTimeoutMs)) && Number(cfg.managedIdleTimeoutMs) >= 50
        ? Math.min(2 * 60 * 60 * 1000, Math.round(Number(cfg.managedIdleTimeoutMs)))
        : DEFAULT_MANAGED_IDLE_TIMEOUT_MS,
      notifyEnabled: typeof cfg.notifyEnabled === 'boolean' ? cfg.notifyEnabled : true,
      notifySound: typeof cfg.notifySound === 'boolean' ? cfg.notifySound : false,
      uiLang: normalizeUiLang(cfg.uiLang),
      uiSkin: normalizeUiSkinPref(cfg.uiSkin),
      customSkin: normalizeServerCustomSkin(cfg.customSkin),
      managedBudgetMaxCalls: normalizeManagedBudgetCalls(cfg.managedBudgetMaxCalls),
      managedBudgetMaxTokens: normalizeManagedBudgetTokens(cfg.managedBudgetMaxTokens),
      thinkingEffort: normalizeThinkingEffort(cfg.thinkingEffort),
      teamEffortMode: normalizeTeamEffortMode(cfg.teamEffortMode),
      ...(teamStores.membersInitialized
        ? { teamMemberLibrary: teamStores.members, teamMemberLibraryInitialized: true }
        : {}),
      teamPresetLibrary: teamPresetsSeeded,
      teamPresetCategoriesGlobal: teamStores.categories,
      teamPresetSuppressedGlobal: teamStores.suppressed,
      teamPresetRevision: teamStores.revision,
      teamFormationsBySession,
      teamFormationsLegacy,
      teamStoresLegacySnapshot: legacySnapshot,
      stopped,
      permissionMode: DEFAULT_CHIEF_PERMISSION_MODE,
      autoPilot: !stopped && paceMode === 'auto',
      autoReview: !stopped && paceMode !== 'manual',
      ...(globalPlugRes.ok && globalPlugRes.plugins.length > 0 ? { policyPlugins: globalPlugRes.plugins } : {}),
      externalMemory: normalizeExternalMemoryConfig(cfg.externalMemory),
      tts: normalizeTtsConfig(cfg.tts),
      stt: normalizeSttConfig(cfg.stt),
      remotePager: normalizePagerConfig(cfg.remotePager),
      extensions: normalizeExtensionsConfig(cfg.extensions),
      tacticalModes: normalizeTacticalModes(cfg.tacticalModes),
      ...(Array.isArray(cfg.guardWallPresetsSeededPaths)
        ? {
            guardWallPresetsSeededPaths: cfg.guardWallPresetsSeededPaths
              .map(s => String(s || '').trim())
              .filter(Boolean)
              .slice(-24),
          }
        : {}),
    },
    links,
    workspaces,
  }
}



export {
  DEFAULT_MANAGED_BUDGET_MAX_CALLS,
  DEFAULT_MANAGED_BUDGET_MAX_TOKENS,
  DEFAULT_EXTERNAL_MEMORY_CONFIG,
  isCloudMetadataHost,
  normalizeHttpEndpointUrl,
  isAllowedCredentialEnvName,
  normalizeEnvVarName,
  isUnsafeLocalVaultPath,
  normalizeExternalMemoryConfig,
  redactExternalMemoryConfigForUi,
  DEFAULT_TTS_CONFIG,
  normalizeTtsConfig,
  redactTtsConfigForUi,
  DEFAULT_STT_CONFIG,
  normalizeSttConfig,
  redactSttConfigForUi,
  DEFAULT_PAGER_CONFIG,
  normalizePagerConfig,
  redactPagerConfigForUi,
  CHIEF_SCENARIO_PRESETS,
  normalizeUiLang,
  CHIEF_UI_SKINS,
  normalizeUiSkinPref,
  normalizeServerCustomSkin,
} from './schema-media-ext.js'

export {
  containsChiefNameSecret,
  scrubExternalMemoryText,
  normalizeChiefName,
  CHIEF_CHATTER_MODES,
  DEFAULT_CHIEF_CHATTER_MODE,
  normalizeChatterMode,
  nextId,
  clamp,
  cleanMultiline,
  secretLike,
  canonicalSortJsonValue,
  computeApprovalPayloadHash,
  COMPACT_THRESHOLD_MIN_PCT,
  COMPACT_THRESHOLD_MAX_PCT,
  COMPACT_PCT_WARN_FLOOR,
  COMPACT_TOKEN_HARD_MIN,
  COMPACT_TOKEN_WARN_FLOOR,
  formatCompactTokenShort,
  parseCompactTokensInput,
  shortAgentBriefName,
  stripCheckpointNoise,
  isInternalCheckpointNoise,
  repairJsonInvalidEscapes,
  tryParseJsonRobust,
  extractJsonObject,
  beginChiefActiveWork,
  updateChiefActiveWork,
  endChiefActiveWork,
  getChiefActiveWork,
  OFFICIAL_HARNESS_CATALOG,
  normalizeBubbleHarness,
  stripModelControlMarkup,
  formatCompactionReceiptText,
} from './schema-text-utils.js'
