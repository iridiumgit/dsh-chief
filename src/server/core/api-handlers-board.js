/**
 * HTTP API route handlers (board) extracted from api-routes.js.
 */
import { getExternalMemoryRuntimeStatus } from '../memory/external-memory.js'
import { extractAgentModelRef } from './chief-models.js'
import {
  getTeamMembers,
  normalizeTeamMember,
  getWorkspaceTeamPresets,
  getWorkspaceTeamFormation,
  getWorkspaceTeamCategories,
  getWorkspaceTeamPresetRevision,
  TEAM_MEMBER_EFFORTS,
  redactExternalMemoryConfigForUi,
  redactTtsConfigForUi,
  redactSttConfigForUi,
} from './state-schema.js'
import {
  normalizeTeamPreset,
  normalizePresetCategory,
  normalizeTeamFormation,
  presetToTransferDocument,
  parsePresetTransfer,
  mergePresetPreservingRuntime,
  findTeamPreset,
  builtinTeamPresetSeed,
} from './team-presets.js'

/** Real provider/model catalog for the preset editor; never invents a route. */
function buildTeamPresetCatalog(runtime) {
  const providers = []
  const models = []
  try {
    const llm = runtime && runtime.get('llm')
    const rows = llm && typeof llm.listProviders === 'function' ? llm.listProviders() : []
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row) continue
      const id = typeof row === 'string' ? row : row.id
      if (!id) continue
      providers.push({ id, label: (typeof row === 'object' && (row.label || row.name)) || id })
      const list = typeof row === 'object' && Array.isArray(row.models) ? row.models : []
      for (const m of list) {
        const mid = typeof m === 'string' ? m : (m && (m.id || m.model))
        if (mid) models.push({ provider: id, id: String(mid), label: String((m && m.label) || mid) })
      }
    }
  } catch {}
  if (!providers.length) providers.push({ id: 'magpie', label: 'Magpie' })
  if (!models.length) models.push({ provider: 'magpie', id: 'group/4.1f', label: 'group/4.1f' })
  return { providers, models }
}
import { renderDigest } from '../memory/digest.js'
import { memorySections, renderMemoryDigest } from '../memory/memory.js'
import {
  loadChiefState,
  resolveWorkspaceConfig,
  getLinkedCluster,
  proposeBoundToChief,
} from './chief.js'
import { getChiefActiveWork, getMissionWorkspace, resolveMissionKey, mutateChiefState, summarizeLlmLedger } from './chief-state.js'
import { resolveProjectKey, getArchiveMeta, getThreeTierArchiveCounts } from '../memory/archives.js'
import { evaluateColdResumeStateSync } from '../extensions/hygiene-cold-compact.js'
import { computeSubagentRetirementStatus } from '../extensions/hygiene-subagent-retire.js'
import { DEFAULT_CHIEF_PERMISSION_MODE, HUMAN_BOUNDS_CONFIRM_TOKEN, listGuardWalls } from '../chief-executor.js'
import {
  BACKEND_BUILD,
  emptyBoard,
  normalizeBoundFieldName,
  guardCount,
  safe,
} from '../board/board-schema.js'

