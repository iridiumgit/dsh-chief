/**
 * chief-state.js — 助手全局持久化状态读写锁、集群协同与运行配置主控模块
 *
 * 【核心职责】
 *   1. 管理单例 `cachedState`、跨进程排他锁（`acquireStateLock` + `try...finally { release() }`）、
 *      `mtimeMs` 缓存失效及 `renameSync` 原子落盘。
 *   2. 管理工作区配置变更（`updateChiefConfig`）、审批/提权/账本入队、集群联通（`setPeerLink`）、
 *      跨会话部署（`deployChiefWorkspaceState`）、托管预算熔断及水泡结构锁（`setBubbleManualLock`）。
 *   3. Re-export `state-schema.js` 与 `state-media.js` 全部原对外契约，保持 `chief.js` 67 个导出零变化。
 */


import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { threadId } from 'node:worker_threads'
import { emitChiefLifecycleEvent } from './state-schema.js'
import {
  resolveProjectKey,
  loadArchiveStore,
  loadGlobalVaultRaw,
  getChiefMountedGlobalForSession,
  getTakenOutGlobalForSession,
  collectSealedWatchSummary,
  getFlippedOutPrecipitatedForSession,
} from '../memory/archives.js'
import {
  DEFAULT_CHIEF_PERMISSION_MODE,
  CHIEF_PERMISSION_META,
  normalizePermissionMode,
  permissionRank,
  auditJsonlPath as safetyAuditJsonlPath,
  appendAuditJsonlRecord,
} from '../safety/index.js'
import {
  APPROVALS_CAP,
  AUDIT_LOG_CAP,
  TASK_LEDGER_CAP,
  DEFAULT_RESUME_TTL_MS,
  FACTS_CAP,
  FACT_TEXT_MAX,
  CHAT_CAP,
  MAIL_CAP,
  CHIEF_RUN_MODES,
  DEFAULT_MANAGED_IDLE_TIMEOUT_MS,
  LLM_LEDGER_RECENT_CAP,
  DEFAULT_MANAGED_BUDGET_MAX_CALLS,
  DEFAULT_MANAGED_BUDGET_MAX_TOKENS,
  CHIEF_SCENARIO_PRESETS,
  normalizeUiLang,
  normalizeManagedBudgetCalls,
  normalizeManagedBudgetTokens,
  classifyChiefLlmCategory,
  emptyLlmLedger,
  normalizeLlmLedger,
  summarizeLlmLedger,
  pushAlertEventToWs,
  normalizeRunMode,
  normalizeThinkingEffort,
  nextId,
  clamp,
  cleanMultiline,
  secretLike,
  containsChiefNameSecret,
  normalizeChiefName,
  computeApprovalPayloadHash,
  hasValidChiefRiskAck,
  normalizePendingApproval,
  normalizePendingElevation,
  normalizeTaskLedgerEntry,
  recoverTaskLedgerEntriesOnDiskLoad,
  normalizeAuditEntry,
  emptyWorkspace,
  normalizeFact,
  normalizeInquiryItem,
  normalizeMail,
  COMPACT_PCT_WARN_FLOOR,
  COMPACT_TOKEN_HARD_MIN,
  COMPACT_TOKEN_WARN_FLOOR,
  formatCompactTokenShort,
  parseCompactTokensInput,
  resolveWorkspaceConfig,
  isChiefSessionEnabled,
  isMissionRetiredSession,
  registerMissionIdResolver,
  registerMissionRetiredChecker,
  resolveMissionKey,
  normalizeTacticalModes,
  normalizeState,
  normalizeBubbleHarness,
  markTaskResumingActive,
  unmarkTaskResumingActive,
  SUGGESTIONS_CAP,
  MODEL_TIMEOUT_MS,
  CATALOG_TTL_MS,
  REVIEW_DELAY_MS,
  AUTO_SUMMARY_COOLDOWN_MS,
  SMART_REVIEW_COOLDOWN_MS,
  AUTO_REVIEW_COOLDOWN_MS,
  SUMMARY_MAX_TOKENS,
  SUMMARY_RETRY_MAX_TOKENS,
  CHIEF_UPDATE_SOURCE,
  CHIEF_RELAY_SOURCE,
  CHIEF_INQUIRY_SOURCE,
  CHIEF_EXEC_REQ_SOURCE,
  CHAT_OPPORTUNISTIC_SUMMARY_COOLDOWN_MS,
  CHIEF_THINKING_EFFORTS,
  ALERT_EVENTS_CAP,
  CHIEF_UI_LANGS,
  normalizeAlertEvent,
  normalizeLockedModelEfforts,
  resolveAlignedModelEffort,
  normalizeSuggestion,
  COMPACT_THRESHOLD_MIN_PCT,
  COMPACT_THRESHOLD_MAX_PCT,
  shortAgentBriefName,
  stripCheckpointNoise,
  isInternalCheckpointNoise,
  extractJsonObject,
  beginChiefActiveWork,
  updateChiefActiveWork,
  endChiefActiveWork,
  getChiefActiveWork,
  OFFICIAL_HARNESS_CATALOG,
  stripModelControlMarkup,
  ADVISOR_MODEL_NONE,
  ADVISOR_CONSULT_TIMEOUT_MS,
  ADVISOR_CONSULTS_CAP,
  ADVISOR_CONTEXT_TIERS,
  ADVISOR_CONTEXT_TIER_SPECS,
  normalizeAdvisorContextTier,
  normalizeAdvisorConsultRecord,
  formatCompactionReceiptText,
} from './state-schema.js'
import {
  archiveTargetForRoot,
  resolveSessionWorkspaceCwd,
  persistChiefImagesToWorkspace,
  admitChiefImages,
} from './state-media.js'
import { registerPagerConfigGetter } from '../extensions/remote-pager.js'
import {
  applyUpdateChiefConfig,
  applyRecordWorkspaceAlertEvent,
  applyCheckManagedBudgetBeforeCall,
  applyRecordChiefLlmUsage,
  applySetBubbleHarnessMembership,
  applySetBubbleManualLock,
} from './state-config-ops.js'

