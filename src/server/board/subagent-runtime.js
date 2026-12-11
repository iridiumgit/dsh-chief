/**
 * subagent-runtime.js
 *
 * Subagent tree resolution, workspace lookup, context accounting, compaction, and Chief runtime bridges.
 */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { answerMemory } from '../memory/memory.js'
import {
  loadChiefState,
  resolveWorkspaceConfig,
  appendChiefAuditLog,
  getLinkedCluster,
  collectClusterPeerProgress,
  deliverCrossMessage,
} from '../core/chief.js'
import { resolveAlignedModelEffort } from '../core/chief-state.js'
import { computeBubbleState } from '../core/chief-network.js'
import { getTeamMembers, TEAM_MEMBER_EFFORTS } from '../core/state-schema.js'
import {
  resolveTeamRoster,
  selectDispatchMember,
  synthesizeOtherRole,
  TEAM_OTHER_ROLE,
} from './team-formation.js'
import {
  API,
  newId,
  nowMs,
  str,
  CAP_TASK_TITLE,
  CAP_TASK_INTENT,
  asBool,
  normalizeTask,
  resolveActivePlanStepId,
  pushLog,
  safe,
} from './board-schema.js'

/**
 * Fold the proven route facts out of one prepared (cold/inactive) Session.
 *
 * Only facts the host actually recorded count as "actual":
 *  - preset: the folded current selection (`agentPresets.presetForSession`),
 *    which includes selections no longer in the roster; the immutable
 *    `header.agentPreset` is creation-time evidence used only when the service
 *    reports none.
 *  - model: the provider/model carried on the last `assistant/message` source —
 *    the model that really produced output. Request headers, allowed-model
 *    lists and defaults are configuration, not proof, so they never fill it.
 * Pure and defensive: unknown shapes yield empty fields (stay 待核对).
 */
export function pickDurableRouteFact(session, presetSvc) {
  const out = { model: '', preset: '' }
  if (!session) return out
  let preset = ''
  if (presetSvc && typeof presetSvc.presetForSession === 'function') {
    try { preset = String(presetSvc.presetForSession(session) || '') } catch {}
  }
  if (!preset && session.header) preset = String(session.header.agentPreset || '')
  out.preset = preset
  let provider = ''
  let model = ''
  let events = []
  try { events = typeof session.snapshotEvents === 'function' ? (session.snapshotEvents() || []) : [] } catch { events = [] }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i]
    if (!ev || ev.type !== 'assistant/message') continue
    const src = ev.data && ev.data.message && ev.data.message.source
    if (src && src.provider && src.model) { provider = String(src.provider); model = String(src.model); break }
  }
  out.model = provider && model ? provider + '/' + model : (model || provider)
  return out
}