export async function handleSnapshot(ctx, req, res) {
  const { runtime, archiveTarget, boardFileFor, boardForSession, boundaries, fetchTeamTasks, getSessionContextBreakdown, makeChiefDeps, probeSubagentSupport, refreshSubagentTree, resolveAgentIdentity, resolveRootSessionId, sendJson, resolveBoundRootSid, collectDeskItemsForUi } = ctx
  try {
    let sessionId = ''
    let teamRequested = false
    let settingsView = false
    let recordsRequested = false
    let recordsRoleId = ''
    let recordsInstanceId = ''
    try {
      const params = new URL(req.url || '/', 'http://127.0.0.1').searchParams
      sessionId = params.get('session') || ''
      teamRequested = params.get('view') === 'team'
      settingsView = params.get('view') === 'team-presets'
      recordsRequested = params.get('view') === 'team-records'
      recordsRoleId = params.get('roleId') || ''
      recordsInstanceId = params.get('instanceId') || ''
    } catch {}
    const secState = loadChiefState()
    const rootSessionId = resolveRootSessionId(sessionId) || sessionId
    const rootSid = rootSessionId || 'global'
    if (teamRequested) {
      const scope = ctx.resolveTeamMemberScope?.(runtime, rootSessionId) || ''
      const readBoard = ctx.loadBoard || boardForSession
      const board = rootSessionId ? readBoard(boardFileFor(rootSessionId)) : emptyBoard()
      let presets = []
      try {
        const rows = await runtime?.get('agentPresets')?.list?.()
        if (Array.isArray(rows)) presets = rows.filter(p => p?.id && !p.broken).map(({ id, name }) => ({ id, name }))
      } catch {}
      const formation = scope ? getWorkspaceTeamFormation(secState, scope) : { mode: 'dynamic', presetId: '' }
      let roles = []
      if (scope && ctx.projectTeamMembers) {
        const instances = await ctx.getTeamRoleInstances?.(runtime, rootSessionId, {
          board, state: secState, scope, deferRoutes: true,
        })
        roles = await ctx.projectTeamMembers({ state: secState, scope, instances })
      }
      sendJson(res, 200, {
        ok: true,
        taskIds: (board.tasks || []).map(task => task.id),
        teamView: {
          presets,
          canEditMembers: Boolean(scope),
          teamPresets: scope ? getWorkspaceTeamPresets(secState, scope).map(({ id, name }) => ({ id, name })) : [],
          formation: { ...formation, revision: scope ? getWorkspaceTeamPresetRevision(secState, scope) : 0 },
          roles,
        },
      })
      return
    }
    if (recordsRequested) {
      const fn = ctx.projectTeamRecords
      if (typeof fn !== 'function') {
        sendJson(res, 501, { ok: false, error: 'monitor-not-ready' })
        return
      }
      try {
        const rootWsR = secState.workspaces && secState.workspaces[rootSid]
        const readBoard = ctx.loadBoard || boardForSession
        const board = rootSessionId ? readBoard(boardFileFor(rootSessionId)) : emptyBoard()
        const result = await fn({
          sessionId: rootSid,
          roleId: recordsRoleId,
          instanceId: recordsInstanceId,
          board,
          mailbox: (rootWsR?.mailbox || []).slice(-24),
          instances: typeof ctx.getTeamRoleInstances === 'function'
            ? await ctx.getTeamRoleInstances(runtime, rootSid, { board, state: secState, readRoutes: false })
            : [],
        })
        sendJson(res, 200, { ok: true, teamRecords: result })
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err && err.message ? err.message : '团队记录读取失败。' })
      }
      return
    }
    if (settingsView) {
      const scope = ctx.resolveTeamMemberScope?.(runtime, sessionId) || ''
      let agentPresets = []
      try {
        const rows = await runtime?.get('agentPresets')?.list?.()
        if (Array.isArray(rows)) agentPresets = rows.filter(p => p?.id && !p.broken).map(({ id, name }) => ({ id, name }))
      } catch {}
      const catalog = buildTeamPresetCatalog(runtime)
      sendJson(res, 200, {
        ok: true,
        teamPresetView: {
          teamPresets: scope ? getWorkspaceTeamPresets(secState, scope) : [],
          categories: scope
            ? getWorkspaceTeamCategories(secState, scope)
            : [{ id: 'plugin', name: '插件内置', builtin: true }],
          agentPresets,
          providers: catalog.providers,
          revision: scope ? getWorkspaceTeamPresetRevision(secState, scope) : 0,
          canEdit: Boolean(scope),
        },
      })
      return
    }
    const board = sessionId ? boardForSession(boardFileFor(sessionId)) : emptyBoard()
    const subagents = sessionId ? await refreshSubagentTree(runtime, sessionId, board, { shareRead: true }) : []
    const agentIdentity = sessionId ? resolveAgentIdentity(runtime, sessionId) : null
    const cluster = getLinkedCluster(secState, rootSid)
    let pendingSuggestions = 0
    let factsCount = 0
    let mailboxCount = 0
    for (const cid of cluster) {
      const ws = secState.workspaces && secState.workspaces[cid]
      const rws = getMissionWorkspace(secState, cid)
      if (ws) {
        if (Array.isArray(ws.suggestions)) pendingSuggestions += ws.suggestions.filter(s => s.status === 'pending').length
        if (Array.isArray(ws.mailbox)) mailboxCount += ws.mailbox.length
      }
      if (rws && Array.isArray(rws.facts)) factsCount += rws.facts.length
    }
    let followModelRef = ''
    try {
      const agentsSvc = runtime && runtime.get('agents')
      const agDirect = agentsSvc && typeof agentsSvc.get === 'function' ? agentsSvc.get(sessionId) : null
      const agRoot = agentsSvc && typeof agentsSvc.get === 'function' && rootSid && rootSid !== sessionId ? agentsSvc.get(rootSid) : null
      followModelRef = extractAgentModelRef(agDirect) || extractAgentModelRef(agRoot) || ''
      if (!followModelRef) {
        const defSel = runtime && runtime.get('agentDefaultModel')?.currentSelection?.()
        if (defSel && defSel.provider && defSel.model && !String(defSel.provider).startsWith('local-agent')) {
          followModelRef = `${defSel.provider}/${defSel.model}`
        }
      }
    } catch {}
    const effCfg = resolveWorkspaceConfig(secState, rootSid)
    let pinnedModelRef = effCfg.modelRef || ''
    if (pinnedModelRef) {
      try {
        const llmSvc = runtime && runtime.get('llm')
        if (llmSvc && typeof llmSvc.listProviders === 'function') {
          const provs = new Set((llmSvc.listProviders() || []).map(p => p && p.id).filter(Boolean))
          const pName = pinnedModelRef.split('/')[0]
          if (provs.size > 0 && !provs.has(pName)) pinnedModelRef = ''
        }
      } catch {}
    }
    const rootWs = secState.workspaces && secState.workspaces[rootSid]
    const riverWs = getMissionWorkspace(secState, rootSid)
    const tacticalModes = effCfg.tacticalModes || {}
    const flippedIds = (riverWs && Array.isArray(riverWs.flippedPrecipitatedIds)) ? riverWs.flippedPrecipitatedIds.slice() : []
    const boundRootSid = resolveBoundRootSid(sessionId)
    const logicalArchSid = resolveMissionKey(boundRootSid || rootSid)
    const sessionArchOpt = archiveTarget(runtime, boundRootSid, { cabinetId: board.activeCabinetId, vaultScope: 'session' })
    const extProjectKey = resolveProjectKey(sessionArchOpt.cwd || '')
    const extMemoryRedacted = redactExternalMemoryConfigForUi(effCfg.externalMemory)
    const extMemoryStatus = getExternalMemoryRuntimeStatus(effCfg.externalMemory, {
      sessionId: rootSid,
      workspaceCwd: sessionArchOpt.cwd || '',
      projectKey: extProjectKey,
    })
    const archiveMeta = {
      ...getArchiveMeta(logicalArchSid || boundRootSid, sessionArchOpt),
      counts: getThreeTierArchiveCounts(logicalArchSid || boundRootSid, flippedIds, sessionArchOpt),
    }
    const hostCompat = probeSubagentSupport(runtime)
    const contextUsage = sessionId ? getSessionContextBreakdown(runtime, sessionId) : null
    const chiefDeps = typeof makeChiefDeps === 'function'
      ? makeChiefDeps(runtime)
      : {
          runtime,
          hostState: ctx.deps && ctx.deps.hostState,
          resolveRootSessionId,
          boardForSession,
          boardFileFor,
          getSessionContextBreakdownSync: (s, ag) => getSessionContextBreakdown(runtime, s, ag),
        }
    const coldResume = sessionId
      ? evaluateColdResumeStateSync(chiefDeps, { sessionId: rootSid, usage: contextUsage, state: secState, board })
      : null
    const retireInfo = sessionId
      ? computeSubagentRetirementStatus(chiefDeps, { sessionId: rootSid, state: secState, board })
      : { completedAllCount: 0, completedRetirableCount: 0, archivedCount: 0, archivedSubagents: [] }
    const extBus = ctx.deps && ctx.deps.hostState && ctx.deps.hostState.extensionBus
    const extensionsMeta = extBus && typeof extBus.getStatusSummary === 'function'
      ? extBus.getStatusSummary(rootSid)
      : {
          apiVersion: 'dsh-chief.extension/v1',
          satellitesCount: 0,
          activeSatellitesCount: 0,
          contextProvidersCount: 0,
          allDisconnected: Boolean(effCfg.extensions && effCfg.extensions.allDisconnected),
          presenceMode: (effCfg.extensions && effCfg.extensions.presenceDnd) ? 'dnd' : (effCfg.runMode === 'managed' ? 'away' : (effCfg.runMode === 'patrol' ? 'working' : 'casual')),
          presenceDnd: Boolean(effCfg.extensions && effCfg.extensions.presenceDnd),
          extContextMaxTokens: (effCfg.extensions && effCfg.extensions.extContextMaxTokens) || 1500,
        }
    const rawLiveAct = (ctx.deps && ctx.deps.hostState && ctx.deps.hostState.liveToolActivity instanceof Map && rootSid)
      ? ctx.deps.hostState.liveToolActivity.get(rootSid)
      : null
    const liveToolActivity = rawLiveAct
      ? {
          running: Boolean(rawLiveAct.running),
          toolCalls: Number(rawLiveAct.toolCalls) || 0,
          editedFilesCount: Array.isArray(rawLiveAct.editedFiles) ? rawLiveAct.editedFiles.length : 0,
          recentFiles: Array.isArray(rawLiveAct.editedFiles) ? rawLiveAct.editedFiles.slice(-3) : [],
          lastTool: String(rawLiveAct.lastTool || ''),
          lastTarget: String(rawLiveAct.lastTarget || ''),
          lastCommand: String(rawLiveAct.lastCommand || ''),
          lastResultOk: rawLiveAct.lastResultOk !== false,
          updatedAt: Number(rawLiveAct.updatedAt) || 0,
          endedAt: Number(rawLiveAct.endedAt) || 0,
        }
      : null
    sendJson(res, 200, {
      ok: true,
      board,
      subagents,
      agentIdentity,
      teamTasks: sessionId ? fetchTeamTasks(runtime, { id: sessionId }) : undefined,
      boundaries: boundaries(runtime, sessionId),
      hostCompat,
      chiefMeta: {
        backendBuild: BACKEND_BUILD,
        hostCompat,
        chiefName: effCfg.chiefName || '',
        chatterMode: effCfg.chatterMode || 'keypoint',
        sessionEnabled: Boolean(effCfg.sessionEnabled),
        defaultAutoEnableSessions: Boolean(effCfg.defaultAutoEnableSessions),
        globalSafetyGuardEnabled: effCfg.globalSafetyGuardEnabled !== false,
        sessionSafetyGuardEnabled: effCfg.sessionSafetyGuardEnabled !== false,
        externalMemory: extMemoryRedacted,
        externalMemoryStatus: extMemoryStatus,
        paceMode: effCfg.paceMode || 'manual',
        runMode: effCfg.runMode || 'off',
        managedIdleTimeoutMs: effCfg.managedIdleTimeoutMs || 15 * 60 * 1000,
        notifyEnabled: effCfg.notifyEnabled !== false,
        notifySound: Boolean(effCfg.notifySound),
        tts: redactTtsConfigForUi(effCfg.tts),
        stt: redactSttConfigForUi(effCfg.stt),
        uiLang: effCfg.uiLang || 'auto',
        managedBudgetMaxCalls: effCfg.managedBudgetMaxCalls ?? 30,
        managedBudgetMaxTokens: effCfg.managedBudgetMaxTokens ?? 300000,
        llmLedgerSummary: summarizeLlmLedger(rootWs && rootWs.llmLedger, effCfg),
        alertEvents: ((rootWs && Array.isArray(rootWs.alertEvents)) ? rootWs.alertEvents : []).slice(-10),
        thinkingEffort: effCfg.thinkingEffort || 'auto',
        teamEffortMode: effCfg.teamEffortMode || 'auto',
        lockedModelEfforts: effCfg.lockedModelEfforts || {},
        stopped: Boolean(effCfg.stopped || effCfg.paceMode === 'stopped'),
        permissionMode: effCfg.permissionMode || DEFAULT_CHIEF_PERMISSION_MODE,
        capabilities: effCfg.capabilities || {},
        policyPluginsCount: Array.isArray(effCfg.policyPlugins) ? effCfg.policyPlugins.length : 0,
        chiefRiskAcknowledged: Boolean(effCfg.chiefRiskVerified),
        pendingApprovalsCount: ((rootWs && Array.isArray(rootWs.pendingApprovals)) ? rootWs.pendingApprovals : []).filter(a => a && a.status === 'pending').length,
        hasPendingElevation: Boolean(rootWs && rootWs.pendingElevation && rootWs.pendingElevation.status === 'pending'),
        auditLog: ((rootWs && Array.isArray(rootWs.auditLog)) ? rootWs.auditLog : []).slice(-50).reverse(),
        autoPilot: Boolean(effCfg.autoPilot),
        tacticalModes,
        runtimeGuard: (rootWs && rootWs.runtimeGuard) || {},
        flippedCount: flippedIds.length,
        modelRef: pinnedModelRef,
        followModelRef,
        resolvedModelRef: pinnedModelRef || followModelRef || '',
        pendingSuggestions,
        factsCount,
        mailboxCount,
        linkedPeersCount: Math.max(0, cluster.length - 1),
        activeWork: getChiefActiveWork(rootSid),
        liveToolActivity,
        contextUsage,
        coldResume,
        archivedSubagents: retireInfo.archivedSubagents,
        hygieneStatus: {
          completedAllCount: retireInfo.completedAllCount,
          completedRetirableCount: retireInfo.completedRetirableCount,
          archivedCount: retireInfo.archivedCount,
        },
        extensions: effCfg.extensions,
        extensionsMeta,
        missionMeta: (ctx.deps && typeof ctx.deps.buildMissionMetaForSnapshot === 'function')
          ? ctx.deps.buildMissionMetaForSnapshot(runtime, sessionId || rootSid)
          : null,
      },
      archiveMeta,
      deskItems: boundRootSid ? collectDeskItemsForUi(runtime, boundRootSid, board.activeCabinetId) : [],
      guardWalls: listGuardWalls({ cwd: sessionArchOpt.cwd }),
    })
  } catch (error) {
    sendJson(res, 500, { ok: false, error: String(error && error.message ? error.message : error) })
  }
}