export {
  markTaskResumingActive,
  unmarkTaskResumingActive,
  FACTS_CAP,
  FACT_TEXT_MAX,
  CHAT_CAP,
  MAIL_CAP,
  SUGGESTIONS_CAP,
  MODEL_TIMEOUT_MS,
  CATALOG_TTL_MS,
  REVIEW_DELAY_MS,
  AUTO_SUMMARY_COOLDOWN_MS,
  SMART_REVIEW_COOLDOWN_MS,
  AUTO_REVIEW_COOLDOWN_MS,
  SUMMARY_MAX_TOKENS,
  SUMMARY_RETRY_MAX_TOKENS,
  CHIEF_UPDATE_SOURCE,
  CHIEF_RELAY_SOURCE,
  CHIEF_INQUIRY_SOURCE,
  CHIEF_EXEC_REQ_SOURCE,
  CHAT_OPPORTUNISTIC_SUMMARY_COOLDOWN_MS,
  CHIEF_RUN_MODES,
  DEFAULT_MANAGED_IDLE_TIMEOUT_MS,
  CHIEF_THINKING_EFFORTS,
  ALERT_EVENTS_CAP,
  LLM_LEDGER_RECENT_CAP,
  DEFAULT_MANAGED_BUDGET_MAX_CALLS,
  DEFAULT_MANAGED_BUDGET_MAX_TOKENS,
  CHIEF_UI_LANGS,
  CHIEF_SCENARIO_PRESETS,
  normalizeUiLang,
  normalizeManagedBudgetCalls,
  normalizeManagedBudgetTokens,
  classifyChiefLlmCategory,
  emptyLlmLedger,
  normalizeLlmLedger,
  summarizeLlmLedger,
  normalizeAlertEvent,
  pushAlertEventToWs,
  normalizeRunMode,
  normalizeThinkingEffort,
  normalizeLockedModelEfforts,
  resolveAlignedModelEffort,
  nextId,
  clamp,
  cleanMultiline,
  secretLike,
  containsChiefNameSecret,
  normalizeChiefName,
  computeApprovalPayloadHash,
  hasValidChiefRiskAck,
  recoverTaskLedgerEntriesOnDiskLoad,
  normalizeFact,
  normalizeSuggestion,
  normalizeInquiryItem,
  normalizeMail,
  COMPACT_THRESHOLD_MIN_PCT,
  COMPACT_THRESHOLD_MAX_PCT,
  COMPACT_PCT_WARN_FLOOR,
  COMPACT_TOKEN_HARD_MIN,
  COMPACT_TOKEN_WARN_FLOOR,
  formatCompactTokenShort,
  parseCompactTokensInput,
  resolveWorkspaceConfig,
  isChiefSessionEnabled,
  isMissionRetiredSession,
  registerMissionIdResolver,
  registerMissionRetiredChecker,
  resolveMissionKey,
  emptyWorkspace,
  normalizeTacticalModes,
  shortAgentBriefName,
  stripCheckpointNoise,
  isInternalCheckpointNoise,
  extractJsonObject,
  beginChiefActiveWork,
  updateChiefActiveWork,
  endChiefActiveWork,
  getChiefActiveWork,
  OFFICIAL_HARNESS_CATALOG,
  normalizeBubbleHarness,
  stripModelControlMarkup,
  ADVISOR_MODEL_NONE,
  ADVISOR_CONSULT_TIMEOUT_MS,
  ADVISOR_CONSULTS_CAP,
  ADVISOR_CONTEXT_TIERS,
  ADVISOR_CONTEXT_TIER_SPECS,
  normalizeAdvisorContextTier,
  normalizeAdvisorConsultRecord,
  formatCompactionReceiptText,
} from './state-schema.js'
export {
  resolveSessionWorkspaceCwd,
  archiveTargetForRoot,
  persistChiefImagesToWorkspace,
  admitChiefImages,
}

/** Render lightweight Chief-only identity instruction (0-byte isolated from @lead). */
export function buildChiefIdentityPromptLine(cfgOrState) {
  const src = cfgOrState && typeof cfgOrState === 'object'
    ? (cfgOrState.config && typeof cfgOrState.config === 'object' ? cfgOrState.config : cfgOrState)
    : loadChiefState().config
  const name = normalizeChiefName(src && src.chiefName)
  if (!name) return ''
  return `🏷️ 【你的专属称呼】：用户为你取的专属名字是「${name}」。在回复用户时自然以「${name}」自称即可（此设定对主对话 0 字节隔离）。`
}

export function touchWorkspaceActivity(sessionId) {
  const sid = String(sessionId || '').trim()
  if (!sid || sid === 'global') return false
  try {
    if (!isChiefSessionEnabled(loadChiefState(), sid)) return false
    mutateChiefState((state) => {
      const ws = ensureWorkspace(state, sid)
      if (!ws.runtimeGuard || typeof ws.runtimeGuard !== 'object') ws.runtimeGuard = {}
      ws.runtimeGuard.lastActivityAt = Date.now()
    })
    return true
  } catch {
    return false
  }
}

function ensureWorkspaceSessionEnabledInState(state, sessionId) {
  const sid = String(sessionId || '').trim()
  if (!sid || sid === 'global' || !state) return false
  const effBefore = resolveWorkspaceConfig(state, sid)
  const ws = ensureWorkspace(state, sid)
  if (!ws.config || typeof ws.config !== 'object') {
    ws.config = {
      paceMode: effBefore.paceMode || 'manual',
      runMode: effBefore.runMode || 'off',
      thinkingEffort: effBefore.thinkingEffort || 'auto',
      teamEffortMode: effBefore.teamEffortMode || 'auto',
      managedIdleTimeoutMs: effBefore.managedIdleTimeoutMs || DEFAULT_MANAGED_IDLE_TIMEOUT_MS,
      notifyEnabled: effBefore.notifyEnabled !== false,
      notifySound: Boolean(effBefore.notifySound),
      uiLang: effBefore.uiLang || 'auto',
      managedBudgetMaxCalls: effBefore.managedBudgetMaxCalls ?? DEFAULT_MANAGED_BUDGET_MAX_CALLS,
      managedBudgetMaxTokens: effBefore.managedBudgetMaxTokens ?? DEFAULT_MANAGED_BUDGET_MAX_TOKENS,
      lockedModelEfforts: { ...(effBefore.lockedModelEfforts || {}) },
      permissionMode: effBefore.permissionMode || DEFAULT_CHIEF_PERMISSION_MODE,
      tacticalModes: { ...effBefore.tacticalModes },
      sessionEnabled: true,
    }
  } else {
    ws.config.sessionEnabled = true
  }
  return true
}

export function activateChiefSession(sessionId, { force = false } = {}) {
  const sid = String(sessionId || '').trim()
  if (!sid || sid === 'global') return false
  try {
    const st0 = loadChiefState()
    const explicit = st0 && st0.workspaces && st0.workspaces[sid] && st0.workspaces[sid].config
      ? st0.workspaces[sid].config.sessionEnabled
      : undefined
    if (explicit === true) return true
    if (!force && explicit === false) return false
    mutateChiefState((state) => {
      ensureWorkspaceSessionEnabledInState(state, sid)
    })
    return true
  } catch {
    return false
  }
}