export function createSubagentRuntime(deps) {

  const boardFile = (...args) => deps.boardFile(...args)
  const boardFileFor = (...args) => deps.boardFileFor(...args)
  const boardForSession = (...args) => deps.boardForSession(...args)
  const composeHandoffFromNarrative = (...args) => deps.composeHandoffFromNarrative(...args)
  const injectInto = (...args) => deps.injectInto(...args)
  const loadBoard = (...args) => deps.loadBoard(...args)
  const runAction = (...args) => deps.runAction(...args)
  const saveBoard = (...args) => deps.saveBoard(...args)
  const withBoardLock = (...args) => deps.withBoardLock(...args)
  const writePending = (...args) => deps.writePending(...args)
  const memberDispatches = new Map()

  /**
   * Resolve the root Session id for a member of a subagent collaboration tree.
   * Child subagents share their root ("lead") session's chief board so tasks,
   * dependencies, and evidence written by either side appear on one unified graph.
   */
  function resolveRootSessionId(sessionId, agentHint) {
    const sid = String(sessionId || '').trim()
    if (!sid) return ''
    if (deps.hostState.subagentRootMap.has(sid)) return deps.hostState.subagentRootMap.get(sid)
    try {
      if (deps.hostState.activeRuntime) {
        const subagents = deps.hostState.activeRuntime.get('subagents')
        const agents = deps.hostState.activeRuntime.get('agents')
        const agent = agentHint || (agents && typeof agents.get === 'function' ? agents.get(sid) : null)
        if (subagents && typeof subagents.rootOf === 'function' && agent) {
          const root = subagents.rootOf(agent)
          if (root && root.id) {
            const rootId = String(root.id)
            deps.hostState.subagentRootMap.set(sid, rootId)
            return rootId
          }
        }
        if (agent && agent.parentId) {
          let cur = agent
          let guard = 0
          while (cur && cur.parentId && guard++ < 12) {
            if (deps.hostState.subagentRootMap.has(cur.parentId)) {
              const rId = deps.hostState.subagentRootMap.get(cur.parentId)
              deps.hostState.subagentRootMap.set(sid, rId)
              return rId
            }
            const nextParent = agents && typeof agents.get === 'function' ? agents.get(cur.parentId) : null
            if (!nextParent) {
              deps.hostState.subagentRootMap.set(sid, String(cur.parentId))
              return String(cur.parentId)
            }
            cur = nextParent
          }
          if (cur && cur.id) {
            deps.hostState.subagentRootMap.set(sid, String(cur.id))
            return String(cur.id)
          }
        }
      }
    } catch {}
    return sid
  }

  /** Inspect caller's subagent identity ({ self, parent, rootId, isChild, sessionId }). */
  function resolveAgentIdentity(runtime, sessionId, agentHint) {
    const rt = runtime || deps.hostState.activeRuntime
    const sid = String(sessionId || (agentHint && agentHint.id) || '').trim()
    if (!rt || !sid) return null
    try {
      const subagents = rt.get('subagents')
      const agents = rt.get('agents')
      const agent = agentHint || (agents && typeof agents.get === 'function' ? agents.get(sid) : null)
      if (!subagents || !agent) return null
      const names = typeof subagents.namesOf === 'function' ? subagents.namesOf(agent) : null
      const root = typeof subagents.rootOf === 'function' ? subagents.rootOf(agent) : null
      const rootId = root && root.id ? String(root.id) : sid
      if (rootId) deps.hostState.subagentRootMap.set(sid, rootId)
      if (!names) return { self: 'lead', parent: '', rootId, isChild: sid !== rootId, sessionId: sid }
      return {
        self: String(names.self || 'lead'),
        parent: names.parent ? String(names.parent) : '',
        rootId,
        isChild: Boolean(names.parent) || (names.self && names.self !== 'lead'),
        sessionId: sid,
      }
    } catch {
      const rootId = deps.hostState.subagentRootMap.get(sid) || sid
      return { self: sid === rootId ? 'lead' : sid, parent: '', rootId, isChild: sid !== rootId, sessionId: sid }
    }
  }

  const pendingSubagentTrees = new Map()

  /** Refresh and cache the subagent tree for a root session. */
  async function refreshSubagentTree(runtime, sessionId, board, { shareRead = false } = {}) {
    const rt = runtime || deps.hostState.activeRuntime
    const rootId = resolveRootSessionId(sessionId)
    if (!rt || !rootId) return getSubagentRoster(rt, rootId, board)
    try {
      const subagents = rt.get('subagents')
      const agents = rt.get('agents')
      if (subagents && typeof subagents.listDescendants === 'function') {
        // Board and team polls may overlap on the same cold session tree.
        let pending = shareRead ? pendingSubagentTrees.get(rootId) : null
        if (!pending) {
          pending = subagents.listDescendants(rootId)
          if (shareRead) {
            pending = Promise.resolve(pending).finally(() => pendingSubagentTrees.delete(rootId))
            pendingSubagentTrees.set(rootId, pending)
          }
        }
        const entries = await pending
        if (Array.isArray(entries)) {
          const rows = [
            {
              id: rootId,
              parentId: rootId,
              name: 'lead',
              isLead: true,
              status: agents && agents.get(rootId)?.status === 'running' ? 'running' : 'inactive',
              description: '主对话总控',
              mode: 'continuable',
              verifiedInstance: true,
              source: 'root',
              stale: false,
            },
            ...entries
              .map(entry => {
                const rawId = entry && entry.id ? String(entry.id).trim() : ''
                const isDiagOrUnbacked = !entry || entry.kind === 'diagnostic' || !rawId || rawId === rootId
                const nm = entry ? String(entry.path || entry.name || rawId || entry.label || '').trim() : ''
                if (!nm) return null
                if (isDiagOrUnbacked) {
                  return {
                    id: '',
                    parentId: '',
                    name: nm,
                    status: 'stale',
                    description: String((entry && (entry.reason || entry.label || entry.description)) || 'unavailable'),
                    mode: String((entry && entry.mode) || 'continuable'),
                    verifiedInstance: false,
                    source: 'diagnostic',
                    stale: true,
                  }
                }
                deps.hostState.subagentRootMap.set(rawId, rootId)
                return {
                  id: rawId,
                  parentId: String(entry.parentId || rootId),
                  name: nm,
                  status: agents && agents.get(rawId)?.status === 'running' ? 'running' : 'inactive',
                  description: String(entry.label || entry.description || ''),
                  mode: String(entry.mode || 'continuable'),
                  verifiedInstance: true,
                  source: 'native',
                  stale: false,
                }
              })
              .filter(Boolean),
          ]
          deps.hostState.subagentTreeCache.set(rootId, rows)
        }
      }
    } catch {}
    return getSubagentRoster(rt, rootId, board)
  }

  function readAgentReasoningEffort(ag) {
    if (!ag || typeof ag !== 'object') return ''
    try {
      if (ag.model && typeof ag.model.current === 'function') {
        const cur = ag.model.current()
        if (cur && typeof cur.reasoningEffort === 'string' && cur.reasoningEffort) return cur.reasoningEffort
      }
      if (ag.session && typeof ag.session.requestHeader === 'function') {
        const h = ag.session.requestHeader()
        if (h && h.config && typeof h.config.reasoningEffort === 'string') return h.config.reasoningEffort
      }
      if (ag.session && ag.session.modelSelection && typeof ag.session.modelSelection.reasoningEffort === 'string') {
        return ag.session.modelSelection.reasoningEffort
      }
      if (ag.config && typeof ag.config.reasoningEffort === 'string') return ag.config.reasoningEffort
    } catch {}
    return ''
  }

  /** Synchronous roster combining cached subagent tree + live agent status + board task assignments. */
  function getSubagentRoster(runtime, sessionId, board) {
    const rt = runtime || deps.hostState.activeRuntime
    const rootId = resolveRootSessionId(sessionId)
    const agents = rt && typeof rt.get === 'function' ? rt.get('agents') : null
    const cached = deps.hostState.subagentTreeCache.get(rootId) || []
    const byName = new Map()
    let locks = {}
    try {
      const cfg = resolveWorkspaceConfig(loadChiefState(), rootId)
      locks = (cfg && cfg.lockedModelEfforts) || {}
    } catch {}

    const liveStatus = (id, fallback) => {
      try {
        if (agents && typeof agents.get === 'function' && id) {
          const a = agents.get(id)
          if (a) return a.status === 'running' ? 'running' : 'inactive'
        }
      } catch {}
      return fallback || 'inactive'
    }
    const liveEffort = (id) => {
      try {
        if (agents && typeof agents.get === 'function' && id) {
          return readAgentReasoningEffort(agents.get(id))
        }
      } catch {}
      return ''
    }

    for (const row of cached) {
      const short = String(row.name || '').split('/').pop()
      const isVerified = row.verifiedInstance !== false && !row.stale && Boolean(row.id) && (row.name === 'lead' || row.id !== rootId)
      byName.set(row.name, {
        ...row,
        status: isVerified ? liveStatus(row.id, row.status) : 'stale',
        reasoningEffort: isVerified ? (liveEffort(row.id) || row.reasoningEffort || '') : '',
        effortLocked: Boolean(locks[row.name] || locks[short] || (row.id && locks[row.id])),
        verifiedInstance: isVerified,
        stale: !isVerified,
        tasks: [],
      })
    }

    if (!byName.has('lead') && rootId) {
      byName.set('lead', {
        id: rootId,
        parentId: rootId,
        name: 'lead',
        isLead: true,
        status: liveStatus(rootId, 'inactive'),
        reasoningEffort: liveEffort(rootId),
        effortLocked: Boolean(locks.lead || locks[rootId]),
        description: '主对话总控',
        mode: 'continuable',
        verifiedInstance: true,
        source: 'root',
        stale: false,
        tasks: [],
      })
    }

    const linkedPeerRoots = new Set(
      (getLinkedCluster(loadChiefState(), rootId) || []).filter(id => id && id !== rootId),
    )
    const tasks = Array.isArray(board && board.tasks) ? board.tasks : []
    for (const t of tasks) {
      const ownerRaw = String(t.subagent || t.owner || '').trim()
      if (!ownerRaw || ownerRaw === 'agent' || ownerRaw === 'operator' || ownerRaw === 'user') continue
      if (!byName.has(ownerRaw)) {
        if (t.session && linkedPeerRoots.has(String(t.session))) continue
        const short = ownerRaw.split('/').pop()
        byName.set(ownerRaw, {
          id: '',
          parentId: '',
          name: ownerRaw,
          status: 'stale',
          reasoningEffort: '',
          effortLocked: Boolean(locks[ownerRaw] || locks[short]),
          description: t.title || '',
          mode: 'continuable',
          verifiedInstance: false,
          source: 'board-task',
          stale: true,
          tasks: [],
        })
      }
      const entry = byName.get(ownerRaw)
      if (entry) {
        entry.tasks.push({ id: t.id, title: t.title, status: t.status })
        if (!entry.taskId && t.status !== 'done') {
          entry.taskId = t.id
          entry.taskTitle = t.title
        }
      }
    }
    return [...byName.values()]
  }

  /** Probe whether the DSH host provides the post-rc.2 named subagent tree APIs. */
  function probeSubagentSupport(rt) {
    const subagents = rt ? safe(() => rt.get('subagents'), null) : null
    if (!subagents) {
      return {
        present: false,
        namedSubagentsSupported: false,
        missingMethods: [],
        minDshVersion: '0.2.2-rc.2',
        warning: '',
      }
    }
    const missingMethods = []
    if (typeof subagents.resolveName !== 'function') missingMethods.push('resolveName')
    if (typeof subagents.rootOf !== 'function') missingMethods.push('rootOf')
    if (typeof subagents.namesOf !== 'function') missingMethods.push('namesOf')
    const ok = missingMethods.length === 0
    return {
      present: true,
      namedSubagentsSupported: ok,
      missingMethods,
      minDshVersion: '0.2.2-rc.2',
      warning: ok
        ? ''
        : '当前 DSH 宿主版本不支持命名子代理树接口（缺少 subagents.resolveName / rootOf / namesOf，常见于 0.2.2-rc.1 及更早版本）。面板其余功能可正常使用；如需使用子代理派发 (task.dispatch) 与插话 (team.steer)，请将 DSH 升级至 >= 0.2.2-rc.2。',
    }
  }

  /** The agent a lookup resolves to: the one named, or the one whose turn this is.
   *  Kept separate from sessionOf because the boundary report has to NAME the
   *  Session it read facts for — the facts were derived from currentInitiator()
   *  while the report said sessionId: null, which is unusable on a machine with
   *  twenty live agents. */
  function agentOf(runtime, sessionId) {
    const agents = runtime.get('agents')
    try {
      if (sessionId && agents && typeof agents.get === 'function') {
        return agents.get(sessionId) || undefined
      }
      if (agents && typeof agents.currentInitiator === 'function') {
        return agents.currentInitiator() || undefined
      }
    } catch {}
    return undefined
  }

  function sessionOf(runtime, sessionId) {
    const agent = agentOf(runtime, sessionId)
    return agent && agent.session ? agent.session : undefined
  }

  /** One registration per route, as the Host web server expects. */
  /** Names that carry no information in a picker: an empty turn marker, a bare
   *  acknowledgement, an injected template, or markup with no words left after
   *  it. A board row is allowed to hold any of these — it is a log line, not a
   *  title — so the gate lives at read time, not at write time. */
  const NAME_NOISE = [
    /^\[pass\]/i,
    /^\[(?:ok|done|fail|warn)\]/i,
    /^\[dsh-mnemon:/i,
    /^\[handoff\b/i,
    /^\[bot team setup\]/i,
    /^\[(?:任务|助手|参谋)?看板/,
    /^(?:继续|好的|收到|明白|ok|done|yes|no)$/i,
    /^please\s+continue$/i,
    /^\.{2,}$/,
    /^[\s\p{P}\p{S}]+$/u,
  ]

  /** Room a name gets in the picker. A 60-character board objective rendered in
   *  a select box is as unreadable as eight hex characters — it truncates to a
   *  fragment that identifies nothing. 32 keeps a whole clause. */
  const NAME_CAP = 32

  /** True when the text can stand on its own as a label in a picker. */
  function nameWorthShowing(text) {
    const value = str(text, '').replace(/\s+/g, ' ').trim()
    if (value === '') return false
    if (value.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return false
    for (const pattern of NAME_NOISE) {
      if (pattern.test(value)) return false
    }
    return true
  }

  function shortenName(text) {
    const value = str(text, '').replace(/\s+/g, ' ').trim()
    if (value.length <= NAME_CAP) return value
    return value.slice(0, NAME_CAP - 1) + '…'
  }

  function nameCandidate(text) {
    return nameWorthShowing(text) ? shortenName(text) : ''
  }

  /** A human-readable name for one Session.
   *
   *  The picker is how the operator chooses which conversation takes over, so a
   *  row reading `会话 f4ccf574` asks them to recognise a conversation by eight
   *  random hex characters. Three sources, strongest first:
   *
   *  1. The Session's own title. The operator can rename a conversation, and the
   *     title service also derives one from the first prompt — that name is what
   *     the conversation is called everywhere else in the UI, and it survives a
   *     conversation that never wrote a single board row.
   *  2. The board this Session left: a stated objective, the newest memory
   *     headline, the newest open task, the newest note. Only reached when no
   *     title exists (a Session created before the operator named it).
   *  3. The Session header: the leaf of its working directory, then the date it
   *     started. Enough to tell two unnamed conversations apart.
   *
   *  Every source passes the same quality gate, so a `[PASS]` log line or an
   *  injected `[Handoff · part 2]` template is skipped instead of becoming a
   *  label. Returns '' when nothing usable is found; callers then fall back to
   *  the short id, which is at least honest about being an id. */
  function sessionName(runtime, agentOrId) {
    const agent = agentOrId && typeof agentOrId === 'object' ? agentOrId : undefined
    const id = str(agent && agent.id, '') || str(agentOrId, '')
    if (!id) return ''
    const session = agent && agent.session
      ? agent.session
      : safe(() => sessionOf(runtime, id), undefined)

    // Operator-chosen (or derived) title: the only name that exists for a
    // conversation which never touched its board.
    const snap = session
      ? safe(() => {
        const titles = runtime.get('sessionTitle')
        return titles && typeof titles.get === 'function' ? titles.get(session) : undefined
      }, undefined)
      : undefined
    const titled = nameCandidate(snap && snap.title)
    if (titled !== '') return titled

    let board
    try {
      board = loadBoard(boardFileFor(id))
    } catch {
      board = undefined
    }
    if (board) {
      const stated = nameCandidate(board.objective)
      if (stated !== '') return stated
      const memory = Array.isArray(board.memory) ? board.memory : []
      for (let i = memory.length - 1; i >= 0; i -= 1) {
        const fromMemory = nameCandidate(memory[i] && memory[i].title)
        if (fromMemory !== '') return fromMemory
      }
      const tasks = Array.isArray(board.tasks) ? board.tasks : []
      for (const task of tasks) {
        if (!task || task.status === 'done') continue
        const fromTask = nameCandidate(task.title)
        if (fromTask !== '') return fromTask
      }
      const notes = Array.isArray(board.notes) ? board.notes : []
      for (const note of notes) {
        const fromNote = nameCandidate(note && note.title)
        if (fromNote !== '') return fromNote
      }
    }

    // Header: a working directory names the work; a start date at least orders it.
    const header = session && session.header ? session.header : undefined
    const cwd = str(header && header.cwd, '').trim()
    if (cwd !== '') {
      const leaf = safe(() => path.basename(cwd), '')
      const fromCwd = nameCandidate(leaf)
      if (fromCwd !== '') return fromCwd
    }
    const createdAt = Number(header && header.createdAt)
    if (Number.isFinite(createdAt) && createdAt > 0) return dateStamp(createdAt)
    return ''
  }

  /** `M/D` for a Session that has nothing else to go on. */
  function dateStamp(at) {
    const date = new Date(at)
    if (Number.isNaN(date.getTime())) return ''
    return (date.getMonth() + 1) + '/' + date.getDate()
  }

  /** When each Session was last written to disk, read from its own transcript.
   *
   *  The board's heartbeat table only knows Sessions that wrote a board row, so
   *  an untouched conversation shows 0 turns and no time — exactly the row that
   *  most needs a timestamp. The transcript file is touched on every event, so
   *  its mtime answers "when was this conversation last alive" without parsing
   *  a single compressed frame. One directory pass per request; a Session with
   *  no transcript is simply absent from the map. */
  function transcriptTimes() {
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const root = path.join(home, 'sessions')
    const found = new Map()
    const buckets = safe(() => fs.readdirSync(root), [])
    for (const bucket of buckets) {
      const dir = path.join(root, bucket)
      const names = safe(() => fs.readdirSync(dir), [])
      for (const name of names) {
        const dirPath = path.join(dir, name)
        const file = path.join(dirPath, 'session.v4.jsonl.zstd')
        let at = 0
        try {
          at = fs.statSync(file).mtimeMs
        } catch {
          const entries = safe(() => fs.readdirSync(dirPath), [])
          for (const entName of entries) {
            if (!/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(entName)) continue
            const mst = safe(() => fs.statSync(path.join(dirPath, entName)).mtimeMs, 0)
            if (mst > at) at = mst
          }
          if (!at) continue
        }
        const key = name.indexOf('session-') === 0 ? name : 'session-' + name
        const previous = found.get(key) || 0
        // mtimeMs is a float; every other timestamp on this wire is an integer
        // millisecond stamp, so round rather than leak a fraction into readers
        // that compare with === or format with String().
        const stamp = Math.round(at)
        if (stamp > previous) found.set(key, stamp)
      }
    }
    return found
  }

  /** Normalize a candidate subagent name to DSH's rules: [a-z][a-z0-9-]{0,31}, never 'lead'. */
  function sanitizeSubagentName(raw, fallbackSuffix) {
    let clean = String(raw || '')
      .trim()
      .split('/')
      .pop()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
    if (!clean || clean === 'lead' || clean === 'agent' || clean === 'operator' || clean === 'user' || clean === 'human') {
      clean = 'worker-' + String(fallbackSuffix || newId('w')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)
    }
    if (!/^[a-z]/.test(clean)) clean = 'w-' + clean
    return clean.slice(0, 32).replace(/-+$/g, '') || 'worker-1'
  }

  /** Build a self-contained task brief with objective, upstream evidence, and write-back instructions. */
  function buildTaskDispatchBrief(board, task, extraPrompt) {
    const byId = new Map((board.tasks || []).map(t => [t.id, t]))
    const lines = [
      '# 任务委派简报 (dsh-chief Task Dispatch)',
      '',
      '你正在参与主代理（`lead`）统筹的协作任务图。请独立完成以下节点并将结果与证据回写到共享看板：',
      '',
      '- **任务 ID**: `' + task.id + '`',
      '- **任务标题**: ' + task.title,
    ]
    if (board.objective) lines.push('- **全局目标**: ' + board.objective.slice(0, 400))
    const planSteps = Array.isArray(board && board.plan) ? board.plan : []
    const stepIdx = task.planStepId ? planSteps.findIndex(s => s && s.id === task.planStepId) : -1
    if (stepIdx >= 0) {
      const targetIdx = task.targetPlanStepId && task.targetPlanStepId !== task.planStepId
        ? planSteps.findIndex(s => s && s.id === task.targetPlanStepId)
        : -1
      const returnHint = targetIdx >= 0
        ? '；完成后成果回指第 ' + (targetIdx + 1) + ' 步「' + planSteps[targetIdx].text + '」'
        : ''
      lines.push('- **所属推进步骤**: 第 ' + (stepIdx + 1) + ' 步「' + planSteps[stepIdx].text + '」' + returnHint)
    }
    if (task.intent) lines.push('- **任务意图 (Intent)**: ' + task.intent)
    if (task.evidence) lines.push('- **验收标准 (Expected Evidence)**: ' + task.evidence)
    if (task.note) lines.push('- **补充说明 (Note)**: ' + task.note)

    if (task.parentId && byId.has(task.parentId)) {
      const parent = byId.get(task.parentId)
      lines.push('- **所属父任务**: #' + parent.id + ' ' + parent.title)
    }

    const deps = (Array.isArray(task.blockedBy) ? task.blockedBy : []).map(id => byId.get(id)).filter(Boolean)
    if (deps.length) {
      lines.push('', '## 上游前置任务产出')
      for (const dep of deps) {
        lines.push('- **#' + dep.id + ' ' + dep.title + '** [' + dep.status + ']' + (dep.evidence ? ' — 证据/结论: ' + dep.evidence : ''))
      }
    }

    const forbidden = board.bounds && Array.isArray(board.bounds.forbidden) ? board.bounds.forbidden : []
    if (forbidden.length) {
      lines.push('', '## 严禁触碰红线 (Forbidden Bounds)')
      for (const item of forbidden.slice(0, 8)) lines.push('- ⛔ ' + item)
    }

    if (extraPrompt && String(extraPrompt).trim()) {
      lines.push('', '## 额外执行指令', String(extraPrompt).trim())
    }

    lines.push(
      '',
      '## 完工回写与跨对话协同要求',
      '1. 完成工作并验证后，**必须**调用 `chief_board` 工具回写任务看板状态与证据：',
      '   `chief_board({ action: "task.update", id: "' + task.id + '", status: "done", evidence: "写明实测结果、修改的文件或关键结论" })`',
      '2. 若遇到无法绕过的阻塞，调用 `chief_board({ action: "task.update", id: "' + task.id + '", status: "blocked", note: "写明阻塞原因" })`。',
      '3. 如需与主对话 (`lead`)、其他兄弟子代理或跨窗口协同会话直接递话/同步结论，调用：',
      '   `chief_board({ action: "mail.send", target: "lead 或子代理名", text: "要同步的关键信息" })`（若指向其他联动窗口的子代理，须写「对方会话名/子代理名」）。',
      '4. 若需等待外部回复或跨会话结果（如 `wait_agent` 或等 `mail.send` 回信），务必设置合理超时，避免长时间干等；超时未果时主动用 `mail.inbox` 查信、`mail.send` 询问目标 `lead`，或调用 `task.update(status="blocked")` 写明阻塞原因后退出等待。',
    )
    return lines.join('\n')
  }

  function isInternalProfileCwd(dirPath) {
    return /[\\/]\.dsh[\\/]+profiles(?:$|[\\/])/i.test(String(dirPath || '').trim())
  }

  function listWorkspaceRows(runtime) {
    const rt = runtime || deps.hostState.activeRuntime
    if (!rt) return []
    try {
      const reg = rt.get('workspaceRegistry')
      const rawList = reg && typeof reg.list === 'function' ? reg.list() : []
      return Array.isArray(rawList)
        ? rawList
        : (Array.isArray(rawList && rawList.workspaces) ? rawList.workspaces : (Array.isArray(rawList && rawList.items) ? rawList.items : []))
    } catch {
      return []
    }
  }

  function resolveWorkspaceIdForSession(runtime, sessionId) {
    const sid = String(sessionId || '').trim()
    const rootId = sid ? (resolveRootSessionId(sid) || sid) : ''
    const rows = listWorkspaceRows(runtime)
    if (!rows.length) return ''
    const bySid = rows.find((w) => {
      if (!w) return false
      const sids = Array.isArray(w.sessionIds) ? w.sessionIds : []
      return (sid && sids.includes(sid)) || (rootId && sids.includes(rootId))
    })
    if (bySid && (bySid.workspaceId || bySid.id)) {
      return String(bySid.workspaceId || bySid.id).trim()
    }
    const cwd = getSessionCwd(runtime, sid || rootId)
    if (cwd && !isInternalProfileCwd(cwd)) {
      const normCwd = process.platform === 'win32' ? path.resolve(cwd).toLowerCase() : path.resolve(cwd)
      const byPath = rows.find((w) => {
        if (!w || typeof w.path !== 'string' || !w.path.trim()) return false
        const wNorm = process.platform === 'win32' ? path.resolve(w.path).toLowerCase() : path.resolve(w.path)
        return wNorm === normCwd
      })
      if (byPath && (byPath.workspaceId || byPath.id)) {
        return String(byPath.workspaceId || byPath.id).trim()
      }
    }
    return ''
  }

  function resolveTeamMemberScope(runtime, sessionId) {
    const rootId = resolveRootSessionId(sessionId)
    if (!rootId) return ''
    const rows = listWorkspaceRows(runtime)
    let workspace = rows.find(row => row?.sessionIds?.includes(rootId))
    if (!workspace) {
      // getSessionCwd can fall back to an unrelated recent workspace.
      const rt = runtime || deps.hostState.activeRuntime
      const cwd = safe(() => sessionOf(rt, rootId)?.header?.cwd, '')
      if (!cwd || isInternalProfileCwd(cwd)) return ''
      const normalizePath = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
      const currentPath = normalizePath(cwd)
      workspace = rows.find(row => typeof row?.path === 'string' && row.path && normalizePath(row.path) === currentPath)
    }
    return String(workspace?.workspaceId || workspace?.id || '').trim()
  }

  function validateTeamMemberLaunch(subagents, member) {
    if (member.provider !== 'spawn' && member.provider !== 'fork') return '找不到子代理启动方式 ' + member.provider
    const provider = subagents?.getProvider?.(member.provider)
    if (subagents?.getProvider && !provider) return '找不到子代理启动方式 ' + member.provider
    if (member.preset && (member.provider === 'fork' || provider?.inheritsParentContext || provider?.capabilities?.agentPreset === false)) {
      return '此启动方式不支持指定 Agent 预设。'
    }
    if (member.effort && provider?.capabilities?.agentOptions === false) return '此启动方式不支持指定推理强度。'
    return ''
  }

  function getWorkspaceTeamMembers(runtime, sessionId) {
    return getTeamMembers(loadChiefState(), resolveTeamMemberScope(runtime, sessionId))
  }

  function getSessionCwd(runtime, sessionId) {
    const sid = String(sessionId || '').trim()
    const rootId = sid ? (resolveRootSessionId(sid) || sid) : ''
    const rt = runtime || deps.hostState.activeRuntime
    if (rt) {
      try {
        const agents = rt.get('agents')
        const agent = (agents && typeof agents.get === 'function') ? (agents.get(sid) || agents.get(rootId)) : null
        const headerCwd = agent && agent.session && agent.session.header && agent.session.header.cwd
        if (typeof headerCwd === 'string' && headerCwd.trim()) return headerCwd.trim()
        const sessionObj = agent && agent.session ? agent.session : safe(() => sessionOf(rt, sid || rootId), null)
        const wd = rt.get('workingDirectory')
        if (wd && typeof wd.get === 'function' && sessionObj) {
          const wDir = wd.get(sessionObj)
          if (typeof wDir === 'string' && wDir.trim()) return wDir.trim()
        }
      } catch {}
    }
    for (const probeId of [sid, rootId].filter(Boolean)) {
      try {
        const b = loadBoard(boardFileFor(probeId))
        const row = b && b.sessions && (b.sessions[probeId] || b.sessions[sid])
        if (row && typeof row.cwd === 'string' && row.cwd.trim() && !isInternalProfileCwd(row.cwd)) {
          return row.cwd.trim()
        }
      } catch {}
    }
    {
      const rows = listWorkspaceRows(rt)
      if (rows.length) {
        const matched = rows.find((w) => {
          if (!w || typeof w.path !== 'string' || !w.path.trim()) return false
          const sids = Array.isArray(w.sessionIds) ? w.sessionIds : []
          return (sid && sids.includes(sid)) || (rootId && sids.includes(rootId))
        })
        if (matched) return matched.path.trim()
        const sorted = rows
          .filter(w => w && typeof w.path === 'string' && w.path.trim() && !isInternalProfileCwd(w.path))
          .slice()
          .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0))
        if (sorted[0]) return sorted[0].path.trim()
      }
    }
    try {
      const boardsDir = path.join(path.dirname(boardFile()), 'boards')
      if (fs.existsSync(boardsDir)) {
        const recentFiles = fs.readdirSync(boardsDir)
          .filter(name => name.endsWith('.json'))
          .map((name) => {
            const full = path.join(boardsDir, name)
            return { full, mtimeMs: safe(() => fs.statSync(full).mtimeMs, 0) }
          })
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 15)
        for (const f of recentFiles) {
          const b = safe(() => loadBoard(f.full), null)
          const sessMap = b && b.sessions && typeof b.sessions === 'object' ? Object.values(b.sessions) : []
          for (const row of sessMap) {
            if (row && typeof row.cwd === 'string' && row.cwd.trim() && !isInternalProfileCwd(row.cwd)) {
              return row.cwd.trim()
            }
          }
        }
      }
    } catch {}
    return process.cwd()
  }

  function getSessionContextBreakdown(runtime, sessionId, agentArg = null) {
    const rt = runtime || deps.hostState.activeRuntime
    const sid = String(sessionId || (agentArg && agentArg.id) || '').trim()
    const rootSid = sid ? (resolveRootSessionId(sid, agentArg) || sid) : ''
    const agents = rt ? rt.get('agents') : null
    const ag = agentArg
      || (sid && agents && typeof agents.get === 'function' ? agents.get(sid) : null)
      || (rootSid && agents && typeof agents.get === 'function' ? agents.get(rootSid) : null)

    let contextWindow = 128_000
    let totalTokens = 0
    let seq = 0
    let systemTokens = 0
    let toolsTokens = 0
    let messageTokens = 0
    let modelRef = ''
    let source = 'estimate'

    try {
      const projectionsSvc = rt ? rt.get('sessionProjections') : null
      if (ag && ag.session && projectionsSvc && typeof projectionsSvc.snapshot === 'function') {
        const snap = projectionsSvc.snapshot(ag.session, ['contextPressure', 'contextBreakdown', 'contextTimeline'])
        const values = (snap && snap.values) || {}
        const bd = values.contextBreakdown
        const pressure = values.contextPressure
        const timeline = values.contextTimeline
        let bdHasSlimMsg = false
        if (bd && typeof bd === 'object') {
          if (Number(bd.systemTokens) >= 0) systemTokens = Math.round(Number(bd.systemTokens))
          if (Number(bd.toolsTokens) >= 0) toolsTokens = Math.round(Number(bd.toolsTokens))
          if (Number(bd.messageTokens) >= 0) messageTokens = Math.round(Number(bd.messageTokens))
          if (Number(bd.contextWindow) > 0) contextWindow = Math.round(Number(bd.contextWindow))
          const bdTotal = Number(bd.totalTokens) || (systemTokens + toolsTokens + messageTokens)
          if (bdTotal > 0) {
            totalTokens = Math.round(bdTotal)
            source = 'projection'
            bdHasSlimMsg = typeof bd.messageTokens === 'number' && Number.isFinite(bd.messageTokens) && bd.messageTokens >= 0 && messageTokens < 12_000
          }
        }
        if (pressure && typeof pressure === 'object') {
          if (Number(pressure.contextWindow) > 0) contextWindow = Math.round(Number(pressure.contextWindow))
          const pTok = Number(pressure.projectedTokens) || Number(pressure.pressureTokens) || 0
          if (pTok > totalTokens && !bdHasSlimMsg) {
            totalTokens = Math.round(pTok)
            source = 'projection'
          }
        }
        if (timeline && timeline.current && typeof timeline.current === 'object') {
          const cur = timeline.current
          if (!systemTokens && Number(cur.system) > 0) systemTokens = Math.round(Number(cur.system))
          if (!toolsTokens && Number(cur.tools) > 0) toolsTokens = Math.round(Number(cur.tools))
          if (!totalTokens && Number(cur.total) > 0) totalTokens = Math.round(Number(cur.total))
        }
      }
    } catch {}

    let provider = ''
    let model = ''
    try {
      if (ag && ag.session && typeof ag.session.ownEvents === 'function') {
        const events = ag.session.ownEvents() || []
        seq = events.length
        let hitCompactionBoundary = false
        for (let i = events.length - 1; i >= 0; i -= 1) {
          const ev = events[i]
          if (!ev) continue
          if (ev.type === 'compaction/summary' || ev.type === 'compaction/applied') {
            hitCompactionBoundary = true
          }
          if (!provider && ev.type === 'request/header' && ev.data && ev.data.header && ev.data.header.config) {
            provider = String(ev.data.header.config.provider || '')
            model = String(ev.data.header.config.model || '')
          }
          const usage = !hitCompactionBoundary
            ? (ev.usage || (ev.message && ev.message.usage) || (ev.data && ev.data.usage))
            : null
          if (!totalTokens && usage && typeof usage === 'object') {
            const calc = (Number(usage.inputTokens) || 0)
              + (Number(usage.cacheReadTokens) || 0)
              + (Number(usage.outputTokens) || 0)
            const uTotal = Number(usage.totalTokens) || calc
            if (uTotal > 0) {
              totalTokens = Math.round(uTotal)
              if (source === 'estimate') source = 'usage'
            }
            if (Number(usage.contextWindow) > 0) contextWindow = Math.round(Number(usage.contextWindow))
            if (!systemTokens && Number(usage.systemTokens) > 0) systemTokens = Math.round(Number(usage.systemTokens))
            if (!toolsTokens && Number(usage.toolsTokens) > 0) toolsTokens = Math.round(Number(usage.toolsTokens))
          }
          if (provider && model && (totalTokens > 0 || hitCompactionBoundary)) break
        }
      }
    } catch {}

    try {
      const llm = deps.hostState.activeLlm || (rt ? rt.get('llm') : null)
      if (!provider && ag && ag.session && typeof ag.session.requestHeader === 'function') {
        const h = ag.session.requestHeader()
        if (h && h.config) {
          provider = String(h.config.provider || '')
          model = String(h.config.model || '')
        }
      }
      if (provider && model) {
        modelRef = `${provider}/${model}`
        const winCache = (deps.hostState.modelWindowCache = deps.hostState.modelWindowCache || new Map())
        const cachedWin = winCache.get(modelRef)
        if (cachedWin > 0 && contextWindow <= 128_000) {
          contextWindow = cachedWin
        }
        // Historical sessions may reference providers that no longer have an adapter.
        // Never let context-window lookup take down the host process.
        if (llm && typeof llm.resolveModelInfo === 'function' && provider !== 'opendesign') {
          try {
            const infoOrPromise = llm.resolveModelInfo(provider, model)
            if (infoOrPromise && typeof infoOrPromise.then === 'function') {
              infoOrPromise.then((resolved) => {
                if (resolved && Number(resolved.contextWindow) > 0) {
                  winCache.set(modelRef, Math.round(Number(resolved.contextWindow)))
                }
              }).catch(() => {})
            } else if (infoOrPromise && Number(infoOrPromise.contextWindow) > 0) {
              const cw = Math.round(Number(infoOrPromise.contextWindow))
              winCache.set(modelRef, cw)
              contextWindow = cw
            }
          } catch {}
        }
      }
    } catch {}

    // Fallback rough split only when official projection breakdown isn't populated yet
    if (totalTokens > 0 && systemTokens === 0 && toolsTokens === 0 && messageTokens === 0) {
      systemTokens = Math.min(totalTokens, Math.round(Math.min(52_000, Math.max(12_000, contextWindow * 0.04))))
      toolsTokens = Math.min(Math.max(0, totalTokens - systemTokens), 1500)
      messageTokens = Math.max(0, totalTokens - systemTokens - toolsTokens)
    } else if (totalTokens > 0 && messageTokens === 0) {
      messageTokens = Math.max(0, totalTokens - systemTokens - toolsTokens)
    }

    const overheadTokens = systemTokens + toolsTokens
    const usedTokens = Math.max(totalTokens, overheadTokens + messageTokens)
    const otherTokens = Math.max(0, usedTokens - overheadTokens - messageTokens)
    const pct = contextWindow > 0 ? Math.min(100, Math.round((usedTokens / contextWindow) * 100)) : 0

    let effortLocked = false
    try {
      const cfg = resolveWorkspaceConfig(loadChiefState(), rootSid || sid)
      effortLocked = Boolean(cfg && cfg.lockedModelEfforts && cfg.lockedModelEfforts.lead)
    } catch {}
    return {
      totalTokens: usedTokens,
      usedTokens,
      contextWindow,
      pct,
      systemTokens,
      toolsTokens,
      messageTokens,
      otherTokens,
      overheadTokens,
      modelRef,
      reasoningEffort: readAgentReasoningEffort(ag),
      effortLocked,
      seq,
      source,
    }
  }

  function linkedPeersForSession(runtime, rootId) {
    const emptyBubble = {
      locked: false,
      enrolledHarnesses: [],
      availableHarnesses: [],
      standbySessionsCount: 0,
    }
    if (!rootId) return { linkedPeersCount: 0, linkedPeersProgress: [], bubbleSquad: emptyBubble }
    const rt = runtime || deps.hostState.activeRuntime
    const state = loadChiefState()
    const cluster = getLinkedCluster(state, rootId)
    let bubbleState = null
    try {
      bubbleState = computeBubbleState({ runtime: rt, hostState: deps.hostState }, rootId, state)
    } catch {}
    const enrolledHarnesses = (Array.isArray(bubbleState && bubbleState.enrolledHarnesses) ? bubbleState.enrolledHarnesses : [])
      .filter(h => h && (h.installed !== false || h.running))
      .map(h => ({
        provider: String(h.provider || ''),
        label: String(h.label || h.provider || ''),
        role: String(h.role || h.roleHint || ''),
        running: Boolean(h.running),
        configured: Boolean(h.configured),
      }))
    const availableHarnesses = (Array.isArray(bubbleState && bubbleState.availableHarnesses) ? bubbleState.availableHarnesses : [])
      .filter(h => h && h.installed !== false)
      .map(h => ({
        provider: String(h.provider || ''),
        label: String(h.label || h.provider || ''),
        role: String(h.role || h.roleHint || ''),
        configured: Boolean(h.configured),
      }))
    const linkedSet = new Set(Array.isArray(cluster) ? cluster.map(id => String(id)) : [])
    linkedSet.add(String(rootId))
    let standbySessionsCount = 0
    try {
      const agentsSvc = rt && typeof rt.get === 'function' ? rt.get('agents') : null
      const rawAgents = agentsSvc && typeof agentsSvc.list === 'function' ? agentsSvc.list() : []
      const standbyRoots = new Set()
      for (const ag of Array.isArray(rawAgents) ? rawAgents : []) {
        if (!ag || !ag.id || ag.parentId) continue
        const kind = String(ag.kind || ag.agentKind || '').toLowerCase()
        if (kind === 'subagent') continue
        const agRoot = resolveRootSessionId(ag.id, ag)
        if (!agRoot || agRoot !== String(ag.id)) continue
        if (!linkedSet.has(agRoot)) standbyRoots.add(agRoot)
      }
      standbySessionsCount = standbyRoots.size
    } catch {}
    const bubbleSquad = {
      locked: Boolean(bubbleState && bubbleState.locked),
      enrolledHarnesses,
      availableHarnesses,
      standbySessionsCount,
    }
    if (!Array.isArray(cluster) || cluster.length <= 1) {
      return { linkedPeersCount: 0, linkedPeersProgress: [], bubbleSquad }
    }
    const linkedPeersProgress = collectClusterPeerProgress(makeChiefDeps(rt), cluster, rootId)
    return {
      linkedPeersCount: Math.max(0, cluster.length - 1),
      linkedPeersProgress,
      bubbleSquad,
    }
  }

  function extractCompactionSummaryFromAgent(agent, sourceEventSeq) {
    const empty = { summaryText: '', shadowedItemCount: 0, shadowedTokenCount: 0, summaryEventSeq: 0 }
    if (!agent || !agent.session || typeof agent.session.ownEvents !== 'function') return empty
    let events
    try {
      events = agent.session.ownEvents()
    } catch {
      return empty
    }
    if (!Array.isArray(events) || !events.length) return empty
    const targetSeq = Number(sourceEventSeq)
    let matched = null
    if (Number.isFinite(targetSeq) && targetSeq > 0) {
      matched = events.find(ev => ev && ev.seq === targetSeq && ev.type === 'compaction/summary') || null
    }
    if (!matched) {
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i]
        if (ev && ev.type === 'compaction/summary') {
          matched = ev
          break
        }
      }
    }
    if (!matched || !matched.data || typeof matched.data !== 'object') return empty
    const rawSum = matched.data.summary
    let summaryText = ''
    if (typeof rawSum === 'string') {
      summaryText = rawSum.trim()
    } else if (Array.isArray(rawSum)) {
      summaryText = rawSum
        .map(b => (b && typeof b === 'object' ? (b.type === 'text' ? String(b.text || '') : (typeof b.text === 'string' ? b.text : '')) : (typeof b === 'string' ? b : '')))
        .join('')
        .trim()
    }
    const shadowedItemCount = Array.isArray(matched.data.shadowedSeqs)
      ? matched.data.shadowedSeqs.length
      : (Number.isFinite(Number(matched.data.shadowedItemCount)) ? Math.max(0, Math.round(Number(matched.data.shadowedItemCount))) : 0)
    const shadowedTokenCount = Number.isFinite(Number(matched.data.shadowedTokenCount))
      ? Math.max(0, Math.round(Number(matched.data.shadowedTokenCount)))
      : 0
    return {
      summaryText,
      shadowedItemCount,
      shadowedTokenCount,
      summaryEventSeq: Number(matched.seq) || 0,
    }
  }

  /**
   * Execute host session compaction across Cordis service isolation:
   * 1. Resolve live or archived session agent (`agents.get` -> `sessionController.resolveAgent`).
   * 2. Refuse compaction while the agent is actively running.
   * 3. Prefer `commands.execute(ag, '/compact', [], signal)` so the host emits native
   *    `command/run` -> `command/done` lifecycle events and shows live progress in chat;
   *    fallback to `compaction.compactNow` when the `/compact` command service is absent.
   */
  async function executeHostSessionCompaction(rt, sid, cmdId) {
    const targetSid = String(sid || '').trim()
    if (!targetSid) throw new Error('missing target session id for compaction')
    const agents = rt && typeof rt.get === 'function' ? rt.get('agents') : null
    let ag = agents && typeof agents.get === 'function' ? agents.get(targetSid) : null
    let resolveErrDetail = ''
    if (!ag) {
      const ctrl = rt && typeof rt.get === 'function' ? rt.get('sessionController') : null
      if (ctrl && typeof ctrl.resolveAgent === 'function') {
        try {
          const resolved = await ctrl.resolveAgent(targetSid)
          if (resolved && resolved.agent) {
            ag = resolved.agent
          } else if (resolved && resolved.error) {
            resolveErrDetail = String(resolved.error.message || resolved.error.code || resolved.error)
          }
        } catch (err) {
          resolveErrDetail = String((err && err.message) || err || '')
        }
      }
    }
    if (!ag) {
      throw new Error(resolveErrDetail
        ? `target session agent not found for compaction (${resolveErrDetail})`
        : 'target session agent not found for compaction')
    }
    if (ag.status === 'running') throw new Error('agent is busy running; refusing compaction')

    const signal = AbortSignal.timeout(180_000)
    const effectiveCmdId = cmdId || ('chief-compact-' + Date.now().toString(36))

    const COMPACT_NOOP_RE = /no compactable history|could not produce a (?:useful|smaller) summary|nothing to compact|already compact(?:ed)?|skip(?:ped)? compact/i
    const presetSvc = rt && typeof rt.get === 'function' ? rt.get('agentPresets') : null
    const scopedCmdSvc = presetSvc && typeof presetSvc.serviceFor === 'function'
      ? safe(() => presetSvc.serviceFor(ag, 'commands'), null)
      : null
    const cmdSvc = scopedCmdSvc || (rt && typeof rt.get === 'function' ? rt.get('commands') : null)
    const canRunSlashCompact = Boolean(
      cmdSvc
      && typeof cmdSvc.execute === 'function'
      && (typeof cmdSvc.find !== 'function' || safe(() => Boolean(cmdSvc.find(ag, 'compact')), false)),
    )
    if (canRunSlashCompact) {
      const execOut = await cmdSvc.execute(ag, '/compact', [], signal)
      if (execOut !== undefined) {
        const cmdRes = execOut && execOut.result ? execOut.result : execOut
        if (!cmdRes) {
          throw new Error('dsh-command /compact unavailable in runtime')
        }
        const text = String(cmdRes.text || '')
        const isNoop = COMPACT_NOOP_RE.test(text)
        if (cmdRes.kind === 'error' && !isNoop) {
          throw new Error(text || 'host /compact command failed')
        }
        const summaryMeta = isNoop
          ? { summaryText: '', shadowedItemCount: 0, shadowedTokenCount: 0, summaryEventSeq: 0 }
          : extractCompactionSummaryFromAgent(ag, cmdRes.sourceEventSeq)
        return {
          ok: true,
          noop: isNoop,
          via: 'commands:/compact',
          commandId: (execOut && execOut.commandId) || effectiveCmdId,
          text,
          sourceEventSeq: cmdRes.sourceEventSeq,
          ...summaryMeta,
        }
      }
    }

    const scopedCompSvc = presetSvc && typeof presetSvc.serviceFor === 'function'
      ? safe(() => presetSvc.serviceFor(ag, 'compaction'), null)
      : null
    const compSvc = scopedCompSvc || (rt && typeof rt.get === 'function' ? rt.get('compaction') : null)
    if (compSvc && typeof compSvc.compactNow === 'function') {
      let directRes
      try {
        directRes = await compSvc.compactNow(ag, signal, effectiveCmdId)
      } catch (err) {
        const msg = String((err && err.message) || err || '')
        if (COMPACT_NOOP_RE.test(msg)) {
          return { ok: true, noop: true, via: 'compaction.compactNow', commandId: effectiveCmdId, text: msg || 'No compactable history yet.' }
        }
        throw err
      }
      if (directRes === null) {
        return { ok: true, noop: true, via: 'compaction.compactNow', commandId: effectiveCmdId, text: 'No compactable history yet.' }
      }
      const summaryMeta = extractCompactionSummaryFromAgent(ag, directRes && typeof directRes === 'object' ? directRes.sourceEventSeq : undefined)
      return directRes && typeof directRes === 'object'
        ? { ok: true, noop: false, via: 'compaction.compactNow', ...directRes, ...summaryMeta }
        : { ok: true, noop: false, via: 'compaction.compactNow', result: directRes, ...summaryMeta }
    }

    throw new Error('dsh-compaction and /compact command services unavailable')
  }

  function makeChiefDeps(runtime) {
    const rt = runtime || deps.hostState.activeRuntime
    return {
      runtime: rt,
      hostState: deps.hostState,
      getLlm: () => deps.hostState.activeLlm || (rt && typeof rt.get === 'function' ? rt.get('llm') : null),
      getAttachments: () => safe(() => (rt && typeof rt.get === 'function' ? rt.get('attachments') : null), null),
      getSessionCwd: (sid) => getSessionCwd(rt, sid),
      getAgentStatus(sid) {
        const agents = rt && typeof rt.get === 'function' ? rt.get('agents') : null
        const ag = agents && typeof agents.get === 'function' ? agents.get(sid) : null
        return (ag && ag.status) || 'idle'
      },
      async measureSessionTokens(sid, agentArg) {
        return getSessionContextBreakdown(rt, sid, agentArg)
      },
      getSessionContextBreakdownSync(sid, agentArg) {
        return safe(() => getSessionContextBreakdown(rt, sid, agentArg), null)
      },
      composeHandoffFromNarrative(opts) {
        return composeHandoffFromNarrative(opts)
      },
      async compactSessionNow(sid, cmdId) {
        return executeHostSessionCompaction(rt, sid, cmdId)
      },
      stagePendingTransfer(text, fromSid, extra = {}) {
        const cleanText = String(text || '').trim()
        if (!cleanText) return false
        return writePending({
          at: nowMs(),
          by: (extra && extra.by) || 'chief',
          session: fromSid || 'global',
          text: cleanText,
          ...(extra && typeof extra === 'object' ? extra : {}),
        })
      },
      resolveRootSessionId,
      resolveMissionId: (sid) => (typeof deps.resolveMissionId === 'function' ? deps.resolveMissionId(sid) : sid),
      resolveAgentIdentity,
      refreshSubagentTree,
      getSubagentRoster: (sid, b) => getSubagentRoster(rt, sid, b),
      transcriptTimes,
      boardForSession,
      boardFileFor,
      sharedBoardFile: boardFile,
      loadBoard,
      saveBoard,
      withBoardLock,
      invalidateDigestCacheForSession: (sid) => (typeof deps.invalidateDigestCacheForSession === 'function' ? deps.invalidateDigestCacheForSession(sid) : undefined),
      sessionName,
      findLiveCallerAgent,
      runAction,
      answerMemory,
      appendBoardLog(rootSessionId, text, by) {
        if (!rootSessionId) return
        const file = boardFileFor(rootSessionId)
        withBoardLock(file, () => {
          const board = loadBoard(file)
          pushLog(board, text, by || 'chief', rootSessionId)
          saveBoard(board, file)
        })
      },
      executeSubagentAction: (input, callerAgent, signal) => executeSubagentAction(rt, input, callerAgent, signal),
      async controlMainAgent({ rootId = '', sessionId = '', op = 'steer', target = '', modelRef = '', reasoningEffort = '', message = '', reason = '', byUser = false } = {}) {
        const targetSid = String(sessionId || rootId || '').trim()
        if (!targetSid || targetSid === 'global') {
          return { ok: false, error: '当前为空白未绑定会话，无法直接控制主对话代理' }
        }
        const ctrl = rt ? rt.get('sessionController') : null
        if (op === 'set_effort') {
          const wantRaw = String(reasoningEffort || '').trim().toLowerCase()
          const validEff = ['off', 'low', 'medium', 'high', 'xhigh'].includes(wantRaw) ? wantRaw : 'medium'
          const fallbackTarget = !target && modelRef && !String(modelRef).includes('/') ? String(modelRef) : ''
          const rawTarget = String(target || fallbackTarget || '').trim().replace(/^@/, '')
          const isLead = !rawTarget || rawTarget === 'lead' || rawTarget === 'main' || rawTarget === targetSid
          const targetKey = isLead ? 'lead' : rawTarget
          const rootKey = String(rootId || resolveRootSessionId(targetSid) || targetSid).trim()
          const effCfg = resolveWorkspaceConfig(loadChiefState(), rootKey)
          const locks = (effCfg && effCfg.lockedModelEfforts) || {}

          const agents = rt ? rt.get('agents') : null
          const subagents = rt ? rt.get('subagents') : null
          let resolvedAgentId = isLead ? targetSid : ''
          let targetAgent = isLead && agents && typeof agents.get === 'function' ? agents.get(targetSid) : null

          if (!isLead) {
            const leadAg = agents && typeof agents.get === 'function' ? agents.get(targetSid) : null
            if (subagents && typeof subagents.resolveName === 'function' && leadAg) {
              try {
                resolvedAgentId = await subagents.resolveName(leadAg, targetKey, new AbortController().signal)
              } catch {}
            }
            if (!resolvedAgentId) {
              const board = loadBoard(boardFileFor(rootKey))
              const roster = getSubagentRoster(rt, rootKey, board)
              const matched = roster.find(r =>
                r
                && r.verifiedInstance !== false
                && !r.stale
                && r.status !== 'stale'
                && r.id
                && r.id !== rootKey
                && (r.name === targetKey || r.name.endsWith('/' + targetKey) || r.id === targetKey),
              )
              if (matched && matched.id) resolvedAgentId = matched.id
            }
            if (!resolvedAgentId && agents && typeof agents.get === 'function' && agents.get(targetKey)) {
              resolvedAgentId = targetKey
            }
            if (resolvedAgentId && agents && typeof agents.get === 'function') {
              targetAgent = agents.get(resolvedAgentId)
            }
          }

          if (!targetAgent && resolvedAgentId && ctrl && typeof ctrl.resolveAgent === 'function') {
            try {
              const resolved = await ctrl.resolveAgent(resolvedAgentId)
              if (resolved && resolved.agent) targetAgent = resolved.agent
            } catch {}
          }

          const shortTarget = targetKey.split('/').pop()
          const isManualTeamEffort = Boolean(effCfg && effCfg.teamEffortMode === 'manual')
          if (!byUser && isManualTeamEffort) {
            appendChiefAuditLog(rootKey, {
              mode: effCfg.permissionMode,
              stage: 'model_effort_lock',
              decision: 'blocked',
              operation: '调节模型思考强度',
              target: targetKey,
              reason: `团队思考强度处于「手动」模式，阻止助手将 ${targetKey} 调为 ${validEff}`,
              outcome: 'blocked',
              by: 'chief',
            })
            return {
              ok: false,
              lockedByUser: true,
              manualMode: true,
              target: targetKey,
              error: '当前团队思考强度已设为「手动」模式，助手不会自动调节主/子代理思考强度',
              badge: '✋ 团队调挡已设为手动',
            }
          }
          const isLocked = Boolean(
            locks[targetKey] === true
            || locks[shortTarget] === true
            || (resolvedAgentId && locks[resolvedAgentId] === true)
          )
          if (!byUser && isLocked) {
            appendChiefAuditLog(rootKey, {
              mode: effCfg.permissionMode,
              stage: 'model_effort_lock',
              decision: 'blocked',
              operation: '调节模型思考强度',
              target: targetKey,
              reason: `用户已开启「🔒 锁挡」，阻止助手将 ${targetKey} 调为 ${validEff}`,
              outcome: 'blocked',
              by: 'chief',
            })
            return {
              ok: false,
              lockedByUser: true,
              target: targetKey,
              error: `用户已锁定 ${isLead ? '主对话 (@lead)' : '@' + targetKey} 的思考强度（🔒），助手无权覆盖`,
              badge: '🔒 用户已锁挡',
            }
          }

          let curModel = null
          try {
            if (targetAgent && targetAgent.model && typeof targetAgent.model.current === 'function') {
              curModel = targetAgent.model.current()
            }
          } catch {}
          let provider = String((curModel && curModel.provider) || '').trim()
          let model = String((curModel && curModel.model) || '').trim()
          if ((!provider || !model) && modelRef && modelRef.includes('/')) {
            const idx = modelRef.indexOf('/')
            provider = modelRef.slice(0, idx).trim()
            model = modelRef.slice(idx + 1).trim()
          }
          if ((!provider || !model) && isLead) {
            const bd = getSessionContextBreakdown(rt, targetSid, targetAgent)
            if (bd && bd.modelRef && bd.modelRef.includes('/')) {
              const idx = bd.modelRef.indexOf('/')
              provider = bd.modelRef.slice(0, idx).trim()
              model = bd.modelRef.slice(idx + 1).trim()
            }
          }

          let finalEffort = validEff
          const llm = deps.hostState.activeLlm || (rt ? rt.get('llm') : null)
          if (llm && typeof llm.resolveModelInfo === 'function' && provider && model) {
            try {
              const info = await llm.resolveModelInfo(provider, model)
              if (info && info.reasoning && Array.isArray(info.reasoning.efforts)) {
                if (info.reasoning.efforts.length === 0) {
                  return {
                    ok: false,
                    nonReasoningModel: true,
                    error: `当前模型 ${provider}/${model} 不支持思考强度调节`,
                  }
                }
                finalEffort = resolveAlignedModelEffort(validEff, info.reasoning.efforts) || validEff
              }
            } catch {}
          }

          let applied = false
          try {
            if (targetAgent && targetAgent.model && typeof targetAgent.model.select === 'function') {
              await targetAgent.model.select({
                ...(curModel && typeof curModel === 'object' ? curModel : {}),
                ...(provider ? { provider } : {}),
                ...(model ? { model } : {}),
                reasoningEffort: finalEffort,
              })
              applied = true
            } else if (isLead && ctrl && typeof ctrl.selectModel === 'function' && model) {
              await ctrl.selectModel({
                sessionId: resolvedAgentId,
                ...(provider ? { provider } : {}),
                model,
                reasoningEffort: finalEffort,
              })
              applied = true
            } else if (targetAgent && typeof targetAgent.setModel === 'function') {
              targetAgent.setModel({
                ...(provider ? { provider } : {}),
                ...(model ? { model } : {}),
                reasoningEffort: finalEffort,
              })
              applied = true
            }
          } catch (err) {
            return { ok: false, error: '调节思考强度失败：' + ((err && err.message) || String(err || 'unknown')) }
          }

          if (!applied) {
            return { ok: false, error: `未找到在线代理 ${targetKey} 或当前宿主未提供热调挡接口` }
          }

          appendChiefAuditLog(rootKey, {
            mode: effCfg.permissionMode,
            stage: 'model_effort',
            decision: byUser ? 'user_changed' : 'executed',
            operation: '调节模型思考强度',
            target: targetKey,
            reason: reason || `${byUser ? '人类用户' : '助手'}将 ${targetKey} 思考强度设为 ${finalEffort}`,
            outcome: 'ok',
            by: byUser ? 'user' : 'chief',
          })
          return {
            ok: true,
            target: targetKey,
            targetId: resolvedAgentId,
            reasoningEffort: finalEffort,
            badge: `🧠 ${isLead ? '主对话' : '@' + targetKey} 思考强度 → ${finalEffort}`,
          }
        }
        if (op === 'switch_model') {
          const rawRef = String(modelRef || '').trim()
          if (!rawRef) return { ok: false, error: 'switch_model 需要 modelRef 参数（如 provider/model）' }
          const slash = rawRef.indexOf('/')
          let provider = slash > 0 ? rawRef.slice(0, slash).trim() : ''
          const model = slash > 0 ? rawRef.slice(slash + 1).trim() : rawRef
          if (!provider) {
            const curInfo = getSessionContextBreakdown(rt, targetSid)
            const curRef = String((curInfo && curInfo.modelRef) || '')
            if (curRef.includes('/')) provider = curRef.split('/')[0]
          }
          const agentsSvc = rt ? rt.get('agents') : null
          let targetAgent = agentsSvc && typeof agentsSvc.get === 'function' ? agentsSvc.get(targetSid) : null
          if (!targetAgent && ctrl && typeof ctrl.resolveAgent === 'function') {
            try {
              const r = await ctrl.resolveAgent(targetSid)
              if (r && !r.error && r.agent) targetAgent = r.agent
            } catch {}
          }
          try {
            if (targetAgent && targetAgent.model && typeof targetAgent.model.select === 'function') {
              await targetAgent.model.select({
                ...(provider ? { provider } : {}),
                model,
                ...(reasoningEffort ? { reasoningEffort } : {}),
              })
              const persistence = rt ? rt.get('sessionPersistence') : null
              if (persistence && typeof persistence.flush === 'function') {
                await persistence.flush().catch(() => {})
              }
              return {
                ok: true,
                perSessionOnly: true,
                selected: { provider, model },
                badge: `🔄 主模型 → ${model}`,
              }
            }
            if (!ctrl || typeof ctrl.selectModel !== 'function') {
              return { ok: false, error: '当前宿主未挂载 agent.model.select 或 sessionController.selectModel 接口' }
            }
            const selRes = await ctrl.selectModel({
              sessionId: targetSid,
              ...(provider ? { provider } : {}),
              model,
              ...(reasoningEffort ? { reasoningEffort } : {}),
            })
            return {
              ok: true,
              perSessionOnly: false,
              selected: selRes && selRes.selected ? selRes.selected : { provider, model },
              badge: `🔄 主模型 → ${model}`,
            }
          } catch (err) {
            return { ok: false, error: (err && err.message) || String(err || '切换主模型失败') }
          }
        }
        if (op === 'interrupt') {
          try {
            if (ctrl && typeof ctrl.cancel === 'function') {
              await ctrl.cancel({ sessionId: targetSid })
              return { ok: true, interrupted: true, badge: '⏹ 已中断主对话' }
            }
            const agents = rt ? rt.get('agents') : null
            const ag = agents && typeof agents.get === 'function' ? agents.get(targetSid) : null
            if (ag && typeof ag.interrupt === 'function') {
              await ag.interrupt()
              return { ok: true, interrupted: true, badge: '⏹ 已中断主对话' }
            }
            return { ok: false, error: '当前宿主未提供主对话中断接口' }
          } catch (err) {
            return { ok: false, error: (err && err.message) || String(err || '中断主对话失败') }
          }
        }
        const textBody = String(message || reason || '').trim()
        if (!textBody) return { ok: false, error: '引导主对话需要 message 指令内容' }
        const deliv = await deliverCrossMessage(makeChiefDeps(rt), {
          fromSession: rootId || targetSid,
          fromLabel: 'DSH 助手 (控制主代理)',
          target: 'lead',
          subject: reason || '助手主对话工作流调控',
          text: textBody,
          mode: op === 'followup' ? 'followup' : 'steer',
        })
        if (deliv && !deliv.deliveredPhysical && deliv.deliveryError) {
          return {
            ...deliv,
            ok: false,
            error: deliv.deliveryError,
            badge: '⚠️ 主代理未送达',
          }
        }
        return {
          ...deliv,
          badge: deliv.ok
            ? (deliv.deliveredPhysical
                ? `🎯 已${op === 'followup' ? '递话' : '插话'}主代理`
                : '⏳ 已入信箱待送达')
            : '⚠️ 调控主代理失败',
        }
      },
      async triggerAutoContinueNow(sid, trigger, opts = {}) {
        if (!deps.hostState.activeAutoContinue || typeof deps.hostState.activeAutoContinue.fireNow !== 'function') {
          return { ok: false, error: '断线恢复引擎未挂载' }
        }
        return deps.hostState.activeAutoContinue.fireNow(sid, trigger, { ...(opts || {}), bypassGate: true })
      },
      cancelAutoContinue(sid, reason) {
        return Boolean(
          deps.hostState.activeAutoContinue
          && typeof deps.hostState.activeAutoContinue.cancelSession === 'function'
          && sid
          && deps.hostState.activeAutoContinue.cancelSession(sid, reason || 'chief-halt'),
        )
      },
    }
  }

  /** Find a live calling or root agent handle for subagent operations. */
  function findLiveCallerAgent(runtime, sessionId, callerAgent) {
    if (callerAgent && callerAgent.id) return callerAgent
    const rt = runtime || deps.hostState.activeRuntime
    if (!rt) return null
    const agents = rt.get('agents')
    if (!agents) return null
    const rootId = resolveRootSessionId(sessionId)
    if (sessionId && typeof agents.get === 'function') {
      const exact = agents.get(sessionId)
      if (exact) return exact
    }
    if (rootId && typeof agents.get === 'function') {
      const rootAgent = agents.get(rootId)
      if (rootAgent) return rootAgent
    }
    return null
  }

  /** Read the actual provider/model/preset a live child agent runs with (post host pin). */
  function readAgentRoute(agents, id) {
    const out = { model: '', preset: '' }
    try {
      const ag = agents && typeof agents.get === 'function' && id ? agents.get(id) : null
      if (!ag) return out
      let provider = ''
      let model = ''
      if (ag.model && typeof ag.model.current === 'function') {
        const cur = ag.model.current() || {}
        provider = cur.provider || ''
        model = cur.model || ''
      }
      if ((!provider && !model) && ag.options && typeof ag.options === 'object') {
        provider = ag.options.provider || ''
        model = ag.options.model || ''
      }
      out.model = provider && model ? provider + '/' + model : (model || provider)
      try {
        if (ag.session && typeof ag.session.header === 'object' && ag.session.header) {
          out.preset = String(ag.session.header.agentPreset || ag.session.header.preset || '')
        }
        if (!out.preset && ag.session && typeof ag.session.requestHeader === 'function') {
          const h = ag.session.requestHeader()
          if (h && h.config && h.config.agentPreset) out.preset = String(h.config.agentPreset)
        }
      } catch {}
    } catch {}
    return out
  }

  /**
   * Durable route facts for a cold/inactive session whose live Agent handle is
   * gone. Reads the host's live-preferred sessionQuery so the immutable header
   * and full event log are available without resuming the Agent.
   */
  async function readRouteDurable(rt, id) {
    const sid = String(id || '').trim()
    if (!rt || !sid || typeof rt.get !== 'function') return { model: '', preset: '' }
    const sq = rt.get('sessionQuery')
    if (!sq || typeof sq.inspectSession !== 'function') return { model: '', preset: '' }
    const presetSvc = rt.get('agentPresets')
    try {
      const got = await sq.inspectSession(sid, (session) => pickDurableRouteFact(session, presetSvc))
      if (got && typeof got === 'object') return { model: got.model || '', preset: got.preset || '' }
    } catch {}
    return { model: '', preset: '' }
  }

  const durableRoutes = new Map()
  const pendingRoutes = new Map()
  let activeRouteReads = 0

  function fillDurableRoutes() {
    for (const [id, pending] of pendingRoutes) {
      if (activeRouteReads >= 3) break
      if (pending.started) continue
      pending.started = true
      activeRouteReads++
      void readRouteDurable(pending.runtime, id).catch(() => ({ model: '', preset: '' })).then(route => {
        durableRoutes.delete(id)
        durableRoutes.set(id, { route, expiresAt: Date.now() + 60_000 })
        if (durableRoutes.size > 512) durableRoutes.delete(durableRoutes.keys().next().value)
      }).finally(() => {
        pendingRoutes.delete(id)
        activeRouteReads--
        fillDurableRoutes()
      })
    }
  }

  /** Base role name for an instance name: template name itself, or strip a `-N` parallel suffix. */
  function roleBaseName(name, baseNames) {
    const nm = String(name || '').trim()
    if (!nm) return ''
    if (baseNames.has(nm)) return nm
    const m = /^(.+)-(\d+)$/.exec(nm)
    if (m && baseNames.has(m[1])) return m[1]
    return m ? m[1] : nm
  }

  /**
   * Role -> live subagent session bindings for one root session.
   * Authoritative source is the native subagent tree; board tasks contribute the
   * dispatched task id, dispatch time, and any unavailable (stale) sessions.
   */
  async function getTeamRoleInstances(runtime, sessionId, options = {}) {
    const rt = runtime || deps.hostState.activeRuntime
    const rootId = resolveRootSessionId(sessionId) || String(sessionId || '').trim()
    const agents = rt && typeof rt.get === 'function' ? rt.get('agents') : null
    const { board = rootId ? loadBoard(boardFileFor(rootId)) : null, readRoutes = true,
      deferRoutes = false, state = loadChiefState(), scope = resolveTeamMemberScope(rt, rootId) } = options
    let roster = []
    try { roster = await refreshSubagentTree(rt, rootId, board, { shareRead: deferRoutes || !readRoutes }) } catch {}
    const tasks = Array.isArray(board?.tasks) ? board.tasks : []
    const taskByName = new Map()
    for (const task of tasks) {
      const name = String(task.subagent || task.owner || '').trim()
      if (name && !taskByName.has(name)) taskByName.set(name, task)
    }
    const baseNames = new Set()
    for (const row of getTeamMembers(state, scope)) if (row?.name) baseNames.add(row.name)
    for (const row of resolveTeamRoster(state, scope).roleLibrary) if (row?.name) baseNames.add(row.name)

    const byRole = Object.create(null)
    const all = []
    const instanceNames = new Set()
    const pushInstance = (inst) => {
      if (!inst || !inst.name) return
      const role = roleBaseName(inst.name, baseNames)
      const entry = { ...inst, role }
      ;(byRole[role] = byRole[role] || []).push(entry)
      all.push(entry)
      instanceNames.add(inst.name)
    }
    const isLeadish = (name) => !name || name === 'lead'

    for (const a of roster) {
      if (!a || !a.name || isLeadish(a.name)) continue
      const task = taskByName.get(a.name)
      const sessionIdFor = a.id || task?.session || ''
      const status = a.status === 'running' ? 'running' : (a.verifiedInstance === false || a.stale ? 'stale' : 'idle')
      let model = ''
      let preset = ''
      if (readRoutes && status !== 'stale' && sessionIdFor) {
        const route = readAgentRoute(agents, sessionIdFor)
        model = route.model || ''
        preset = route.preset || ''
        // Fill missing route fields only from host evidence. Team polls use
        // cached evidence while the worker inspects cold histories.
        if (!model || !preset) {
          const cached = durableRoutes.get(sessionIdFor)
          let durable = cached?.expiresAt > Date.now() ? cached.route : null
          if (!durable && deferRoutes) {
            if (!pendingRoutes.has(sessionIdFor)) pendingRoutes.set(sessionIdFor, { runtime: rt, started: false })
          } else if (!durable) {
            try { durable = await readRouteDurable(rt, sessionIdFor) } catch {}
          }
          model ||= durable?.model || ''
          preset ||= durable?.preset || ''
        }
      }
      pushInstance({
        name: a.name,
        sessionId: String(sessionIdFor),
        status,
        verifiedInstance: a.verifiedInstance !== false && !a.stale,
        model,
        preset,
        requestedPreset: task ? (task.preset || '') : '',
        taskId: task ? task.id : '',
        dispatchedAt: task && task.dispatchedAt ? task.dispatchedAt : 0,
      })
    }

    // Board tasks bound to a role whose live instance is gone -> unavailable.
    // Only a named role with a real child sub-session counts; standalone
    // session-* dispatch (cross-session inject) is not a root subagent instance.
    for (const t of tasks) {
      const nm = String(t.subagent || t.owner || '').trim()
      if (isLeadish(nm) || nm === 'agent' || nm === 'operator' || nm === 'user') continue
      if (nm.startsWith('session-')) continue
      if (!t.session) continue
      if (instanceNames.has(nm)) continue
      pushInstance({
        name: nm,
        sessionId: String(t.session || ''),
        status: 'stale',
        verifiedInstance: false,
        model: '',
        preset: '',
        requestedPreset: t.preset || '',
        taskId: t.id,
        dispatchedAt: t.dispatchedAt || 0,
      })
    }
    if (deferRoutes && pendingRoutes.size && !activeRouteReads) setImmediate(fillDurableRoutes)
    return { byRole, all }
  }

  /** Serializable formation view for the team page / model prompt. */
  async function resolveTeamFormationView(runtime, sessionId) {
    const rt = runtime || deps.hostState.activeRuntime
    const rootId = resolveRootSessionId(sessionId) || String(sessionId || '').trim()
    const scope = resolveTeamMemberScope(rt, rootId)
    let instances = { byRole: {}, all: [] }
    try { instances = await getTeamRoleInstances(rt, rootId) } catch {}
    let roster
    try {
      roster = resolveTeamRoster(loadChiefState(), scope, { instancesByRole: instances.byRole })
    } catch {
      roster = { mode: 'dynamic', presetId: '', preset: null, fixed: false, roleLibrary: [], includedRoles: [], roles: [], other: synthesizeOtherRole() }
    }
    return {
      mode: roster.mode,
      presetId: roster.presetId,
      preset: roster.preset,
      fixed: roster.fixed,
      roles: roster.roles,
      roleLibrary: roster.roleLibrary,
      includedRoles: roster.includedRoles,
      instances,
    }
  }

  /**
   * Deliver a task to one formation role, reusing an idle instance or the task's
   * original session, and spawning a parallel sibling only when the role's base
   * instance is mid-flight on a different task. Serialized per (parent, role) so
   * two concurrent dispatches can never reuse one idle session.
   */
  async function dispatchToTeamMember({ subagents, agents, parent, member, task, brief, effort, signal }) {
    const baseName = member.name
    const key = JSON.stringify([String(parent.id), baseName])
    const previous = memberDispatches.get(key)
    const dispatch = (async () => {
      if (previous) await previous.catch(() => {})
      signal.throwIfAborted()
      const content = [{ type: 'text', text: brief }]
      const requestedRoute = member.modelProvider && member.model ? member.modelProvider + '/' + member.model : ''
      const optionParts = {
        ...(member.modelProvider && member.model ? { provider: member.modelProvider, model: member.model } : {}),
        ...(effort ? { reasoningEffort: effort } : {}),
      }
      const agentOptions = Object.keys(optionParts).length ? optionParts : undefined
      const title = String((task && task.title) || member.role || baseName).slice(0, 48)

      const resolveInstance = async (name) => {
        try {
          const id = await subagents.resolveName(parent, name, signal)
          if (!id || id === name || id === parent.id) return null
          const ag = agents && typeof agents.get === 'function' ? agents.get(id) : null
          return { id: String(id), running: Boolean(ag && ag.status === 'running') }
        } catch (error) {
          if (error?.code === 'AGENT_NAME_NOT_FOUND') return null
          throw error
        }
      }
      const deliver = async (childSessionId, dispatchMode) => {
        const actual = readAgentRoute(agents, childSessionId)
        return { childSessionId, dispatchMode, requestedRoute, actualRoute: actual.model, actualPreset: actual.preset }
      }
      const spawn = async (name) => {
        const activation = await subagents.startActivation({
          provider: member.provider,
          label: title,
          name,
          prompt: content,
          parent,
          ...(member.preset ? { agentPreset: member.preset } : {}),
          ...(agentOptions ? { agentOptions } : {}),
          signal,
          delivery: 'parent',
        })
        return String(activation.childId)
      }

      // Reuse an existing base instance when idle, or when continuing the same task.
      const base = await resolveInstance(baseName)
      if (base && (!base.running || (task && task.session && String(task.session) === base.id))) {
        await subagents.sendMessage(parent, base.id, content, { signal })
        return deliver(base.id, 'send_message')
      }

      const launchError = validateTeamMemberLaunch(subagents, member)
      if (launchError) throw new Error(launchError)

      if (!base) {
        try {
          return deliver(await spawn(baseName), 'spawn:' + member.provider)
        } catch (error) {
          if (error?.code !== 'DUPLICATE_AGENT_NAME') throw error
        }
      }

      // Base is busy on a different task (or name collided): add a parallel sibling.
      for (let i = 2; i <= 6; i++) {
        const sibling = baseName + '-' + i
        const taken = await resolveInstance(sibling)
        if (taken && !taken.running) {
          await subagents.sendMessage(parent, taken.id, content, { signal })
          return deliver(taken.id, 'send_message')
        }
        if (taken && taken.running) continue
        try {
          return deliver(await spawn(sibling), 'spawn:' + member.provider)
        } catch (error) {
          if (error?.code !== 'DUPLICATE_AGENT_NAME') throw error
        }
      }
      throw new Error('同角色并行实例已达上限，请等待现有成员空闲后重试。')
    })()
    memberDispatches.set(key, dispatch)
    try {
      return await dispatch
    } finally {
      if (memberDispatches.get(key) === dispatch) memberDispatches.delete(key)
    }
  }

  /**
   * Execute asynchronous subagent team actions (`task.dispatch`, `team.steer`, `team.interrupt`).
   * Works identically whether invoked from the model's `chief_board` tool or from the Web GUI.
   */
  async function executeSubagentAction(runtime, input, callerAgent, signal) {
    const rt = runtime || deps.hostState.activeRuntime
    const args = input && typeof input === 'object' ? input : {}
    const action = str(args.action, '')
    const by = str(args.by, callerAgent ? 'agent' : 'operator')
    const session = str(args.session, callerAgent && callerAgent.id ? String(callerAgent.id) : '')
    const templateName = action === 'task.dispatch' ? str(args.memberTemplate, '').trim() : ''
    const sessionRootId = resolveRootSessionId(session) || session
    // Resolve the workspace formation so the fixed roster boundary applies to
    // every task.dispatch path (not only memberTemplate), and so the live caller
    // is always the root coordinator for team dispatch.
    let dispatchRoster = null
    if (action === 'task.dispatch') {
      try {
        const scope = resolveTeamMemberScope(rt, sessionRootId)
        const inst = await getTeamRoleInstances(rt, sessionRootId)
        dispatchRoster = resolveTeamRoster(loadChiefState(), scope, { instancesByRole: inst.byRole })
      } catch { dispatchRoster = null }
    }
    const fixedMode = Boolean(dispatchRoster && dispatchRoster.fixed)
    const explicitRole = str(args.memberTemplate || args.agent || args.subagent || args.target, '').trim()
    const dynamicTeamMatch = Boolean(
      dispatchRoster && !dispatchRoster.fixed && explicitRole && dispatchRoster.byName.has(explicitRole),
    )
    const wantsRootCaller = Boolean(templateName) || fixedMode || dynamicTeamMatch
    const rootId = wantsRootCaller ? sessionRootId : (resolveRootSessionId(session, callerAgent) || sessionRootId)
    if (wantsRootCaller && callerAgent && String(callerAgent.id) !== rootId) {
      return { ok: false, error: '请通过当前根会话使用团队派工。' }
    }
    const file = boardFileFor(rootId || session)
    const subagents = rt ? rt.get('subagents') : null
    const agents = rt ? rt.get('agents') : null
    const sig = signal || new AbortController().signal

    if (!rootId && !session) {
      return { ok: false, error: 'no active session bound for subagent operation' }
    }

    const liveCaller = findLiveCallerAgent(rt, rootId || session, wantsRootCaller ? null : callerAgent)

    if (action === 'task.dispatch') {
      const taskId = str(args.taskId !== undefined ? args.taskId : args.id, '').trim()
      if (!taskId) return { ok: false, error: 'task.dispatch requires id (taskId)' }

      const boardSnapshot = loadBoard(file)
      const targetTask = boardSnapshot.tasks.find(t => t.id === taskId)
      if (!targetTask) return { ok: false, error: 'no such task: ' + taskId }

      const unresolved = (targetTask.blockedBy || []).filter(depId => {
        const dep = boardSnapshot.tasks.find(t => t.id === depId)
        return dep && dep.status !== 'done'
      })
      if (unresolved.length && asBool(args.force) !== true) {
        return { ok: false, error: '任务 #' + taskId + ' 仍有未完成的前置依赖: ' + unresolved.join(', ') + '（完成后将自动解锁，或传 force: true 强制派发）' }
      }

      const taskBoundTarget = str(targetTask.subagent || targetTask.owner, '').trim()
      const decision = selectDispatchMember(dispatchRoster || { fixed: false, byName: new Map(), other: null }, {
        requested: explicitRole || taskBoundTarget,
        taskSubagent: taskBoundTarget,
        allowSynthesize: Boolean(templateName),
      })
      const template = decision.member
      const forcedOther = Boolean(template && fixedMode && decision.bypassed)
      if (!template && templateName && !dispatchRoster) {
        return { ok: false, error: '当前工作区未启用团队编制或成员模板 ' + templateName }
      }
      if (template && (!subagents || !liveCaller || String(liveCaller.id) !== rootId)) {
        return { ok: false, error: '当前主会话尚未就绪，请打开主会话后重试。' }
      }
      const requestedTarget = str(template?.name || args.agent || args.subagent || args.target || targetTask.subagent || targetTask.owner, '').trim()
      const explicitPlanStepId = typeof args.planStepId === 'string' ? args.planStepId.trim().slice(0, 120) : ''
      const explicitTargetStepId = typeof args.targetPlanStepId === 'string' ? args.targetPlanStepId.trim().slice(0, 120) : ''
      const effectivePlanStepId = explicitPlanStepId || targetTask.planStepId || resolveActivePlanStepId(boardSnapshot)
      const effectiveTargetStepId = explicitTargetStepId || targetTask.targetPlanStepId || ''
      const briefTask = {
        ...targetTask,
        planStepId: effectivePlanStepId,
        targetPlanStepId: effectiveTargetStepId,
      }
      const extraPrompt = args.prompt || args.message || args.text
      const brief = buildTaskDispatchBrief(boardSnapshot, briefTask, extraPrompt)
      const templateBrief = template
        ? [template.role && '成员角色：' + template.role, template.prompt, brief].filter(Boolean).join('\n\n')
        : ''
      let dispatchedName = requestedTarget
      let childSessionId = ''
      let dispatchMode = 'assigned'
      let dispatchRoute = ''
      let dispatchPreset = ''

      if (template) {
        if (typeof subagents.resolveName !== 'function' || typeof subagents.startActivation !== 'function') {
          return { ok: false, error: '当前 DSH 宿主不支持命名子代理派工。' }
        }
        const locks = resolveWorkspaceConfig(loadChiefState(), rootId)?.lockedModelEfforts || {}
        const effort = callerAgent && locks[template.name] ? '' : template.effort
        try {
          const delivered = await dispatchToTeamMember({
            subagents, agents, parent: liveCaller, member: template, task: targetTask, brief: templateBrief, effort, signal: sig,
          })
          childSessionId = delivered.childSessionId
          dispatchMode = delivered.dispatchMode
          dispatchRoute = delivered.actualRoute || delivered.requestedRoute || ''
          dispatchPreset = delivered.actualPreset || ''
          deps.hostState.subagentRootMap.set(childSessionId, rootId)
        } catch (error) {
          return { ok: false, error: '向成员派工失败: ' + String(error?.message || error) }
        }
      } else if (requestedTarget.startsWith('session-') && agents && typeof agents.get === 'function') {
        // An explicitly selected standalone session retains its existing cross-session dispatch path.
        const targetSessionAgent = agents.get(requestedTarget)
        if (targetSessionAgent) {
          const delivered = await injectInto(targetSessionAgent, brief)
          if (!delivered.ok) return { ok: false, error: '向会话投递失败: ' + delivered.error }
          childSessionId = requestedTarget
          dispatchMode = 'session-inject'
        }
      } else if (subagents && liveCaller) {
        // Case 2: Use DSH native subagent service (continue existing subagent or spawn/fork a new one)
        if (typeof subagents.resolveName !== 'function' || typeof subagents.startActivation !== 'function') {
          return {
            ok: false,
            error: '当前 DSH 宿主不支持命名子代理 API（缺少 subagents.resolveName / startActivation，例如 0.2.2-rc.1 为重构前旧接口），请将 DSH 升级至 >= 0.2.2-rc.2 后再使用子代理派发与插话。',
          }
        }
        const providerName = str(args.provider, targetTask.preset === 'fork' ? 'fork' : 'spawn') || 'spawn'
        const preset = str(args.preset, targetTask.preset && targetTask.preset !== 'fork' && targetTask.preset !== 'spawn' ? targetTask.preset : '')
        const candidateName = sanitizeSubagentName(requestedTarget, targetTask.id)
        const reqEffortRaw = str(args.reasoningEffort || args.effort, '').trim().toLowerCase()
        let allowedEffort = TEAM_MEMBER_EFFORTS.includes(reqEffortRaw) ? reqEffortRaw : ''
        if (allowedEffort) {
          try {
            const effCfg = resolveWorkspaceConfig(loadChiefState(), rootId)
            const locks = (effCfg && effCfg.lockedModelEfforts) || {}
            const isHuman = by === 'operator' || by === 'user'
            if (!isHuman && (locks[candidateName] || locks[requestedTarget])) {
              allowedEffort = ''
            }
          } catch {}
        }

        let existingTargetId = ''
        if (requestedTarget && requestedTarget !== 'agent' && requestedTarget !== 'operator' && requestedTarget !== 'lead') {
          try {
            const resolved = await subagents.resolveName(liveCaller, requestedTarget, sig)
            // Preserve explicit native Session IDs while treating a name echoed by resolveName as a miss.
            if (resolved !== requestedTarget || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedTarget)) {
              existingTargetId = resolved
            }
          } catch {}
          if (!existingTargetId && requestedTarget !== candidateName) {
            try {
              const resolved = await subagents.resolveName(liveCaller, candidateName, sig)
              if (resolved !== candidateName) existingTargetId = resolved
            } catch {}
          }
        }

        if (existingTargetId && existingTargetId !== String(liveCaller.id)) {
          if (allowedEffort && agents && typeof agents.get === 'function') {
            try {
              const exAg = agents.get(existingTargetId)
              if (exAg && exAg.model && typeof exAg.model.select === 'function') {
                const cur = typeof exAg.model.current === 'function' ? exAg.model.current() : {}
                await exAg.model.select({ ...(cur || {}), reasoningEffort: allowedEffort })
              }
            } catch {}
          }
          await subagents.sendMessage(liveCaller, existingTargetId, [{ type: 'text', text: brief }], { signal: sig })
          dispatchedName = requestedTarget || candidateName
          childSessionId = String(existingTargetId)
          deps.hostState.subagentRootMap.set(childSessionId, rootId)
          dispatchMode = 'send_message'
        } else {
          let activation
          try {
            activation = await subagents.startActivation({
              provider: providerName,
              label: targetTask.title.slice(0, 48),
              name: candidateName,
              prompt: [{ type: 'text', text: brief }],
              parent: liveCaller,
              ...(preset ? { agentPreset: preset } : {}),
              ...(allowedEffort ? { agentReasoningEffort: allowedEffort, reasoningEffort: allowedEffort } : {}),
              signal: sig,
              delivery: 'parent',
            })
          } catch (spawnErr) {
            // If name collision occurred, retry with a unique suffix
            const msg = String(spawnErr && spawnErr.message ? spawnErr.message : spawnErr)
            if (/already exists|unique|taken|duplicate/i.test(msg)) {
              const fallbackName = sanitizeSubagentName(candidateName + '-' + Math.random().toString(36).slice(2, 5), targetTask.id)
              activation = await subagents.startActivation({
                provider: providerName,
                label: targetTask.title.slice(0, 48),
                name: fallbackName,
                prompt: [{ type: 'text', text: brief }],
                parent: liveCaller,
                ...(preset ? { agentPreset: preset } : {}),
                ...(allowedEffort ? { agentReasoningEffort: allowedEffort, reasoningEffort: allowedEffort } : {}),
                signal: sig,
                delivery: 'parent',
              })
            } else {
              return { ok: false, error: '启动子代理失败: ' + msg }
            }
          }
          dispatchedName = String((activation && activation.name) || candidateName)
          childSessionId = String((activation && activation.childId) || '')
          if (childSessionId) deps.hostState.subagentRootMap.set(childSessionId, rootId)
          dispatchMode = 'spawn:' + providerName
        }
      } else {
        dispatchedName = sanitizeSubagentName(requestedTarget, targetTask.id)
        dispatchMode = 'board-only (no live parent agent active)'
      }

      const updated = withBoardLock(file, () => {
        const board = loadBoard(file)
        const task = board.tasks.find(t => t.id === taskId)
        if (!task) return { ok: false, error: 'no such task: ' + taskId }
        task.status = 'doing'
        task.owner = dispatchedName
        task.subagent = dispatchedName
        if (childSessionId) task.session = childSessionId
        if (template && dispatchMode !== 'send_message') task.preset = dispatchPreset || template.preset || template.provider
        else if (!template && args.preset) task.preset = str(args.preset, '').slice(0, 80)
        if (explicitPlanStepId) task.planStepId = explicitPlanStepId
        else if (!task.planStepId) {
          const autoStep = resolveActivePlanStepId(board)
          if (autoStep) task.planStepId = autoStep
        }
        if (explicitTargetStepId) task.targetPlanStepId = explicitTargetStepId
        task.dispatchedAt = nowMs()
        task.updatedAt = nowMs()
        board.cursor = {
          ...(board.cursor || {}),
          at: nowMs(),
          step: '已派发 #' + task.id + ' ' + task.title.slice(0, 60) + ' → ' + dispatchedName,
          expectedTaskId: task.id,
          by,
          session: rootId || session,
        }
        pushLog(board, '🚀 派发任务 #' + task.id + '「' + task.title.slice(0, 36) + '」→ 子代理 ' + dispatchedName + ' (' + dispatchMode + ')'
          + (childSessionId ? ' · 会话 ' + childSessionId : '')
          + (forcedOther ? ' [固定编制失配→other]' : '')
          + (dispatchRoute ? ' · 实际模型 ' + dispatchRoute : ''), by, rootId || session)
        return { ok: true, task, board: saveBoard(board, file) }
      })
      if (!updated.ok) return updated
      const roster = await refreshSubagentTree(rt, rootId || session, updated.board)
      return {
        ok: true,
        dispatched: {
          taskId, agent: dispatchedName, childSessionId, mode: dispatchMode,
          role: template ? template.name : '',
          formationMode: dispatchRoster ? dispatchRoster.mode : '',
          forcedOther,
          requestedModel: template && template.modelProvider && template.model ? template.modelProvider + '/' + template.model : '',
          actualModel: dispatchRoute,
          actualPreset: dispatchPreset,
        },
        task: updated.task,
        board: updated.board,
        subagents: roster,
      }
    }

    if (action === 'team.steer') {
      const taskId = str(args.taskId !== undefined ? args.taskId : args.id, '').trim()
      const boardSnapshot = loadBoard(file)
      const linkedTask = taskId ? boardSnapshot.tasks.find(t => t.id === taskId) : null
      const targetName = str(args.agent || args.subagent || args.target || (linkedTask && (linkedTask.subagent || linkedTask.owner)), '').trim()
      const text = str(args.message || args.prompt || args.text || args.note, '').trim()
      if (!targetName) return { ok: false, error: 'team.steer requires agent name or task id with assigned subagent' }
      if (!text) return { ok: false, error: 'team.steer requires message / prompt text' }
      if (!subagents || !liveCaller) return { ok: false, error: 'subagents service or live caller agent unavailable' }
      if (typeof subagents.resolveName !== 'function') {
        return {
          ok: false,
          error: '当前 DSH 宿主不支持命名子代理 API（缺少 subagents.resolveName，例如 0.2.2-rc.1 为重构前旧接口），请将 DSH 升级至 >= 0.2.2-rc.2 后再使用子代理派发与插话。',
        }
      }

      let targetId = ''
      try {
        targetId = await subagents.resolveName(liveCaller, targetName, sig)
      } catch (err) {
        return { ok: false, error: '找不到子代理 "' + targetName + '": ' + String(err && err.message ? err.message : err) }
      }
      const messageId = await subagents.sendMessage(liveCaller, targetId, [{ type: 'text', text }], { signal: sig })
      const updated = withBoardLock(file, () => {
        const board = loadBoard(file)
        const task = taskId
          ? board.tasks.find(t => t.id === taskId)
          : board.tasks.find(t => (t.subagent === targetName || t.owner === targetName) && t.status !== 'done')
        if (task) {
          task.status = 'doing'
          task.updatedAt = nowMs()
        }
        pushLog(board, '💬 向子代理 ' + targetName + ' 发送引导指令：' + text.slice(0, 60), by, rootId || session)
        return { ok: true, task, board: saveBoard(board, file) }
      })
      const roster = await refreshSubagentTree(rt, rootId || session, updated.board)
      return { ok: true, messageId, agent: targetName, board: updated.board, subagents: roster }
    }

    if (action === 'team.interrupt') {
      const taskId = str(args.taskId !== undefined ? args.taskId : args.id, '').trim()
      const boardSnapshot = loadBoard(file)
      const linkedTask = taskId ? boardSnapshot.tasks.find(t => t.id === taskId) : null
      const targetName = str(args.agent || args.subagent || args.target || (linkedTask && (linkedTask.subagent || linkedTask.owner)), '').trim()
      if (!targetName) return { ok: false, error: 'team.interrupt requires agent name or task id' }
      if (!subagents || !liveCaller) return { ok: false, error: 'subagents service or live caller agent unavailable' }
      if (typeof subagents.resolveName !== 'function') {
        return {
          ok: false,
          error: '当前 DSH 宿主不支持命名子代理 API（缺少 subagents.resolveName，例如 0.2.2-rc.1 为重构前旧接口），请将 DSH 升级至 >= 0.2.2-rc.2 后再使用子代理派发与插话。',
        }
      }
      if (typeof subagents.interrupt !== 'function') {
        return { ok: false, error: '当前 DSH 宿主不支持 subagents.interrupt，请升级至 >= 0.2.2-rc.2' }
      }

      let targetId = ''
      try {
        targetId = await subagents.resolveName(liveCaller, targetName, sig)
      } catch (err) {
        return { ok: false, error: '找不到子代理 "' + targetName + '": ' + String(err && err.message ? err.message : err) }
      }
      subagents.interrupt(targetId, { kind: 'ancestor', agent: liveCaller })
      const updated = withBoardLock(file, () => {
        const board = loadBoard(file)
        const task = taskId
          ? board.tasks.find(t => t.id === taskId)
          : board.tasks.find(t => (t.subagent === targetName || t.owner === targetName) && t.status === 'doing')
        if (task && asBool(args.keepDoing) !== true) {
          task.status = 'blocked'
          task.note = (task.note ? task.note + '\n' : '') + '[已中断子代理 ' + targetName + ']'
          task.updatedAt = nowMs()
        }
        pushLog(board, '⏹ 已请求中断子代理：' + targetName, by, rootId || session)
        return { ok: true, task, board: saveBoard(board, file) }
      })
      const roster = await refreshSubagentTree(rt, rootId || session, updated.board)
      return { ok: true, interrupted: targetName, board: updated.board, subagents: roster }
    }

    return { ok: false, error: 'unknown subagent action: ' + action }
  }

  /**
   * Mirror native `subagent` / `subagent_fork` / `send_message` / `interrupt_agent`
   * tool calls into the shared root chief board so the visual DAG always reflects
   * live subagent delegations even when the model calls native tools directly.
   */
  function syncSubagentToolCall(runtime, exec, result) {
    try {
      const caller = exec && exec.agent ? exec.agent : null
      const sessionId = caller && caller.id ? String(caller.id) : ''
      if (!sessionId) return
      const rootId = resolveRootSessionId(sessionId, caller)
      const file = boardFileFor(rootId || sessionId)
      const toolName = String((exec && exec.name) || '')
      const args = exec && typeof exec.arguments === 'object' && exec.arguments
        ? exec.arguments
        : (typeof exec?.arguments === 'string' ? safe(() => JSON.parse(exec.arguments), {}) : {})

      if (toolName === 'subagent' || toolName === 'subagent_fork') {
        // Extract started subagent name from presentationMeta, structured value, or rendered text
        let childName = ''
        if (result && result.value && typeof result.value.name === 'string') {
          childName = result.value.name
        } else if (result && Array.isArray(result.content)) {
          const txt = result.content.map(c => c && c.text ? c.text : '').join(' ')
          const m = /started subagent\s+([^\s]+)/i.exec(txt)
          if (m) childName = m[1]
        }
        if (!childName) childName = str(args.name, 'subagent')
        const shortChild = childName.split('/').pop()
        const desc = str(args.description, '').trim() || ('子代理任务: ' + childName)
        const promptText = str(args.prompt, '').trim()
        const presetVal = str(args.agent_preset, toolName === 'subagent_fork' ? 'fork' : 'spawn')

        withBoardLock(file, () => {
          const board = loadBoard(file)
          // Find an existing open task matching this subagent owner or title
          let task = board.tasks.find(t =>
            t.status !== 'done' && (
              t.subagent === childName ||
              t.owner === childName ||
              t.subagent === shortChild ||
              t.owner === shortChild ||
              (desc && t.title.toLowerCase() === desc.toLowerCase())
            ),
          )
          if (task) {
            task.status = 'doing'
            task.owner = childName
            task.subagent = childName
            task.preset = task.preset || presetVal
            if (!task.intent && promptText) task.intent = promptText.slice(0, CAP_TASK_INTENT)
            task.dispatchedAt = nowMs()
            task.updatedAt = nowMs()
          } else {
            const parentId = (board.cursor && board.cursor.expectedTaskId && board.tasks.some(t => t.id === board.cursor.expectedTaskId))
              ? board.cursor.expectedTaskId
              : ''
            task = normalizeTask({
              id: newId('t'),
              title: desc.slice(0, CAP_TASK_TITLE),
              note: '',
              status: 'doing',
              priority: 'normal',
              owner: childName,
              subagent: childName,
              preset: presetVal,
              dispatchedAt: nowMs(),
              session: rootId || sessionId,
              intent: promptText.slice(0, CAP_TASK_INTENT),
              evidence: '',
              blockedBy: [],
              parentId,
              createdAt: nowMs(),
              updatedAt: nowMs(),
            })
            board.tasks.push(task)
          }
          pushLog(board, '🤖 自动同步子代理委派：' + childName + ' → #' + task.id + '「' + task.title.slice(0, 40) + '」', 'agent', rootId || sessionId)
          saveBoard(board, file)
        })
        refreshSubagentTree(runtime, rootId || sessionId).catch(() => {})
      } else if (toolName === 'send_message') {
        const target = str(args.agent, '').trim()
        const msg = str(args.message, '').trim()
        if (!target) return
        withBoardLock(file, () => {
          const board = loadBoard(file)
          const task = board.tasks.find(t => (t.subagent === target || t.owner === target) && t.status !== 'done')
          if (task && task.status !== 'doing') {
            task.status = 'doing'
            task.updatedAt = nowMs()
          }
          pushLog(board, '💬 消息投递 → ' + target + '：' + msg.slice(0, 50), 'agent', rootId || sessionId)
          saveBoard(board, file)
        })
      } else if (toolName === 'interrupt_agent') {
        const target = str(args.agent, '').trim()
        if (!target) return
        withBoardLock(file, () => {
          const board = loadBoard(file)
          pushLog(board, '⏹ 中断子代理：' + target, 'agent', rootId || sessionId)
          saveBoard(board, file)
        })
      }
    } catch {}
  }

  /**
   * Shared fetch for the official Agent Team board. All three renderHandoff call
   * sites need it, and each one used to inline its own try/catch — drift waiting
   * to happen. The caller passes whatever agent handle the context exposes
   * (exec.agent for tools, spCtx.agent for the system prompt, a sessionId string
   * for the panel API — listTasks only needs a stable id).
   */
  function fetchTeamTasks(runtime, agent) {
    try {
      const svc = runtime.get('agentTeams')
      if (!svc || typeof svc.listTasks !== 'function' || !agent) return undefined
      return svc.listTasks(agent) || undefined
    } catch { return undefined }
  }

  return {
    resolveRootSessionId,
    resolveAgentIdentity,
    refreshSubagentTree,
    getSubagentRoster,
    probeSubagentSupport,
    agentOf,
    sessionOf,
    sessionName,
    dateStamp,
    transcriptTimes,
    sanitizeSubagentName,
    buildTaskDispatchBrief,
    isInternalProfileCwd,
    listWorkspaceRows,
    resolveWorkspaceIdForSession,
    resolveTeamMemberScope,
    getWorkspaceTeamMembers,
    validateTeamMemberLaunch,
    getTeamRoleInstances,
    resolveTeamFormationView,
    dispatchToTeamMember,
    getSessionCwd,
    getSessionContextBreakdown,
    linkedPeersForSession,
    executeHostSessionCompaction,
    makeChiefDeps,
    findLiveCallerAgent,
    executeSubagentAction,
    syncSubagentToolCall,
    fetchTeamTasks,
  }
}