export async function handleDigest(ctx, req, res) {
  const { runtime, boardFileFor, boardForSession, collectDigestArchiveContext, fetchTeamTasks, linkedPeersForSession, loadBoard, refreshSubagentTree, resolveAgentIdentity, resolveRootSessionId, sendJson } = ctx
  try {
    let sessionId = ''
    try {
      sessionId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('session') || ''
    } catch {}
    const board = sessionId ? loadBoard(boardFileFor(sessionId)) : emptyBoard()
    const fullBoard = sessionId ? boardForSession(boardFileFor(sessionId)) : board
    const subagents = sessionId ? await refreshSubagentTree(runtime, sessionId, fullBoard) : []
    const agentIdentity = sessionId ? resolveAgentIdentity(runtime, sessionId) : null
    const rootSid = resolveRootSessionId(sessionId) || sessionId
    const linked = linkedPeersForSession(runtime, rootSid)
    const archCtx = collectDigestArchiveContext(runtime, rootSid, fullBoard.activeCabinetId)
    const rawLiveAct = (ctx.deps && ctx.deps.hostState && ctx.deps.hostState.liveToolActivity instanceof Map && rootSid)
      ? ctx.deps.hostState.liveToolActivity.get(rootSid)
      : null
    const liveToolActivity = rawLiveAct
      ? {
          running: Boolean(rawLiveAct.running),
          toolCalls: Number(rawLiveAct.toolCalls) || 0,
          editedFilesCount: Array.isArray(rawLiveAct.editedFiles) ? rawLiveAct.editedFiles.length : 0,
          recentFiles: Array.isArray(rawLiveAct.editedFiles) ? rawLiveAct.editedFiles.slice(-3) : [],
          lastTool: String(rawLiveAct.lastTool || ''),
          lastTarget: String(rawLiveAct.lastTarget || ''),
          lastCommand: String(rawLiveAct.lastCommand || ''),
          lastResultOk: rawLiveAct.lastResultOk !== false,
          updatedAt: Number(rawLiveAct.updatedAt) || 0,
          endedAt: Number(rawLiveAct.endedAt) || 0,
        }
      : null
    sendJson(res, 200, {
      ok: true,
      digest: renderDigest(fullBoard, {
        subagents,
        agentIdentity,
        teamTasks: sessionId ? fetchTeamTasks(runtime, { id: sessionId }) : undefined,
        takenOutArchives: archCtx.takenOutArchives,
        sessionHookedArchives: archCtx.sessionHookedArchives,
        desktopUsedTokens: archCtx.desktopUsedTokens,
        smartCompactActive: archCtx.smartCompactActive,
        chiefPermissionMode: archCtx.chiefPermissionMode,
        linkedPeersCount: linked.linkedPeersCount,
        linkedPeersProgress: linked.linkedPeersProgress,
      }),
      sessions: board.sessions || {},
      updatedAt: board.updatedAt,
    })
  } catch (error) {
    sendJson(res, 500, { ok: false, error: String(error && error.message ? error.message : error) })
  }
}