export function collectChiefVisibleArchives(deps, rootId, stateSnapshot = null) {
  const sid = rootId && rootId !== 'global' ? String(rootId).trim() : ''
  const missionSid = sid ? resolveMissionKey(sid) : ''
  const archiveSid = missionSid || sid
  const sessionTarget = sid ? archiveTargetForRoot(deps, sid, { vaultScope: 'session' }) : null
  const globalTarget = archiveTargetForRoot(deps, sid || 'global', { vaultScope: 'global' })
  const baseOpt = sessionTarget || globalTarget
  const projectKey = resolveProjectKey(baseOpt.cwd)

  let deskSessionItems = []
  let deskGlobalItems = []
  let deskFlippedItems = []
  let mountedGlobalItems = []
  let sessionItems = []
  let recentlyUnpinnedWatch = []
  let globalHookIndex = []
  let sealedWatch = { sessionSealed: [], globalSealed: [], precipSealed: [] }

  try {
    if (sessionTarget) {
      const stSess = loadArchiveStore(sessionTarget)
      const allSess = Array.isArray(stSess.items) ? stSess.items : []
      deskSessionItems = allSess.filter(it => Array.isArray(it.takenOutSessions) && it.takenOutSessions.includes(archiveSid)).slice(0, 6)
      sessionItems = allSess.slice(0, 16).map(it => ({
        id: it.id,
        title: it.title,
        folder: it.folder,
        summary: it.summary,
        paperclip: it.paperclip,
        hasHook: Boolean(it.hasHook),
        hookKeywords: Array.isArray(it.hookKeywords) ? it.hookKeywords : [],
        hookCue: it.hookCue || '',
        takenOut: Array.isArray(it.takenOutSessions) && it.takenOutSessions.includes(archiveSid),
        points: Array.isArray(it.points) ? it.points.slice(0, 3) : [],
      }))
      recentlyUnpinnedWatch = Array.isArray(stSess.recentlyUnpinnedWatch) ? stSess.recentlyUnpinnedWatch.slice() : []
    }
  } catch {}
  try {
    const gStore = loadGlobalVaultRaw(globalTarget)
    const gAll = Array.isArray(gStore && gStore.items) ? gStore.items : []
    if (archiveSid) {
      deskGlobalItems = getTakenOutGlobalForSession(archiveSid, globalTarget).slice(0, 6)
      mountedGlobalItems = getChiefMountedGlobalForSession(archiveSid, globalTarget).slice(0, 6)
      // Also include entries Chief pulled in this session
      const pulledSet = new Set(mountedGlobalItems.map(x => x.id))
      for (const g of gAll) {
        if (g && Array.isArray(g.chiefPulledSessions) && g.chiefPulledSessions.includes(archiveSid) && !pulledSet.has(g.id)) {
          mountedGlobalItems.push(g)
          pulledSet.add(g.id)
          if (mountedGlobalItems.length >= 6) break
        }
      }
    }
    globalHookIndex = gAll
      .filter(it =>
        it
        && it.hasHook === true
        && (!archiveSid || (!Array.isArray(it.takenOutSessions) || !it.takenOutSessions.includes(archiveSid)))
        && (!archiveSid || (!Array.isArray(it.chiefMountedSessions) || !it.chiefMountedSessions.includes(archiveSid)))
        && (!archiveSid || (!Array.isArray(it.chiefPulledSessions) || !it.chiefPulledSessions.includes(archiveSid)))
      )
      .slice(0, 12)
      .map(it => ({
        id: it.id,
        title: it.title,
        folder: it.folder,
        paperclip: it.paperclip,
        hookKeywords: Array.isArray(it.hookKeywords) ? it.hookKeywords : [],
        hookCue: it.hookCue || '',
      }))
  } catch {}
  try {
    if (sid) {
      const st = stateSnapshot || loadChiefState()
      const ws = st && st.workspaces && (st.workspaces[missionSid] || st.workspaces[sid])
      const flippedIds = ws && Array.isArray(ws.flippedPrecipitatedIds) ? ws.flippedPrecipitatedIds : []
      if (flippedIds.length > 0) {
        deskFlippedItems = getFlippedOutPrecipitatedForSession(projectKey, missionSid || sid, true, baseOpt).slice(0, 6)
      }
    }
  } catch {}
  try {
    sealedWatch = collectSealedWatchSummary(archiveSid, projectKey, baseOpt, { limitPerVault: 8 })
  } catch {}

  return {
    deskSessionItems,
    deskGlobalItems,
    deskFlippedItems,
    mountedGlobalItems,
    sessionItems,
    recentlyUnpinnedWatch,
    globalHookIndex,
    sealedWatch,
    sessionTarget,
    globalTarget,
  }
}

/** Persist raw uploaded images onto local workspace `.dsh-chief/uploads/` so any agent can inspect raw files even when LLM vision is unavailable. */

function chiefDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'chief')
}

registerPagerConfigGetter(() => {
  try {
    return loadChiefState().config.remotePager
  } catch {
    return null
  }
})

function stateFilePath() {
  return path.join(chiefDir(), 'chief-state.json')
}

export function auditJsonlPath() {
  return safetyAuditJsonlPath()
}

export function pushAuditToWs(ws, entry = {}, sessionId = '') {
  if (!ws || typeof ws !== 'object') return null
  if (!Array.isArray(ws.auditLog)) ws.auditLog = []
  const norm = normalizeAuditEntry(entry)
  if (!norm) return null
  ws.auditLog.push(norm)
  if (ws.auditLog.length > AUDIT_LOG_CAP) ws.auditLog = ws.auditLog.slice(-AUDIT_LOG_CAP)
  appendAuditJsonlRecord(norm, sessionId)
  return norm
}

export function appendChiefAuditLog(sessionId = 'global', entry = {}) {
  const rootId = String(sessionId || 'global').trim() || 'global'
  return mutateChiefState((state) => {
    const ws = ensureWorkspace(state, rootId)
    return pushAuditToWs(ws, entry, rootId)
  })
}

export function enqueueApprovalToWs(ws, item = {}) {
  if (!ws || typeof ws !== 'object') return null
  if (!Array.isArray(ws.pendingApprovals)) ws.pendingApprovals = []
  const dKey = clamp(item.dedupeKey || '', 120)
  if (dKey) {
    const existing = ws.pendingApprovals.find(a => a && a.status === 'pending' && a.dedupeKey === dKey)
    if (existing) return existing
  }
  const kind = item.kind || 'tool'
  const payload = item.payload && typeof item.payload === 'object' ? item.payload : {}
  const now = Date.now()
  const norm = normalizePendingApproval({
    ...item,
    status: 'pending',
    dedupeKey: dKey,
    payloadHash: computeApprovalPayloadHash(kind, payload),
    expiresAt: Number(item.expiresAt) || (now + DEFAULT_RESUME_TTL_MS),
  })
  if (!norm) return null
  ws.pendingApprovals.push(norm)
  if (ws.pendingApprovals.length > APPROVALS_CAP) {
    ws.pendingApprovals = ws.pendingApprovals.slice(-APPROVALS_CAP)
  }
  pushAlertEventToWs(ws, {
    kind: 'pending_approval',
    level: 'warn',
    title: '🔐 等待人类逐项审批',
    body: clamp(`${norm.operationLabel}${norm.targetLabel ? ' · ' + norm.targetLabel : ''}`, 180),
    dedupeKey: 'apr:' + norm.id,
    at: now,
  })
  return norm
}

