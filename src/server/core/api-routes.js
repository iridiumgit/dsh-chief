/**
 * api-routes.js
 *
 * Same-origin HTTP route table and request guards for the DSH Chief browser panel.
 */


import { normalizeHttpEndpointUrl } from './state-schema.js'
import { loadChiefState } from './chief.js'
import { activateChiefSession, getMissionWorkspace, resolveMissionKey } from './chief-state.js'
import {
  resolveProjectKey,
  getTakenOutArchivesForSession,
  getTakenOutGlobalForSession,
  getFlippedOutPrecipitatedForSession,
} from '../memory/archives.js'
import { API, BODY_LIMIT } from '../board/board-schema.js'
import { projectTeamMembers, projectTeamRecords } from './team-monitor.js'
import {
  handleSnapshot,
  handleDigest,
  handleMemory,
  handleTransfer,
  handleSessions,
  handleHandoff,
  handleAction,
} from './api-handlers-board.js'
import {
  handleChiefView,
  handleChiefAsk,
  handleChiefRelayArchives,
  handleChiefRelay,
  handleChiefModels,
  handleChiefConfig,
  handleChiefApproval,
  handleChiefElevation,
  handleChiefSuggestObjective,
  handleChiefRecommendCompact,
  handleChiefLink,
  handleChiefSuggestion,
  handleChiefConsolidateBounds,
} from './api-handlers-chief.js'
import {
  handleChiefFact,
  handleArchives,
  handleArchivesDetail,
  handleArchivesOrganize,
  handleArchivesDistillToGlobal,
  handleArchivesHarvest,
  handleArchivesPrecipitate,
} from './api-handlers-ext.js'
import {
  handleDiagnosticsSnapshot,
  handleBundleExport,
  handleBundlePreviewImport,
  handleBundleImport,
  handleBundleRollback,
} from './api-handlers-portability.js'
import {
  handleHygieneColdCompact,
  handleHygieneRetireSubagents,
  handleExtensionsStatus,
  handleExtensionsControl,
} from './api-handlers-v260.js'
import {
  handleMissions,
  handleSttProbe,
} from './api-handlers-v300.js'