export async function handleMemory(ctx, req, res) {
  const { boardFileFor, loadBoard, sendJson } = ctx
  let sessionId = ''
  try {
    sessionId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('session') || ''
  } catch {}
  const board = sessionId ? loadBoard(boardFileFor(sessionId)) : emptyBoard()
  sendJson(res, 200, {
    ok: true,
    sections: memorySections(board, 8),
    count: (board.memory || []).length,
    digest: renderMemoryDigest(board, 400),
    settings: board.settings || {},
    updatedAt: board.updatedAt,
  })
}

export async function handleTransfer(ctx, req, res) {
  const { runtime, transferChief, sendJson, readBody } = ctx
  try {
    const body = await readBody(req)
    const result = await transferChief(runtime, body, typeof body.session === 'string' ? body.session : '')
    sendJson(res, result.ok ? 200 : 400, result)
  } catch (error) {
    sendJson(res, 400, { ok: false, error: String(error && error.message ? error.message : error) })
  }
}

export async function handleSessions(ctx, req, res) {
  const { runtime, boardFileFor, loadBoard, readPending, sessionName, transcriptTimes, sendJson } = ctx
  let sessionId = ''
  try {
    sessionId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('session') || ''
  } catch {}
  const agents = runtime.get('agents')
  const own = loadBoard(boardFileFor(sessionId))
  const shared = loadBoard()
  const fresher = (a, b) => ((a && a.lastSeen) || 0) >= ((b && b.lastSeen) || 0) ? a : b
  const heartbeat = id => {
    const a = (own.sessions || {})[id]
    const b = (shared.sessions || {})[id]
    return fresher(a, b) || {}
  }
  const settings = shared.settings || {}
  const list = agents && typeof agents.list === 'function' ? agents.list() : []
  const archived = safe(() => runtime.get('workspaceRegistry').archivedSessionIds, [])
  const retired = Array.isArray(archived) ? archived : []
  const live = list.filter(agent => {
    const id = String(agent.id)
    return id === sessionId || !retired.includes(id)
  })
  const touched = transcriptTimes()
  sendJson(res, 200, {
    ok: true,
    sessions: live.map(agent => {
      const id = String(agent.id)
      const row = heartbeat(id)
      const seen = row.lastSeen || touched.get(id) || 0
      return {
        id,
        name: sessionName(runtime, agent),
        turns: row.turns || 0,
        lastSeen: seen,
      }
    }),
    archived: retired.length,
    pending: readPending() ? { at: readPending().at, by: readPending().by } : null,
    autoInject: !(settings.autoInject === false),
    guardIdle: !(settings.guardIdle === false),
    guardMaxPerSession: guardCount(settings.guardMaxPerSession, 3, 0, 20),
    guardShortAnswer: guardCount(settings.guardShortAnswer, 600, 0, 10000),
  })
}