export function queueChiefApproval(sessionId = 'global', item = {}) {
  const rootId = String(sessionId || 'global').trim() || 'global'
  const out = mutateChiefState((state) => {
    const ws = ensureWorkspace(state, rootId)
    return enqueueApprovalToWs(ws, item)
  })
  const ap = out && out.approval ? out.approval : out
  if (ap && ap.id) {
    emitChiefLifecycleEvent('chief:approval-pending', {
      sessionId: rootId,
      approvalId: ap.id,
      kind: ap.kind || '',
      operationLabel: ap.operationLabel || '',
      targetLabel: ap.targetLabel || '',
    })
  }
  return out
}

export function enqueueElevationToWs(ws, req = {}) {
  if (!ws || typeof ws !== 'object') return null
  const currentMode = normalizePermissionMode(
    ws.config && ws.config.permissionMode ? ws.config.permissionMode : DEFAULT_CHIEF_PERMISSION_MODE,
    { requireAck: true, hasChiefRiskAck: hasValidChiefRiskAck(ws) },
  )
  const targetMode = normalizePermissionMode(req.targetMode || 'strategist')
  if (permissionRank(targetMode) <= permissionRank(currentMode)) return null
  const now = Date.now()
  const norm = normalizePendingElevation({
    fromMode: currentMode,
    targetMode,
    reason: req.reason || 'Agent 申请提升权限以继续当前任务',
    requestedActionSummary: req.requestedActionSummary || '',
    resumeTaskId: req.resumeTaskId || '',
    expiresAt: Number(req.expiresAt) || (now + DEFAULT_RESUME_TTL_MS),
    by: req.by || 'chief',
  })
  if (!norm) return null
  ws.pendingElevation = norm
  pushAuditToWs(ws, {
    mode: currentMode,
    stage: 'permission_gate',
    decision: 'elevation_requested',
    operation: '申请提权',
    target: `${CHIEF_PERMISSION_META[currentMode].level} -> ${CHIEF_PERMISSION_META[targetMode].level}`,
    reason: norm.reason,
    outcome: 'pending',
    by: norm.by,
  }, req.sessionId || '')
  pushAlertEventToWs(ws, {
    kind: 'pending_elevation',
    level: 'warn',
    title: '⬆️ 助手申请提权',
    body: clamp(`${CHIEF_PERMISSION_META[currentMode].level} -> ${CHIEF_PERMISSION_META[targetMode].level}：${norm.reason}`, 180),
    dedupeKey: 'elv:' + norm.id,
    at: now,
  })
  return norm
}

export function requestChiefElevation(sessionId = 'global', req = {}) {
  const rootId = String(sessionId || 'global').trim() || 'global'
  return mutateChiefState((state) => {
    const ws = ensureWorkspace(state, rootId)
    return enqueueElevationToWs(ws, { ...(req && typeof req === 'object' ? req : {}), sessionId: rootId })
  })
}

export function upsertTaskLedgerOnWs(ws, rawTask = {}) {
  if (!ws || typeof ws !== 'object') return null
  if (!Array.isArray(ws.taskLedger)) {
    ws.taskLedger = Array.isArray(ws.resumeTasks) ? ws.resumeTasks : []
  }
  ws.resumeTasks = ws.taskLedger
  const lookupId = rawTask.taskId || rawTask.id
  const existingIdx = lookupId ? ws.taskLedger.findIndex(t => t && (t.taskId === lookupId || t.id === lookupId)) : -1
  if (existingIdx >= 0) {
    const prev = ws.taskLedger[existingIdx]
    const merged = normalizeTaskLedgerEntry({
      ...prev,
      ...rawTask,
      updatedAt: Date.now(),
      completedActions: rawTask.appendCompletedAction
        ? [...(prev.completedActions || []), rawTask.appendCompletedAction]
        : (rawTask.completedActions || prev.completedActions),
      pendingApprovalIds: rawTask.pendingApprovalIds || prev.pendingApprovalIds,
    })
    if (merged) ws.taskLedger[existingIdx] = merged
    return merged
  }
  const created = normalizeTaskLedgerEntry(rawTask)
  if (!created) return null
  ws.taskLedger.push(created)
  if (ws.taskLedger.length > TASK_LEDGER_CAP) {
    ws.taskLedger = ws.taskLedger.slice(-TASK_LEDGER_CAP)
    ws.resumeTasks = ws.taskLedger
  }
  return created
}

export function upsertResumeTaskOnWs(ws, rawTask = {}) {
  return upsertTaskLedgerOnWs(ws, rawTask)
}

export function enqueueChiefInquiryOnWs(ws, raw = {}) {
  if (!ws || typeof ws !== 'object') return null
  if (!Array.isArray(ws.inquiries)) ws.inquiries = []
  const norm = normalizeInquiryItem(raw)
  if (!norm) return null
  const dup = ws.inquiries.find(
    q => q && (q.status === 'pending' || q.status === 'delivered') && q.question === norm.question && q.target === norm.target,
  )
  if (dup) return dup
  ws.inquiries.push(norm)
  if (ws.inquiries.length > 24) ws.inquiries = ws.inquiries.slice(-24)
  return norm
}