export function createApiRoutes(deps) {

  const archiveTarget = (...args) => deps.archiveTarget(...args)
  const boardFile = (...args) => deps.boardFile(...args)
  const boardFileFor = (...args) => deps.boardFileFor(...args)
  const boardForSession = (...args) => deps.boardForSession(...args)
  const boundaries = (...args) => deps.boundaries(...args)
  const collectDigestArchiveContext = (...args) => deps.collectDigestArchiveContext(...args)
  const executeSubagentAction = (...args) => deps.executeSubagentAction(...args)
  const fetchTeamTasks = (...args) => deps.fetchTeamTasks(...args)
  const getSessionContextBreakdown = (...args) => deps.getSessionContextBreakdown(...args)
  const linkedPeersForSession = (...args) => deps.linkedPeersForSession(...args)
  const loadBoard = (...args) => deps.loadBoard(...args)
  const makeChiefDeps = (...args) => deps.makeChiefDeps(...args)
  const probeSubagentSupport = (...args) => deps.probeSubagentSupport(...args)
  const readPending = (...args) => deps.readPending(...args)
  const refreshSubagentTree = (...args) => deps.refreshSubagentTree(...args)
  const resolveAgentIdentity = (...args) => deps.resolveAgentIdentity(...args)
  const resolveEffectiveHandoff = (...args) => deps.resolveEffectiveHandoff(...args)
  const resolveRootSessionId = (...args) => deps.resolveRootSessionId(...args)
  const runAction = (...args) => deps.runAction(...args)
  const saveBoard = (...args) => deps.saveBoard(...args)
  const sessionName = (...args) => deps.sessionName(...args)
  const transcriptTimes = (...args) => deps.transcriptTimes(...args)
  const transferChief = (...args) => deps.transferChief(...args)
  const withBoardLock = (...args) => deps.withBoardLock(...args)

  /* ---------------------------------------------------------------------- routes */

  function sendJson(res, status, value) {
    const body = JSON.stringify(value)
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(body)
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', chunk => {
        size += chunk.length
        if (size > BODY_LIMIT) {
          reject(new Error('body too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        if (!text) return resolve({})
        try {
          resolve(JSON.parse(text))
        } catch (error) {
          reject(error)
        }
      })
      req.on('error', reject)
    })
  }

  function resolveArchiveHttpScope(raw) {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
    if (s === 'global') return 'global'
    if (s === 'precipitated' || s === 'cold' || s === 'vault') return 'precipitated'
    return 'session'
  }

  function resolveBoundRootSid(sessionId = '') {
    const raw = String(sessionId || '').trim()
    if (!raw || raw === 'global') return ''
    const root = String(resolveRootSessionId(raw) || raw).trim()
    return (!root || root === 'global') ? '' : root
  }

  function markSessionActivated(sessionId = '') {
    const root = resolveBoundRootSid(sessionId)
    if (root) activateChiefSession(root, { force: true })
  }

  function collectDeskItemsForUi(runtime, rootId, cabinetId = '') {
    if (!rootId) return []
    const logicalRoot = resolveMissionKey(rootId)
    const targetOpt = archiveTarget(runtime, rootId, { cabinetId, vaultScope: 'session' })
    const estTokens = (it) => Math.max(24, Math.round((String((it && it.title) || '').length + String((it && it.summary) || '').length + String((it && it.body) || '').length) / 2.6))
    const out = []
    try {
      for (const it of getTakenOutArchivesForSession(logicalRoot, targetOpt)) {
        out.push({ id: it.id, scope: 'session', title: it.title, summary: it.summary || '', folder: it.folder || 'inbox', paperclip: it.paperclip || 'silver', tokens: estTokens(it) })
      }
    } catch {}
    try {
      const gOpt = archiveTarget(runtime, rootId, { cabinetId: '', vaultScope: 'global' })
      for (const it of getTakenOutGlobalForSession(logicalRoot, gOpt)) {
        out.push({ id: it.id, scope: 'global', title: it.title, summary: it.summary || '', folder: it.folder || 'coords', paperclip: it.paperclip || 'silver', tokens: estTokens(it) })
      }
    } catch {}
    try {
      const st = loadChiefState()
      const ws = getMissionWorkspace(st, rootId)
      const flippedIds = ws && Array.isArray(ws.flippedPrecipitatedIds) ? ws.flippedPrecipitatedIds : []
      if (flippedIds.length) {
        const pk = resolveProjectKey(targetOpt.cwd)
        for (const it of getFlippedOutPrecipitatedForSession(pk, logicalRoot, true, targetOpt)) {
          out.push({ id: it.id, scope: 'precipitated', title: it.title, summary: it.summary || '', folder: it.category || 'contracts', paperclip: 'gold', tokens: estTokens(it) })
        }
      }
    } catch {}
    return out
  }

  function routeTable(runtime, webCtx = null) {
    const admittedPeers = new WeakMap()

    const isUsableConnection = (c) => Boolean(
      c && (typeof c === 'object' || typeof c === 'function')
      && (typeof c.requestRejection === 'function' || typeof c.admit === 'function'),
    )

    const describeUnusableConnection = (conn) => {
      if (!conn || (typeof conn !== 'object' && typeof conn !== 'function')) return 'connection=' + String(conn)
      let ctor = 'unknown'
      try { ctor = (conn.constructor && conn.constructor.name) || 'unknown' } catch {}
      let keys = ''
      try { keys = Object.keys(conn).slice(0, 12).join(',') } catch {}
      let proto = ''
      try {
        const p = Object.getPrototypeOf(conn)
        if (p && p !== Object.prototype) proto = Object.getOwnPropertyNames(p).slice(0, 12).join(',')
      } catch {}
      return `ctor=${ctor} keys=[${keys}] proto=[${proto}]`
    }

    const resolveConnectionService = () => {
      const candidates = []
      const pushTry = (fn) => {
        try {
          const val = fn()
          if (val !== undefined && val !== null) candidates.push(val)
        } catch {}
      }
      pushTry(() => (webCtx && typeof webCtx.get === 'function' ? webCtx.get('connection') : undefined))
      pushTry(() => (runtime && typeof runtime.get === 'function' ? runtime.get('connection') : undefined))
      pushTry(() => (webCtx && typeof webCtx.get === 'function' ? webCtx.get('connection', false) : undefined))
      pushTry(() => (webCtx && webCtx.root && typeof webCtx.root.get === 'function' ? webCtx.root.get('connection') : undefined))
      pushTry(() => (webCtx && webCtx.root && typeof webCtx.root.get === 'function' ? webCtx.root.get('connection', false) : undefined))
      for (const c of candidates) {
        if (isUsableConnection(c)) return c
      }
      return candidates[0] || null
    }

    const checkPrincipalAndSignal = (res, peerObj) => {
      if (peerObj.signal && typeof peerObj.signal === 'object' && peerObj.signal.aborted) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' })
        return false
      }
      if (
        peerObj.principal
        && typeof peerObj.principal === 'object'
        && peerObj.principal.kind !== undefined
        && peerObj.principal.kind !== 'owner'
      ) {
        sendJson(res, 403, { ok: false, error: 'forbidden' })
        return false
      }
      return true
    }

    const guard = (req, res) => {
      const hasReqObj = Boolean(req && typeof req === 'object')
      const peer = hasReqObj ? admittedPeers.get(req) : undefined
      if (hasReqObj) admittedPeers.delete(req)
      if (
        peer && typeof peer === 'object'
        && peer.signal && typeof peer.signal === 'object'
        && typeof peer.signal.aborted === 'boolean'
      ) {
        return checkPrincipalAndSignal(res, peer)
      }

      const connection = resolveConnectionService()
      if (connection && typeof connection.requestRejection === 'function') {
        try {
          const rejection = connection.requestRejection({ headers: (req && req.headers) || {} })
          if (rejection) {
            sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'unauthorized' : 'forbidden' })
            return false
          }
          return true
        } catch (err) {
          console.warn('[dsh-chief] request guard check failed; failing closed:', err && err.message ? err.message : err)
          sendJson(res, 403, { ok: false, error: 'forbidden (guard check failed)' })
          return false
        }
      }

      if (connection && typeof connection.admit === 'function') {
        try {
          const admission = connection.admit({
            headers: (req && req.headers) || {},
            ...(req && typeof req.url === 'string' ? { url: req.url } : {}),
            ...(req && req.socket ? { socket: req.socket } : {}),
          })
          if (!admission || typeof admission !== 'object') {
            sendJson(res, 403, { ok: false, error: 'forbidden (guard unavailable)' })
            return false
          }
          if ('rejection' in admission && admission.rejection) {
            const code = Number(admission.rejection) || 403
            sendJson(res, code, { ok: false, error: code === 401 ? 'unauthorized' : 'forbidden' })
            return false
          }
          if (admission.peer && typeof admission.peer === 'object') {
            return checkPrincipalAndSignal(res, admission.peer)
          }
          sendJson(res, 403, { ok: false, error: 'forbidden' })
          return false
        } catch (err) {
          console.warn('[dsh-chief] request guard check failed; failing closed:', err && err.message ? err.message : err)
          sendJson(res, 403, { ok: false, error: 'forbidden (guard check failed)' })
          return false
        }
      }

      console.warn('[dsh-chief] request guard unavailable; failing closed (' + describeUnusableConnection(connection) + ')')
      sendJson(res, 403, { ok: false, error: 'forbidden (guard unavailable)' })
      return false
    }

    const requirePost = (req, res) => {
      if (req && req.method !== undefined && String(req.method).toUpperCase() !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method not allowed (POST required)' })
        return false
      }
      return true
    }

    const sameNormalizedUrl = (a, b) => {
      const na = normalizeHttpEndpointUrl(a)
      const nb = normalizeHttpEndpointUrl(b)
      return !na || !nb || na === nb
    }

    const sanitizeExtMemProbeBase = (savedExt, rawCfg) => {
      const base = savedExt || {}
      const rawMem = rawCfg && rawCfg.memorySlot && typeof rawCfg.memorySlot === 'object' ? rawCfg.memorySlot : {}
      const rawMood = rawCfg && rawCfg.moodSlot && typeof rawCfg.moodSlot === 'object' ? rawCfg.moodSlot : {}
      const memChanged = Boolean(rawMem.endpoint && !sameNormalizedUrl(rawMem.endpoint, base.memorySlot && base.memorySlot.endpoint))
      const moodChanged = Boolean(rawMood.endpoint && !sameNormalizedUrl(rawMood.endpoint, base.moodSlot && base.moodSlot.endpoint))
      return {
        ...base,
        memorySlot: memChanged
          ? { ...(base.memorySlot || {}), authToken: '', authEnvVar: '' }
          : base.memorySlot,
        moodSlot: moodChanged
          ? { ...(base.moodSlot || {}), authToken: '', authEnvVar: '' }
          : base.moodSlot,
      }
    }

    const ctx = {
      deps,
      runtime,
      archiveTarget,
      boardFile,
      boardFileFor,
      boardForSession,
      boundaries,
      collectDigestArchiveContext,
      executeSubagentAction,
      fetchTeamTasks,
      getSessionContextBreakdown,
      linkedPeersForSession,
      loadBoard,
      makeChiefDeps,
      probeSubagentSupport,
      readPending,
      refreshSubagentTree,
      resolveAgentIdentity,
      resolveEffectiveHandoff,
      resolveRootSessionId,
      resolveTeamMemberScope: deps.resolveTeamMemberScope,
      projectTeamRecords: deps.projectTeamRecords || projectTeamRecords,
      projectTeamMembers: deps.projectTeamMembers || projectTeamMembers,
      getTeamRoleInstances: deps.getTeamRoleInstances,
      validateTeamMemberLaunch: deps.validateTeamMemberLaunch,
      runAction,
      saveBoard,
      sessionName,
      transcriptTimes,
      transferChief,
      withBoardLock,
      sendJson,
      readBody,
      resolveArchiveHttpScope,
      resolveBoundRootSid,
      markSessionActivated,
      collectDeskItemsForUi,
      guard,
      requirePost,
      sameNormalizedUrl,
      sanitizeExtMemProbeBase,
    }

    const routes = [
      {
        path: API + '/snapshot',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleSnapshot(ctx, req, res)
        },
      },
      {
        path: API + '/digest',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleDigest(ctx, req, res)
        },
      },
      {
        path: API + '/memory',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleMemory(ctx, req, res)
        },
      },
      {
        path: API + '/transfer',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleTransfer(ctx, req, res)
        },
      },
      {
        path: API + '/sessions',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleSessions(ctx, req, res)
        },
      },
      {
        path: API + '/handoff',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleHandoff(ctx, req, res)
        },
      },
      {
        path: API + '/action',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleAction(ctx, req, res)
        },
      },
      {
        path: API + '/chief/view',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefView(ctx, req, res)
        },
      },
      {
        path: API + '/chief/ask',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefAsk(ctx, req, res)
        },
      },
      {
        path: API + '/chief/relay-archives',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefRelayArchives(ctx, req, res)
        },
      },
      {
        path: API + '/chief/relay',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefRelay(ctx, req, res)
        },
      },
      {
        path: API + '/chief/models',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefModels(ctx, req, res)
        },
      },
      {
        path: API + '/chief/config',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefConfig(ctx, req, res)
        },
      },
      {
        path: API + '/chief/approval',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefApproval(ctx, req, res)
        },
      },
      {
        path: API + '/chief/elevation',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefElevation(ctx, req, res)
        },
      },
      {
        path: API + '/chief/suggest-objective',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefSuggestObjective(ctx, req, res)
        },
      },
      {
        path: API + '/chief/recommend-compact',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefRecommendCompact(ctx, req, res)
        },
      },
      {
        path: API + '/chief/link',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefLink(ctx, req, res)
        },
      },
      {
        path: API + '/chief/suggestion',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefSuggestion(ctx, req, res)
        },
      },
      {
        path: API + '/chief/consolidate-bounds',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefConsolidateBounds(ctx, req, res)
        },
      },
      {
        path: API + '/chief/fact',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleChiefFact(ctx, req, res)
        },
      },
      {
        path: API + '/archives',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchives(ctx, req, res)
        },
      },
      {
        path: API + '/archives/detail',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchivesDetail(ctx, req, res)
        },
      },
      {
        path: API + '/archives/organize',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchivesOrganize(ctx, req, res)
        },
      },
      {
        path: API + '/archives/distill-to-global',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchivesDistillToGlobal(ctx, req, res)
        },
      },
      {
        path: API + '/archives/harvest',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchivesHarvest(ctx, req, res)
        },
      },
      {
        path: API + '/archives/precipitate',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleArchivesPrecipitate(ctx, req, res)
        },
      },
      {
        path: API + '/diagnostics/snapshot',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleDiagnosticsSnapshot(ctx, req, res)
        },
      },
      {
        path: API + '/bundle/export',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleBundleExport(ctx, req, res)
        },
      },
      {
        path: API + '/bundle/preview-import',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleBundlePreviewImport(ctx, req, res)
        },
      },
      {
        path: API + '/bundle/import',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleBundleImport(ctx, req, res)
        },
      },
      {
        path: API + '/bundle/rollback',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleBundleRollback(ctx, req, res)
        },
      },
      {
        path: API + '/hygiene/cold-compact',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleHygieneColdCompact(ctx, req, res)
        },
      },
      {
        path: API + '/hygiene/retire-subagents',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleHygieneRetireSubagents(ctx, req, res)
        },
      },
      {
        path: API + '/extensions/status',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleExtensionsStatus(ctx, req, res)
        },
      },
      {
        path: API + '/extensions/control',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleExtensionsControl(ctx, req, res)
        },
      },
      {
        path: API + '/missions',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleMissions(ctx, req, res)
        },
      },
      {
        path: API + '/stt/probe',
        handler: async (req, res) => {
          if (!guard(req, res)) return
          return handleSttProbe(ctx, req, res)
        },
      },
    ]

    return routes.map(route => ({
      kind: 'exact',
      auth: 'required',
      path: route.path,
      handler: (req, res, peer) => {
        if (peer !== undefined && req && typeof req === 'object') admittedPeers.set(req, peer)
        return route.handler(req, res)
      },
    }))
  }

  return {
    sendJson,
    readBody,
    resolveArchiveHttpScope,
    resolveBoundRootSid,
    collectDeskItemsForUi,
    routeTable,
  }
}