export async function handleHandoff(ctx, req, res) {
  const { runtime, boardFileFor, boardForSession, readPending, resolveEffectiveHandoff, sendJson } = ctx
  let sessionId = ''
  try {
    sessionId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('session') || ''
  } catch {}
  const board = sessionId ? boardForSession(boardFileFor(sessionId)) : emptyBoard()
  const pending = readPending()
  const hInfo = resolveEffectiveHandoff(runtime, sessionId, board)
  sendJson(res, 200, {
    ok: true,
    text: hInfo.text,
    autoText: hInfo.autoText,
    source: hInfo.source,
    isCustom: hInfo.isCustom,
    pinned: hInfo.pinned,
    pinnedAt: hInfo.pinnedAt,
    pinnedBy: hInfo.pinnedBy,
    updatedAt: hInfo.updatedAt,
    handoffAt: hInfo.handoffAt,
    syncOnDigest: hInfo.syncOnDigest,
    isIncomplete: hInfo.isIncomplete,
    isStale: hInfo.isStale,
    hasNarrativeUpdate: hInfo.hasNarrativeUpdate,
    autoInject: !((board.settings || {}).autoInject === false),
    guardIdle: !((board.settings || {}).guardIdle === false),
    pending: pending ? { at: pending.at, by: pending.by, failedTarget: pending.failedTarget || '' } : null,
  })
}