export function answerChiefInquiry(sessionId = 'global', { inquiryId = '', answer = '', by = 'lead' } = {}) {
  const rootId = String(sessionId || 'global').trim() || 'global'
  const cleanAns = cleanMultiline(answer || '', 1200)
  if (!cleanAns) return { ok: false, error: 'inquiry.reply 需要非空答复文本 (text)' }
  return mutateChiefState((state) => {
    const ws = ensureWorkspace(state, rootId)
    if (!Array.isArray(ws.inquiries)) ws.inquiries = []
    let idx = inquiryId
      ? ws.inquiries.findIndex(q => q && (q.inquiryId === inquiryId || q.id === inquiryId))
      : -1
    if (idx < 0 && !inquiryId) {
      for (let i = ws.inquiries.length - 1; i >= 0; i -= 1) {
        if (ws.inquiries[i] && (ws.inquiries[i].status === 'pending' || ws.inquiries[i].status === 'delivered')) {
          idx = i
          break
        }
      }
    }
    if (idx < 0) return { ok: false, error: `未找到待回复问询：${inquiryId || '最近未答问询'}` }
    const existing = ws.inquiries[idx]
    if (!existing || existing.status === 'answered' || (existing.status !== 'pending' && existing.status !== 'delivered')) {
      const prevId = (existing && existing.inquiryId) || inquiryId
      const prevStatus = (existing && existing.status) || 'unknown'
      pushAuditToWs(ws, {
        mode: resolveWorkspaceConfig(state, rootId).permissionMode,
        stage: 'inquiry_channel',
        rule: 'inquiry_reply_replay_rejected',
        decision: 'rejected',
        operation: '拦截重复问询答复',
        target: prevId,
        reason: `问询 #${prevId} 已结案 (status=${prevStatus})，拒绝重放覆写`,
        outcome: 'rejected',
        by: clamp(by || 'lead', 40),
      }, rootId)
      return {
        ok: false,
        alreadyAnswered: true,
        code: 'inquiry_already_answered',
        error: `问询 #${prevId} 已回复结案，拒绝重复应答`,
        inquiry: existing,
      }
    }
    const now = Date.now()
    const item = {
      ...existing,
      status: 'answered',
      answer: cleanAns,
      answeredBy: clamp(by || 'lead', 40),
      answeredAt: now,
    }
    ws.inquiries[idx] = item
    if (item.taskId) {
      upsertTaskLedgerOnWs(ws, {
        taskId: item.taskId,
        kind: 'inquiry',
        status: 'completed',
        inquiryId: item.inquiryId,
        lastReceipt: `已收到 ${item.answeredBy} 原路答复：${clamp(cleanAns, 120)}`,
        resolvedAt: now,
      })
    }
    const rws = ensureMissionWorkspace(state, rootId)
    rws.chat.push({
      id: nextId('chat'),
      role: 'chief',
      kind: 'receipt',
      text: `- 【⚡ 优先问询回执 #${item.inquiryId}】已收到 \`${item.answeredBy}\` 不中断原路回复：\n- 【问】${item.question}\n- 【答】${cleanAns}`,
      actions: [`问询已回执 #${item.inquiryId}`],
      at: now,
    })
    if (rws.chat.length > CHAT_CAP) rws.chat = rws.chat.slice(-CHAT_CAP)
    pushAuditToWs(ws, {
      mode: resolveWorkspaceConfig(state, rootId).permissionMode,
      stage: 'inquiry_channel',
      rule: 'inquiry_reply',
      decision: 'answered',
      operation: '优先问询原路回复',
      target: item.inquiryId,
      reason: clamp(cleanAns, 140),
      outcome: 'ok',
      by: item.answeredBy,
    }, rootId)
    return { ok: true, inquiry: item }
  })
}

const STATE_LOCK_WAIT_MS = 10000

const STATE_LOCK_STALE_MS = 15000

const STATE_LOCK_CONTENDED_CODES = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY'])

const heldStateLocks = new Set()

const stateLockSleeper = new Int32Array(new SharedArrayBuffer(4))

function sleepStateLockSync(ms) {
  try {
    Atomics.wait(stateLockSleeper, 0, 0, ms)
  } catch {}
}

/** Cross-process O_EXCL lock around `chief-state.json` read-modify-write cycles (fixes red-team E1). */
function acquireStateLock(file = stateFilePath()) {
  if (heldStateLocks.has(file)) return () => {}
  const lock = file + '.lock'
  try {
    fs.mkdirSync(path.dirname(lock), { recursive: true })
  } catch {}
  const deadline = Date.now() + STATE_LOCK_WAIT_MS
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx')
      try {
        fs.writeSync(fd, `${process.pid}:${threadId}`)
      } catch {}
      fs.closeSync(fd)
      heldStateLocks.add(file)
      return () => {
        heldStateLocks.delete(file)
        try {
          fs.unlinkSync(lock)
        } catch {}
      }
    } catch (error) {
      const code = error && error.code
      if (code === 'ENOENT' && Date.now() < deadline) {
        try {
          fs.mkdirSync(path.dirname(lock), { recursive: true })
        } catch {}
        sleepStateLockSync(2)
        continue
      }
      if (!error || !STATE_LOCK_CONTENDED_CODES.has(code)) {
        heldStateLocks.add(file)
        return () => heldStateLocks.delete(file)
      }
      if (Date.now() >= deadline) {
        try {
          fs.unlinkSync(lock)
        } catch {}
        for (let retry = 0; retry < 2; retry += 1) {
          try {
            const fd = fs.openSync(lock, 'wx')
            try {
              fs.writeSync(fd, `${process.pid}:${threadId}`)
            } catch {}
            fs.closeSync(fd)
            heldStateLocks.add(file)
            return () => {
              heldStateLocks.delete(file)
              try {
                fs.unlinkSync(lock)
              } catch {}
            }
          } catch {
            sleepStateLockSync(2)
          }
        }
        try {
          console.warn('[dsh-chief] acquireStateLock timed out after break-and-retry, falling back:', lock)
        } catch {}
        heldStateLocks.add(file)
        return () => heldStateLocks.delete(file)
      }
      if (code === 'EEXIST') {
        try {
          const stat = fs.statSync(lock)
          if (Date.now() - stat.mtimeMs > STATE_LOCK_STALE_MS) {
            fs.unlinkSync(lock)
            continue
          }
        } catch {}
      }
      sleepStateLockSync(2 + Math.floor(Math.random() * 4))
    }
  }
}

export function withChiefStateLock(fn) {
  const file = stateFilePath()
  const release = acquireStateLock(file)
  try {
    return fn()
  } finally {
    release()
  }
}

let cachedState = null

let cachedMtime = 0

// 最近一次成功落盘的序列化结果（按文件路径归属）。内容逐字节相同且文件未被他人改动时跳过写盘。
// 注意省下的是「临时文件写入 + renameSync 原子替换」这一次 I/O；JSON.stringify 每次保存仍然执行
// （判据必须基于真实序列化产物）。跳过判据：文件被删除、被其它进程改写（mtime 变化）或本进程
// 从未写过，都会照常写盘。已知残余风险：外部进程写盘后用 utimes 精确恢复原 mtime，会被误跳过
// （用户已接受，不加读盘校验）。
let lastPersisted = { file: '', bytes: '', mtimeMs: -1 }

function applyColdLoadLedgerRecovery(state) {
  if (!state || !state.workspaces || typeof state.workspaces !== 'object') return false
  let changed = false
  const now = Date.now()
  for (const ws of Object.values(state.workspaces)) {
    if (!ws || !Array.isArray(ws.taskLedger) || ws.taskLedger.length === 0) continue
    const beforeStatuses = ws.taskLedger.map(t => t && t.status)
    const recovered = recoverTaskLedgerEntriesOnDiskLoad(ws.taskLedger, now)
    ws.taskLedger = recovered
    ws.resumeTasks = recovered
    for (let i = 0; i < recovered.length; i += 1) {
      if (recovered[i] && recovered[i].status !== beforeStatuses[i]) {
        changed = true
      }
    }
  }
  return changed
}