export async function handleAction(ctx, req, res) {
  const { runtime, archiveTarget, boardFileFor, boardForSession, boundaries, executeSubagentAction, makeChiefDeps, refreshSubagentTree, runAction, sendJson, readBody, markSessionActivated, requirePost } = ctx
  if (!requirePost(req, res)) return
  try {
    const body = await readBody(req)
    const sessionId = body && typeof body.session === 'string' ? body.session : ''
    const actName = body && typeof body.action === 'string' ? body.action : ''
    const isPresetAction = actName === 'team.formation.set'
      || actName === 'team.category.save'
      || actName === 'team.category.remove'
      || actName.startsWith('team.preset.')
      || actName.startsWith('team.catalog.')
    if (isPresetAction) {
      const scope = ctx.resolveTeamMemberScope?.(runtime, sessionId) || ''
      if (!scope) return sendJson(res, 400, { ok: false, error: '当前会话未绑定 DSH 工作区。' })
      const stat = loadChiefState()
      const revision = getWorkspaceTeamPresetRevision(stat, scope)
      const bodyRevision = Number.isFinite(Number(body.revision)) ? Number(body.revision) : null
      const readOnly = actName === 'team.catalog.models' || actName === 'team.catalog.efforts' || actName === 'team.preset.export'
      if (!readOnly && bodyRevision !== null && bodyRevision !== revision) {
        return sendJson(res, 409, { ok: false, error: '团队预设已被其他窗口修改，请刷新后重试。', revision })
      }
      if (actName === 'team.catalog.models') {
        const catalog = buildTeamPresetCatalog(runtime)
        const provider = typeof body.provider === 'string' ? body.provider : ''
        const models = provider ? catalog.models.filter(row => row.provider === provider) : catalog.models
        return sendJson(res, 200, { ok: true, provider, models, providers: catalog.providers })
      }
      if (actName === 'team.catalog.efforts') {
        return sendJson(res, 200, { ok: true, efforts: Array.isArray(TEAM_MEMBER_EFFORTS) ? TEAM_MEMBER_EFFORTS.slice() : [] })
      }
      if (actName === 'team.preset.export') {
        const hit = findTeamPreset(getWorkspaceTeamPresets(stat, scope), String(body.id || '').trim())
        if (!hit) return sendJson(res, 404, { ok: false, error: '团队预设不存在。' })
        return sendJson(res, 200, { ok: true, json: JSON.stringify(presetToTransferDocument(hit), null, 2), name: hit.name })
      }
      if (actName === 'team.preset.import' && body.mode === 'preview') {
        const raw = typeof body.json === 'string' ? body.json : JSON.stringify(body.document || null)
        const parsed = parsePresetTransfer(raw)
        if (!parsed.ok) return sendJson(res, 400, { ok: false, error: parsed.error })
        const preview = parsed.preset
        if (typeof body.asName === 'string' && body.asName.trim()) preview.name = body.asName.trim().slice(0, 80)
        const existing = getWorkspaceTeamPresets(stat, scope)
        return sendJson(res, 200, {
          ok: true,
          preview: true,
          preset: preview,
          version: parsed.version,
          conflicts: {
            name: existing.some(row => row.name === preview.name),
            id: existing.some(row => row.id === preview.id),
          },
        })
      }
      try {
        const out = mutateChiefState(state => {
          const rows = getWorkspaceTeamPresets(state, scope).slice()
          state.config.teamPresetSuppressed = state.config.teamPresetSuppressed || {}
          state.config.teamPresetCategories = state.config.teamPresetCategories || {}
          const suppressed = Array.isArray(state.config.teamPresetSuppressed[scope]) ? state.config.teamPresetSuppressed[scope].slice() : []
          const categories = Array.isArray(state.config.teamPresetCategories[scope]) ? state.config.teamPresetCategories[scope].slice() : []
          const unsuppress = id => {
            const i = suppressed.indexOf(id)
            if (i >= 0) suppressed.splice(i, 1)
            state.config.teamPresetSuppressed[scope] = suppressed
          }
          const bump = () => {
            state.config.teamPresetRevisions = state.config.teamPresetRevisions || {}
            state.config.teamPresetRevisions[scope] = getWorkspaceTeamPresetRevision(state, scope) + 1
            return state.config.teamPresetRevisions[scope]
          }
          const commit = (nextRows, removedId) => {
            state.config.teamPresetLibraries = state.config.teamPresetLibraries || {}
            state.config.teamPresetLibraries[scope] = nextRows
            if (removedId && builtinTeamPresetSeed(removedId) && !suppressed.includes(removedId)) suppressed.push(removedId)
            state.config.teamPresetSuppressed[scope] = suppressed
            state.config.teamFormations = state.config.teamFormations || {}
            state.config.teamFormations[scope] = normalizeTeamFormation(state.config.teamFormations[scope], nextRows)
          }
          if (actName === 'team.preset.save') {
            const preset = normalizeTeamPreset(body.preset)
            if (!preset) throw new Error('团队预设名称或成员格式不合法。')
            if (!preset.members.length) throw new Error('至少需要一个成员角色。')
            const rawNames = (Array.isArray(body.preset && body.preset.members) ? body.preset.members : [])
              .map(m => String((m && m.name) || '').trim().toLowerCase()).filter(Boolean)
            if (new Set(rawNames).size !== rawNames.length) throw new Error('存在重复角色。')
            const originalId = String(body.originalId || '').trim()
            const idx = originalId ? rows.findIndex(row => row.id === originalId) : -1
            if (originalId && idx < 0) throw new Error('团队预设已移除或改名，请刷新后重试。')
            if (!originalId && rows.some(row => row.id === preset.id)) preset.id = 'preset-' + Math.random().toString(36).slice(2, 10)
            preset.builtin = idx >= 0 ? Boolean(rows[idx].builtin) : false
            preset.revision = (idx >= 0 ? rows[idx].revision || 0 : 0) + 1
            unsuppress(preset.id)
            if (idx >= 0) rows[idx] = preset
            else {
              if (rows.length >= 64) throw new Error('团队预设数量已达上限。')
              rows.push(preset)
            }
            commit(rows)
            return { teamPresets: rows, revision: bump(), saved: preset.id }
          }
          if (actName === 'team.preset.remove') {
            const id = String(body.id || '').trim()
            const idx = rows.findIndex(row => row.id === id)
            if (idx < 0) throw new Error('团队预设不存在。')
            rows.splice(idx, 1)
            commit(rows, id)
            return { teamPresets: rows, revision: bump(), removed: id }
          }
          if (actName === 'team.preset.import') {
            const raw = typeof body.json === 'string' ? body.json : JSON.stringify(body.document || null)
            const parsed = parsePresetTransfer(raw)
            if (!parsed.ok) throw new Error(parsed.error)
            const preset = parsed.preset
            if (typeof body.asName === 'string' && body.asName.trim()) preset.name = body.asName.trim().slice(0, 80)
            const mode = body.mode === 'overwrite' ? 'overwrite' : 'new'
            if (mode === 'overwrite') {
              const targetId = String(body.id || '').trim() || ((rows.find(row => row.name === preset.name) || {}).id || '')
              const idx = rows.findIndex(row => row.id === targetId)
              if (idx < 0) throw new Error('要覆盖的团队预设不存在。')
              const merged = mergePresetPreservingRuntime(preset, rows[idx])
              merged.id = rows[idx].id
              merged.builtin = Boolean(rows[idx].builtin)
              unsuppress(merged.id)
              rows[idx] = merged
              commit(rows)
              return { teamPresets: rows, revision: bump(), imported: merged.id, version: parsed.version }
            }
            if (rows.some(row => row.name === preset.name)) throw new Error('已有同名团队，可选择覆盖或改名新建。')
            if (rows.length >= 64) throw new Error('团队预设数量已达上限。')
            rows.push(preset)
            commit(rows)
            return { teamPresets: rows, revision: bump(), imported: preset.id, version: parsed.version }
          }
          if (actName === 'team.preset.restore') {
            const id = String(body.id || '').trim()
            const seed = builtinTeamPresetSeed(id)
            if (!seed) throw new Error('只能恢复插件内置预设。')
            const idx = rows.findIndex(row => row.id === id)
            const merged = idx >= 0 ? mergePresetPreservingRuntime(seed, rows[idx]) : seed
            merged.builtin = true
            if (idx >= 0) rows[idx] = merged
            else rows.push(merged)
            unsuppress(id)
            commit(rows)
            return { teamPresets: rows, revision: bump(), restored: id }
          }
          if (actName === 'team.category.save') {
            const category = normalizePresetCategory(body.category || { id: body.id, name: body.name })
            if (!category) throw new Error('分类名称不能为空。')
            if (category.id === 'plugin') throw new Error('内置分类不可修改。')
            const idx = categories.findIndex(row => row.id === category.id)
            if (idx >= 0) categories[idx] = { ...categories[idx], name: category.name }
            else categories.push(category)
            state.config.teamPresetCategories[scope] = categories
            return { categories, revision: bump() }
          }
          if (actName === 'team.category.remove') {
            const id = String(body.id || '').trim()
            if (!id || id === 'plugin') throw new Error('内置分类不可删除。')
            const next = categories.filter(row => row.id !== id)
            state.config.teamPresetCategories[scope] = next
            return { categories: next, revision: bump() }
          }
          if (actName === 'team.formation.set') {
            const mode = body.mode === 'fixed' ? 'fixed' : 'dynamic'
            const presetId = String(body.presetId || '').trim()
            if (mode === 'fixed' && !rows.some(row => row.id === presetId)) throw new Error('固定编制须选择一个有效的团队预设。')
            const formation = { mode, presetId: mode === 'fixed' ? presetId : '' }
            state.config.teamFormations = state.config.teamFormations || {}
            state.config.teamFormations[scope] = formation
            return { formation, revision: bump() }
          }
          throw new Error('未知的团队预设操作。')
        })
        return sendJson(res, 200, { ok: true, ...out })
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err && err.message ? err.message : '团队预设操作失败。' })
      }
    }
    if (actName === 'team.member.save' || actName === 'team.member.remove') {
      const scope = ctx.resolveTeamMemberScope?.(runtime, sessionId) || ''
      if (!scope) return sendJson(res, 400, { ok: false, error: '当前会话未绑定 DSH 工作区。' })
      const originalName = typeof body.originalName === 'string' ? body.originalName.trim() : ''
      const removing = actName === 'team.member.remove'
      const member = removing ? null : normalizeTeamMember(body.member)
      if ((!removing && !member) || (removing && !originalName)) {
        return sendJson(res, 400, { ok: false, error: '成员名须为 1–32 位小写字母、数字或连字符，以字母开头，且不能使用保留名称。' })
      }
      if (member) {
        if (body.member.effort && !member.effort) {
          return sendJson(res, 400, { ok: false, error: '无效的推理强度。' })
        }
        const error = ctx.validateTeamMemberLaunch?.(runtime?.get('subagents'), member)
        if (error) return sendJson(res, 400, { ok: false, error })
      }
      const members = mutateChiefState(state => {
        const rows = getTeamMembers(state, scope).slice()
        const index = rows.findIndex(row => row.name === originalName)
        if (originalName && index < 0) throw new Error('成员模板已移除或改名，请刷新后重试。')
        if (member && rows.some((row, i) => i !== index && row.name === member.name)) throw new Error('已有同名成员模板。')
        if (removing) rows.splice(index, 1)
        else if (index < 0) rows.push(member)
        else rows[index] = member
        state.config.teamMemberLibraries[scope] = rows
        return rows
      })
      return sendJson(res, 200, { ok: true, members })
    }
    if (actName && actName !== 'snapshot') markSessionActivated(sessionId)
    if (actName === 'bounds.propose') {
      const propRes = proposeBoundToChief(makeChiefDeps(runtime), {
        sessionId,
        by: typeof body.by === 'string' ? body.by : 'operator',
        field: normalizeBoundFieldName(body.field) || 'forbidden',
        item: typeof body.item === 'string' ? body.item : (typeof body.text === 'string' ? body.text : ''),
        items: Array.isArray(body.items) ? body.items : undefined,
        reason: typeof body.reason === 'string' ? body.reason : '',
      })
      const board = sessionId ? boardForSession(boardFileFor(sessionId)) : emptyBoard()
      const subagents = sessionId ? await refreshSubagentTree(runtime, sessionId, board) : []
      sendJson(res, propRes.ok ? 200 : 400, {
        ...propRes,
        board,
        subagents,
        boundaries: boundaries(runtime, sessionId),
      })
      return
    }
    if (actName === 'task.dispatch' || actName === 'team.steer' || actName === 'team.interrupt') {
      const subResult = await executeSubagentAction(runtime, body, null)
      sendJson(res, subResult.ok ? 200 : 400, {
        ...subResult,
        boundaries: boundaries(runtime, sessionId),
      })
      return
    }
    const result = runAction({
      ...(body && typeof body === 'object' ? body : {}),
      _callerOrigin: 'human_ui',
      _humanConfirmToken: HUMAN_BOUNDS_CONFIRM_TOKEN,
    })
    const mergedBoard = result.ok && result.board && sessionId
      ? boardForSession(boardFileFor(sessionId))
      : result.board
    const subagents = sessionId && mergedBoard ? await refreshSubagentTree(runtime, sessionId, mergedBoard) : []
    let actionCwd = process.cwd()
    try { actionCwd = archiveTarget(runtime, sessionId, { vaultScope: 'session' }).cwd || actionCwd } catch {}
    sendJson(res, result.ok ? 200 : 400, {
      ...result,
      ...(mergedBoard ? { board: mergedBoard } : {}),
      ...(Array.isArray(result.guardWalls) ? {} : { guardWalls: listGuardWalls({ cwd: actionCwd }) }),
      subagents,
      boundaries: boundaries(runtime, sessionId),
    })
  } catch (error) {
    sendJson(res, 400, { ok: false, error: String(error && error.message ? error.message : error) })
  }
}