export function loadChiefState({ forceDisk = false } = {}) {
  const file = stateFilePath()
  try {
    const stat = fs.statSync(file)
    if (!forceDisk && cachedState && stat.mtimeMs === cachedMtime) return cachedState
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const nextState = normalizeState(parsed)
    applyColdLoadLedgerRecovery(nextState)
    cachedState = nextState
    cachedMtime = stat.mtimeMs
    return cachedState
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      try {
        if (fs.existsSync(file)) {
          const bak = `${file}.corrupt.${Date.now()}.bak`
          fs.copyFileSync(file, bak)
          console.warn('[dsh-chief] chief state file corrupted, backed up before reset:', bak, err && err.message ? err.message : err)
        }
      } catch {}
    }
    if (forceDisk) {
      cachedState = normalizeState({})
      cachedMtime = -1
      return cachedState
    }
    if (!cachedState) cachedState = normalizeState({})
    return cachedState
  }
}

export function reconcileChiefStateOnBoot() {
  return mutateChiefState((state) => applyColdLoadLedgerRecovery(state))
}

export function saveChiefState(state) {
  const normalized = normalizeState(state)
  const file = stateFilePath()
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const content = JSON.stringify(normalized, null, 2)
    if (lastPersisted.file === file && lastPersisted.bytes === content) {
      let diskMtimeMs = null
      try { diskMtimeMs = fs.statSync(file).mtimeMs } catch {}
      if (diskMtimeMs !== null && diskMtimeMs === lastPersisted.mtimeMs) {
        cachedState = normalized
        return normalized
      }
    }
    const tmp = `${file}.${process.pid}.${threadId}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}.tmp`
    fs.writeFileSync(tmp, content, 'utf8')
    let renameErr = null
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        fs.renameSync(tmp, file)
        renameErr = null
        break
      } catch (err) {
        renameErr = err
        const code = err && err.code
        if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') break
        sleepStateLockSync(2 + attempt * 2)
      }
    }
    if (renameErr) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) } catch {}
      throw renameErr
    }
    try {
      cachedMtime = fs.statSync(file).mtimeMs
    } catch {
      cachedMtime = -1
    }
    // 仅在落盘成功后推进基线；写盘失败走上层 catch，基线保持旧值以便下次照常重写。
    lastPersisted = { file, bytes: content, mtimeMs: cachedMtime }
    cachedState = normalized
    return normalized
  } catch (err) {
    try {
      console.error('[dsh-chief] saveChiefState failed:', err && err.message ? err.message : err)
    } catch {}
    throw err
  }
}

export function mutateChiefState(mutator) {
  return withChiefStateLock(() => {
    const state = loadChiefState({ forceDisk: true })
    const result = mutator(state)
    saveChiefState(state)
    return result
  })
}

/** Find connected component of linked root sessions (undirected graph). */
export function getLinkedCluster(state, rootSessionId) {
  const seed = String(rootSessionId || '').trim()
  if (!seed) return ['global']
  const visited = new Set([seed])
  const queue = [seed]
  const links = (state && state.links) || {}
  while (queue.length > 0) {
    const cur = queue.shift()
    const direct = Array.isArray(links[cur]) ? links[cur] : []
    for (const peer of direct) {
      if (peer && !visited.has(peer)) {
        visited.add(peer)
        queue.push(peer)
      }
    }
    for (const [other, list] of Object.entries(links)) {
      if (Array.isArray(list) && list.includes(cur) && !visited.has(other)) {
        visited.add(other)
        queue.push(other)
      }
    }
  }
  return [...visited].sort()
}

export function computeClusterSig(cluster = []) {
  return [...new Set((Array.isArray(cluster) ? cluster : []).map(x => String(x || '').trim()).filter(Boolean))].sort().join('|')
}

export function setPeerLink(rootA, rootB, linked) {
  const a = String(rootA || '').trim()
  const b = String(rootB || '').trim()
  if (!a || !b || a === b) return { ok: false, error: '需要两个不同的主会话才能建立协同连接' }
  return mutateChiefState((state) => {
    const affected = new Set([
      ...getLinkedCluster(state, a),
      ...getLinkedCluster(state, b),
    ])
    const setA = new Set(state.links[a] || [])
    const setB = new Set(state.links[b] || [])
    if (linked) {
      setA.add(b)
      setB.add(a)
      ensureWorkspaceSessionEnabledInState(state, a)
      ensureWorkspaceSessionEnabledInState(state, b)
    } else {
      setA.delete(b)
      setB.delete(a)
    }
    if (setA.size) state.links[a] = [...setA]
    else delete state.links[a]
    if (setB.size) state.links[b] = [...setB]
    else delete state.links[b]

    // Topology isolation guard: purge stale narrative caches on EVERY affected session whose cluster changed
    // so detaching from a peer cluster NEVER leaves residual peer context inside Chief's narrative digest!
    const now = Date.now()
    for (const sid of affected) {
      const ws = ensureWorkspace(state, sid)
      const rws = ensureMissionWorkspace(state, sid)
      const nextCluster = getLinkedCluster(state, sid)
      const nextSig = computeClusterSig(nextCluster)
      if (!rws.narrative || rws.narrative.clusterSig !== nextSig) {
        rws.narrative = { hash: '', text: '', at: 0, byModel: '', clusterSig: nextSig, formatRev: '', conciseBrief: false }
      }
      if (!linked) {
        ws.seenFactsAt = { [sid]: now }
      } else {
        ws.seenFactsAt = {}
      }
    }
    return { ok: true, cluster: getLinkedCluster(state, a) }
  })
}

export function registerRetiredSessionChecker(fn) {
  registerMissionRetiredChecker(fn)
}

export function ensureMissionWorkspace(state, rootId) {
  return ensureWorkspace(state, resolveMissionKey(rootId))
}

export function getMissionWorkspace(state, rootId) {
  const key = resolveMissionKey(rootId)
  return (state && state.workspaces && state.workspaces[key]) || null
}

export function ensureWorkspace(state, rootId) {
  const key = String(rootId || 'global').trim() || 'global'
  if (!state.workspaces[key]) state.workspaces[key] = emptyWorkspace()
  return state.workspaces[key]
}

function filterFactsForCluster(rawFacts, clusterSet, selfOrSet) {
  const isSelf = selfOrSet instanceof Set
    ? (pid => selfOrSet.has(pid))
    : (pid => pid === selfOrSet)
  return (Array.isArray(rawFacts) ? rawFacts : []).filter((f) => {
    if (!f || !f.text) return false
    if (f.originRootId && !clusterSet.has(f.originRootId)) return false
    if (f.category === 'team' && Array.isArray(f.peerRootIds) && f.peerRootIds.length > 0) {
      // A team fact created during multi-session collaboration stays ONLY if another participant besides self remains linked
      const participants = f.originRootId ? [f.originRootId, ...f.peerRootIds] : f.peerRootIds
      const peerStillLinked = participants.some(pid => pid && !isSelf(pid) && clusterSet.has(pid))
      if (!peerStillLinked) return false
    }
    return true
  })
}

function annotateMailClusterState(mail, clusterSet) {
  if (!mail || typeof mail !== 'object') return mail
  const isHarnessRoot = id => typeof id === 'string' && id.startsWith('harness:')
  const fromOut = Boolean(mail.fromRootId && !isHarnessRoot(mail.fromRootId) && !clusterSet.has(mail.fromRootId))
  const toOut = Boolean(mail.toRootId && mail.toRootId !== 'all' && !isHarnessRoot(mail.toRootId) && !clusterSet.has(mail.toRootId))
  const detachedFromCluster = fromOut || toOut
  return detachedFromCluster ? { ...mail, detachedFromCluster: true } : mail
}

/** Merge facts & mailbox across all linked peer sessions in the federation cluster, isolating detached artifacts. */
export function clusterView(state, rootId) {
  const cluster = getLinkedCluster(state, rootId)
  const clusterSig = computeClusterSig(cluster)
  const clusterSet = new Set(cluster)
  const allowedOriginSet = new Set()
  for (const cid of cluster) {
    if (!cid) continue
    allowedOriginSet.add(cid)
    const mk = resolveMissionKey(cid)
    if (mk) allowedOriginSet.add(mk)
  }
  const selfOriginSet = new Set([rootId, resolveMissionKey(rootId)].filter(Boolean))
  const primary = ensureWorkspace(state, rootId)
  const riverPrimary = ensureMissionWorkspace(state, rootId)
  if (cluster.length <= 1) {
    return {
      cluster,
      clusterSig,
      primary,
      facts: filterFactsForCluster(riverPrimary.facts, allowedOriginSet, selfOriginSet),
      mailbox: (primary.mailbox || []).map(m => annotateMailClusterState(m, clusterSet)),
      suggestions: primary.suggestions.filter(s => s.status === 'pending'),
      chat: riverPrimary.chat,
      narrative: riverPrimary.narrative,
    }
  }
  const factMap = new Map()
  const mailMap = new Map()
  for (const sid of cluster) {
    const ws = ensureWorkspace(state, sid)
    const rws = ensureMissionWorkspace(state, sid)
    for (const f of filterFactsForCluster(rws.facts, allowedOriginSet, selfOriginSet)) factMap.set(f.id, f)
    for (const m of ws.mailbox) {
      if (m && m.broadcastId && m.channelType === 'broadcast') {
        mailMap.set('bcast:' + m.broadcastId, annotateMailClusterState(m, clusterSet))
      } else {
        mailMap.set(m.id, annotateMailClusterState(m, clusterSet))
      }
    }
  }
  const facts = [...factMap.values()].sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0)).slice(-FACTS_CAP)
  const mailbox = [...mailMap.values()].sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-MAIL_CAP)
  return {
    cluster,
    clusterSig,
    primary,
    facts,
    mailbox,
    suggestions: primary.suggestions.filter(s => s.status === 'pending'),
    chat: riverPrimary.chat,
    narrative: riverPrimary.narrative,
  }
}

/* -------------------------------------------------------------------------- */
/* Model Catalog & Auxiliary LLM Caller                                       */
/* -------------------------------------------------------------------------- */

/** Manage which cold precipitated-vault entries are explicitly unsealed/flipped into a single root session. */
export function updateWorkspaceFlippedIds(sessionId, { flippedId = '', sealId = '', clearAll = false } = {}) {
  const key = String(sessionId || 'global').trim() || 'global'
  return mutateChiefState((state) => {
    const ws = ensureMissionWorkspace(state, key)
    const set = new Set(ws.flippedPrecipitatedIds || [])
    if (clearAll) {
      set.clear()
    } else {
      if (flippedId) set.add(String(flippedId).trim())
      if (sealId) set.delete(String(sealId).trim())
    }
    ws.flippedPrecipitatedIds = [...set].slice(-20)
    return { ok: true, flippedPrecipitatedIds: ws.flippedPrecipitatedIds.slice() }
  })
}

/** One-click system deployment of Chief state (`facts`, `narrative`, `chat`/`mailbox` bridge) to a target Chief workspace (strictly keeping `flippedPrecipitatedIds = []`). */
export function deployChiefWorkspaceState(deps, {
  fromRootId = '',
  toRootId = '',
  fromTitle = '',
  customText = '',
  objective = '',
} = {}) {
  const fromKey = String(fromRootId || 'global').trim() || 'global'
  const toKey = String(toRootId || '').trim()
  if (!toKey) return { ok: false, error: '目标会话 ID 不能为空' }

  return mutateChiefState((state) => {
    const fromWs = ensureWorkspace(state, fromKey)
    const toWs = ensureWorkspace(state, toKey)

    const existingTexts = new Set(toWs.facts.map(f => f.text.trim()))
    let copiedFacts = 0
    for (const f of fromWs.facts) {
      if (!f || !f.text) continue
      const norm = f.text.trim()
      if (existingTexts.has(norm)) continue
      existingTexts.add(norm)
      toWs.facts.push({
        ...f,
        id: nextId('fact'),
        originRootId: toKey === 'global' ? (f.originRootId || '') : toKey,
        peerRootIds: [],
        source: f.source || `移交自 ${fromTitle || fromKey}`,
        updatedAt: Date.now(),
      })
      copiedFacts += 1
    }
    if (toWs.facts.length > FACTS_CAP) {
      const pinned = toWs.facts.filter(f => f.pinned)
      const rest = toWs.facts.filter(f => !f.pinned).slice(-(FACTS_CAP - pinned.length))
      toWs.facts = [...pinned, ...rest].slice(-FACTS_CAP)
    }

    if (fromWs.narrative && fromWs.narrative.text && !toWs.narrative.text) {
      toWs.narrative = {
        ...fromWs.narrative,
        hash: fromWs.narrative.hash || '',
        clusterSig: toKey,
        at: Date.now(),
      }
    }

    const briefLines = [
      `- 【跨会话接力部署】本会话助手状态已自 **${fromTitle || fromKey}** 系统级一键移交部署完成（新对话默认以 **L0 · 顾问模式** 安全启动）。`,
      objective ? `- 【继承总目标】${clamp(objective, 180)}` : '',
      copiedFacts > 0 ? `- 【继承纪律与事实】共继承 **${copiedFacts} 条**核心记忆与纪律。` : '',
      customText ? `- 【附带交接叮嘱】${clamp(customText, 240)}` : '',
    ].filter(Boolean).join('\n')

    const mailItem = normalizeMail({
      id: nextId('mail'),
      from: 'DSH 助手 (接力部署)',
      fromSession: fromKey,
      to: 'lead',
      toSession: toKey,
      subject: `跨会话助手部署：自 ${fromTitle || fromKey}`,
      text: briefLines,
      mode: 'silent',
      deliveredPhysical: false,
      at: Date.now(),
    })
    if (mailItem) {
      toWs.mailbox.push(mailItem)
      if (toWs.mailbox.length > MAIL_CAP) toWs.mailbox = toWs.mailbox.slice(-MAIL_CAP)
    }

    toWs.chat.push({
      id: nextId('chat'),
      role: 'chief',
      text: briefLines,
      actions: ['系统接力部署', '默认 L0 顾问', ...(copiedFacts > 0 ? [`继承记忆 ×${copiedFacts}`] : [])],
      at: Date.now(),
    })
    if (toWs.chat.length > CHAT_CAP) toWs.chat = toWs.chat.slice(-CHAT_CAP)

    // Clone safe workspace chief config (model, effort, tactical preferences), ALWAYS forcing intervention=false, runMode='off' & L0 advisor!
    const fromCfg = resolveWorkspaceConfig(state, fromKey)
    toWs.config = {
      modelRef: fromCfg.modelRef || '',
      paceMode: 'manual',
      runMode: 'off',
      thinkingEffort: fromCfg.thinkingEffort || 'auto',
      teamEffortMode: fromCfg.teamEffortMode || 'auto',
      managedIdleTimeoutMs: fromCfg.managedIdleTimeoutMs || DEFAULT_MANAGED_IDLE_TIMEOUT_MS,
      permissionMode: DEFAULT_CHIEF_PERMISSION_MODE,
      autoPilot: false,
      autoReview: false,
      tacticalModes: {
        ...normalizeTacticalModes(fromCfg.tacticalModes),
        intervention: false,
      },
    }
    toWs.chiefRiskAck = null
    toWs.pendingApprovals = []
    toWs.pendingElevation = null
    pushAuditToWs(toWs, {
      mode: DEFAULT_CHIEF_PERMISSION_MODE,
      stage: 'deploy',
      decision: 'reset_to_l0',
      operation: '跨会话接力部署',
      target: toKey,
      reason: '新对话强制从最低档 L0 顾问模式安全启动并清空高权限状态',
      outcome: 'ok',
      by: 'deploy',
    })
    toWs.runtimeGuard.interventionTurns = 0
    toWs.runtimeGuard.unchangedCount = 0
    toWs.runtimeGuard.circuitBroken = false
    toWs.runtimeGuard.circuitReason = ''

    // Strictly keep precipitated cold vault isolated at 0-token default in destination session!
    toWs.flippedPrecipitatedIds = []

    return {
      ok: true,
      copiedFacts,
      narrativeCopied: Boolean(fromWs.narrative && fromWs.narrative.text),
      flippedPrecipitatedIds: [],
      config: { ...toWs.config, tacticalModes: { ...toWs.config.tacticalModes } },
    }
  })
}

/* -------------------------------------------------------------------------- */
/* Chief Command Bar: All-Seeing Strategist + Relay + Bounds + Board Ops  */
/* -------------------------------------------------------------------------- */


export function updateChiefConfig(patch) {
  return applyUpdateChiefConfig(patch, { mutateChiefState, ensureWorkspace, pushAuditToWs })
}

export function mutateChiefFact(deps, { sessionId, op, id, text, category, pinned }) {
  const rootId = deps.resolveRootSessionId(sessionId) || String(sessionId || 'global')
  return mutateChiefState((state) => {
    const ws = ensureMissionWorkspace(state, rootId)
    if (op === 'add') {
      const cat = category || 'discipline'
      const activeCluster = getLinkedCluster(state, rootId)
      const missionRoot = rootId === 'global' ? '' : resolveMissionKey(rootId)
      const selfOrigins = new Set([rootId, missionRoot].filter(Boolean))
      const fact = normalizeFact({
        text,
        category: cat,
        by: 'user',
        pinned: Boolean(pinned),
        originRootId: missionRoot,
        peerRootIds: cat === 'team' ? activeCluster.filter(pid => pid && !selfOrigins.has(pid)) : [],
      })
      if (!fact) return { ok: false, error: '条目无效或包含敏感凭据' }
      ws.facts.push(fact)
      if (ws.facts.length > FACTS_CAP) ws.facts = ws.facts.slice(-FACTS_CAP)
      return { ok: true, fact }
    }
    const target = ws.facts.find(f => f.id === id)
    if (!target) return { ok: false, error: '未找到该记忆条目' }
    if (op === 'remove') {
      ws.facts = ws.facts.filter(f => f.id !== id)
      return { ok: true }
    }
    if (op === 'pin') {
      target.pinned = Boolean(pinned)
      target.updatedAt = Date.now()
      return { ok: true, fact: target }
    }
    if (op === 'edit') {
      const clean = clamp(text, FACT_TEXT_MAX)
      if (!clean || secretLike(clean)) return { ok: false, error: '内容无效或包含敏感凭据' }
      target.text = clean
      if (category) target.category = category
      target.updatedAt = Date.now()
      return { ok: true, fact: target }
    }
    return { ok: false, error: '未知操作: ' + op }
  })
}


export function recordWorkspaceAlertEvent(rootSessionId, spec = {}) {
  return applyRecordWorkspaceAlertEvent(rootSessionId, spec, { mutateChiefState, ensureWorkspace })
}

export function checkManagedBudgetBeforeCall(rootSessionId, reasonKind = '') {
  return applyCheckManagedBudgetBeforeCall(rootSessionId, reasonKind, { loadChiefState, mutateChiefState, ensureWorkspace, pushAuditToWs })
}

export function recordChiefLlmUsage(rootSessionId, {
  reasonKind = '',
  modelRef = '',
  inputTokens = 0,
  outputTokens = 0,
  estimated = false,
  ok = true,
} = {}) {
  return applyRecordChiefLlmUsage(rootSessionId, { reasonKind, modelRef, inputTokens, outputTokens, estimated, ok }, { mutateChiefState, ensureWorkspace, pushAuditToWs })
}

export function setBubbleHarnessMembership(rootId, { provider, label = '', role = '', joined = true } = {}) {
  return applySetBubbleHarnessMembership(rootId, { provider, label, role, joined }, { mutateChiefState, ensureWorkspace, pushAuditToWs })
}

export function setBubbleManualLock(rootId, { locked = false, reason = '' } = {}) {
  return applySetBubbleManualLock(rootId, { locked, reason }, { mutateChiefState, ensureWorkspace, pushAuditToWs })
}
