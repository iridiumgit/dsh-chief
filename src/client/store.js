/**
 * store.js
 *
 * Centralized client store, subscription/patch bus, runtime DOM/Cordis handles, and sidebar navigation helpers.
 */

import { React } from './react-runtime.js'
import { SIDE_ID, BRAND_NAME, DEFAULT_UI_SKIN, UI_SKIN_OPTIONS } from './constants.js'
import { readSavedUiLang } from './i18n.js'
import {
  readSavedCustomSkin,
  writeSavedCustomSkin,
  applyCustomSkinStyle,
  normalizeCustomSkinConfig,
  saveCustomWallpaperBlob,
  loadCustomWallpaperBlob,
  deleteCustomWallpaperBlob,
  createManagedWallpaperUrl,
  buildInlineWallpaperFallback,
} from './custom-theme.js'

const PLACEMENT_STORAGE_KEY = 'dsh-chief:placement-pref'
const SKIN_STORAGE_KEY = 'dsh-chief:ui-skin'
const NAV_LAYOUT_STORAGE_KEY = 'dsh-chief:nav-layout'
const HOST_GLASS_STORAGE_KEY = 'dsh-chief:host-glass'
const FONT_SCALE_STORAGE_KEY = 'dsh-chief:font-scale'
const CLAUDE_FONT_STORAGE_KEY = 'dsh-chief:claude-font'
const UI_EXPERIENCE_MODE_KEY = 'dsh-chief:ui-experience-mode'
const CUSTOM_NAV_ICONS_KEY = 'dsh-chief:custom-nav-icons'

export const CUI_ALL_PRIMARY_NAV_KEYS = ['chief', 'tasks', 'missions', 'team', 'peers', 'archive', 'extmem']
export const CUI_ALL_TOOL_NAV_KEYS = ['boundaries', 'extensions', 'portability', 'theme', 'settings']

export function readSavedHostGlass() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      return localStorage.getItem(HOST_GLASS_STORAGE_KEY) === '1'
    }
  } catch {}
  return false
}

export function normalizeFontScale(raw) {
  const clean = String(raw || '').trim().toLowerCase()
  return ['compact', 'standard', 'large'].includes(clean) ? clean : 'standard'
}

export function readSavedFontScale() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(FONT_SCALE_STORAGE_KEY)
      if (raw) return normalizeFontScale(raw)
    }
  } catch {}
  return 'standard'
}

export function normalizeClaudeFont(raw) {
  const clean = String(raw || '').trim().toLowerCase()
  return clean === 'system' ? 'system' : 'official'
}

export function readSavedClaudeFont() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(CLAUDE_FONT_STORAGE_KEY)
      if (raw) return normalizeClaudeFont(raw)
    }
  } catch {}
  return 'official'
}

export function normalizeUiExperienceMode(raw) {
  return String(raw || '').trim().toLowerCase() === 'expert' ? 'expert' : 'simple'
}

export function readSavedUiExperienceMode() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(UI_EXPERIENCE_MODE_KEY)
      if (raw) return normalizeUiExperienceMode(raw)
    }
  } catch {}
  return 'simple'
}

export function normalizeCustomNavIcons(raw) {
  if (!raw || typeof raw !== 'object') return null
  const rawPrimary = Array.isArray(raw.primary) ? raw.primary : []
  const rawTools = Array.isArray(raw.tools) ? raw.tools : []
  const primarySet = new Set(CUI_ALL_PRIMARY_NAV_KEYS)
  const toolSet = new Set(CUI_ALL_TOOL_NAV_KEYS)
  const primary = []
  for (const k of rawPrimary) {
    const clean = String(k || '').trim()
    if (primarySet.has(clean) && !primary.includes(clean)) primary.push(clean)
  }
  if (!primary.includes('chief')) primary.unshift('chief')
  const tools = []
  for (const k of rawTools) {
    const clean = String(k || '').trim()
    if (toolSet.has(clean) && !tools.includes(clean)) tools.push(clean)
  }
  return { primary, tools }
}

export function readSavedCustomNavIcons() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(CUSTOM_NAV_ICONS_KEY)
      if (raw) return normalizeCustomNavIcons(JSON.parse(raw))
    }
  } catch {}
  return null
}

export function normalizeNavLayout(raw) {
  const clean = String(raw || '').trim().toLowerCase()
  return clean === 'top' ? 'top' : 'sidebar'
}

export function readSavedNavLayout() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(NAV_LAYOUT_STORAGE_KEY)
      if (raw) return normalizeNavLayout(raw)
    }
  } catch {}
  return 'sidebar'
}

export function normalizeUiSkin(raw) {
  const clean = String(raw || '').trim().toLowerCase()
  return UI_SKIN_OPTIONS.some(o => o.key === clean) ? clean : DEFAULT_UI_SKIN
}

export function readSavedUiSkin() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(SKIN_STORAGE_KEY)
      if (raw) return normalizeUiSkin(raw)
    }
  } catch {}
  return DEFAULT_UI_SKIN
}

const DEFAULT_PLACEMENT_PREF = {
  placement: 'both',
  showComposerEntry: true,
  showCornerTrigger: false,
  autoOpenRightbar: false,
  hideInSubagent: true,
  subagentOpenMode: 'tab',
}

export function normalizePlacementPref(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const placement = ['both', 'topTab', 'sidebar'].includes(src.placement)
    ? src.placement
    : DEFAULT_PLACEMENT_PREF.placement
  const subagentOpenMode = src.subagentOpenMode === 'split' ? 'split' : 'tab'
  return {
    placement,
    showComposerEntry: src.showComposerEntry !== false,
    showCornerTrigger: src.showCornerTrigger === true,
    autoOpenRightbar: src.autoOpenRightbar === true,
    hideInSubagent: src.hideInSubagent !== false,
    subagentOpenMode,
  }
}

export function readSavedPlacementPref() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(PLACEMENT_STORAGE_KEY)
      if (raw) return normalizePlacementPref(JSON.parse(raw))
    }
  } catch {}
  return { ...DEFAULT_PLACEMENT_PREF }
}

export const store = {
  open: false,
  panel: '',
  dock: false,
  convView: false,
  tab: 'chief',
  teamSnapshot: null,
  teamSnapshotError: false,
  board: null,
  boundaries: null,
  error: '',
  notice: '',
  busy: false,
  settingsSubTab: 'basics',
  sessionId: '',
  inputActions: null,
  searchOpen: false,
  askText: '',
  askHits: null,
  askNote: '',
  editTaskId: '',
  editTaskTitle: '',
  editTaskNote: '',
  editTaskIntent: '',
  editTaskEvidence: '',
  editTaskParentId: '',
  editTaskPlanStepId: '',
  editTaskTargetPlanStepId: '',
  editTaskBlockedBy: [],
  selectedTaskId: '',
  focusTaskId: '',
  taskBoardMode: 'beam',
  taskViewMode: 'canvas',
  planObjCollapsed: false,
  topoSectionCollapsed: true,
  boardSectionCollapsed: false,
  handoffSectionCollapsed: true,
  chiefDigestCollapsed: false,
  peersNetCollapsed: false,
  peersMailCollapsed: false,
  graphDir: 'TD',
  taskStatusFilter: 'all',
  filterAgent: '',
  fleetCollapsed: false,
  fleetShowAll: false,
  pyramidShowAllAgents: false,
  showInternalProbes: false,
  subagents: [],
  agentIdentity: null,
  handoffText: '',
  handoffEdit: null,
  targets: [],
  target: 'new',
  pending: null,
  autoInject: true,
  guardIdle: true,
  guardMaxPerSession: 3,
  guardShortAnswer: 600,
  transferNote: '',
  handoffBusy: false,
  copied: false,
  exported: false,
  transferred: false,
  editNoteId: '',
  editNoteTitle: '',
  editNoteBody: '',
  editNoteTags: '',
  editNoteShared: false,
  newNote: false,
  boundDraft: { allowed: '', forbidden: '', notes: '' },
  boundPinDraft: { allowed: false, forbidden: false, notes: false },
  boundSelected: { allowed: [], forbidden: [], notes: [] },
  boundConsolidating: '',
  boundSubTab: 'rules',
  boundCollapsedCols: {},
  wallCollapsed: false,
  wallSelectedIds: [],
  wallMergeError: '',
  qaCollapsedTurnIds: {},
  chiefWorkFx: null,
  guardWalls: [],
  wallFormOpen: false,
  wallDraftTitle: '',
  wallDraftPattern: '',
  wallDraftField: 'forbid_cmd',
  wallDraftScope: 'global',
  githubStarState: {
    starCount: null,
    starred: null,
    ghAvailable: false,
    ghAuthenticated: false,
    syncedVia: 'public',
    busy: false,
  },
  // DSH Chief state
  chiefMeta: {
    chiefName: '',
    chatterMode: 'keypoint',
    runMode: 'off',
    managedIdleTimeoutMs: 15 * 60 * 1000,
    notifyEnabled: true,
    notifySound: false,
    tts: {
      enabled: false,
      provider: 'deepseek',
      voiceId: 'stella',
      format: 'wav',
      filterMarkdown: true,
      baseUrl: '',
      model: 'tts-1',
      apiKeyEnv: '',
      apiKey: '',
      hasApiKey: false,
      browserVoice: '',
      speed: 1.0,
      volume: 0.9,
      autoSpeakAlerts: false,
      autoSpeakReplies: false,
      speechStyle: 'brief',
      fallbackToBrowser: true,
      timeoutMs: 18000,
      handsFreeVad: false,
      vadSilenceMs: 1300,
    },
    stt: null,
    missionMeta: null,
    remotePager: {
      enabled: false,
      channel: 'feishu',
      hasWebhookUrl: false,
      webhookHostHint: '',
      hasSecret: false,
      hasTelegramBotToken: false,
      telegramChatId: '',
      quietPrefix: '[DSH 助手]',
      cooldownSec: 15,
      events: {
        approvalRequired: true,
        wallBlocked: true,
        hazardHalt: true,
        taskDone: true,
        budgetBreak: true,
      },
    },
    uiLang: 'auto',
    managedBudgetMaxCalls: 30,
    managedBudgetMaxTokens: 300000,
    llmLedgerSummary: null,
    alertEvents: [],
    paceMode: 'manual',
    stopped: false,
    permissionMode: 'advisor',
    thinkingEffort: 'auto',
    teamEffortMode: 'auto',
    lockedModelEfforts: {},
    chiefRiskVerified: false,
    chiefRiskAck: null,
    pendingApprovals: [],
    pendingElevation: null,
    auditLog: [],
    autoPilot: false,
    globalSafetyGuardEnabled: true,
    sessionSafetyGuardEnabled: true,
    tacticalModes: {
      intervention: false,
      maxInterventionTurns: 10,
      strictVerify: false,
      autoCompact: false,
      smartCompact: false,
      compactThresholdMode: 'pct',
      compactThresholdPct: 80,
      compactThresholdTokens: 64000,
      compactThresholdInput: '64K',
      redlineSentinel: false,
      conciseBrief: false,
      safetyGuardEnabled: true,
    },
    runtimeGuard: {
      consecutiveInterventionTurns: 0,
      lastInterventionSignature: '',
      circuitBroken: false,
      circuitReason: '',
      lastCompactedSeq: 0,
      lastCompactedAt: 0,
    },
    flippedCount: 0,
    modelRef: '',
    followModelRef: '',
    resolvedModelRef: '',
    advisorEnabled: true,
    advisorDefaultModelRef: '',
    advisorDisabled: false,
    advisorEffectiveEnabled: true,
    advisorContextTier: 'standard',
    advisorVision: true,
    advisorConsults: null,
    pendingSuggestions: 0,
    factsCount: 0,
    mailboxCount: 0,
    linkedPeersCount: 0,
    activeWork: null,
    backendBuild: '',
  },
  ttsPlayer: {
    status: 'idle',
    itemId: '',
    label: '',
    provider: '',
    error: '',
  },
  ttsStatusInfo: null,
  voiceModeActive: false,
  voiceStageMinimized: false,
  voiceHandsFree: false,
  voiceHandsFreeStandby: false,
  voiceWakeEnabled: false,
  voiceWakeListening: false,
  voiceWakeLastHeard: '',
  voiceWakeLastHeardAt: 0,
  voiceWakeError: '',
  voiceVadHeardSpeech: false,
  voiceRecState: 'idle',
  voiceRecPurpose: '',
  voiceRecElapsedMs: 0,
  voiceRecLevel: 0,
  voiceInterimText: '',
  voiceHandoffDraft: '',
  voiceInboxData: null,
  pagerStatusInfo: null,
  seenBackendWorkIds: {},
  staleBackendDetected: false,
  staleBackendDismissed: false,
  hostCompat: null,
  hostCompatDismissed: false,
  handoffMeta: {
    source: 'auto',
    isCustom: false,
    pinned: false,
    syncOnDigest: false,
    isIncomplete: false,
    isStale: false,
    hasNarrativeUpdate: false,
    autoText: '',
    updatedAt: 0,
  },
  handoffEditing: false,
  handoffDraft: '',
  handoffWarnModal: null,
  peerLinkConfirmModal: null,
  mailChannelFilter: 'all',
  mailOpenDrawers: {},
  secView: null,
  secBusy: false,
  chiefQuickAction: '',
  secRegenerating: false,
  secInput: '',
  secImages: [],
  secQuoteTask: null,
  blockerDockDismissKey: '',
  secDragOver: false,
  secTarget: 'auto',
  secMode: 'steer',
  secLatestReply: null,
  secModelMenuOpen: false,
  secPaceMenuOpen: false,
  secPermMenuOpen: false,
  tacticalMenuOpen: false,
  interventionModalOpen: false,
  interventionAgreed: false,
  unlimitedTurnsModalOpen: false,
  autoPilotConfirmOpen: false,
  awayPresetModalOpen: false,
  awayPresetAgreed: false,
  missionSwapModalOpen: false,
  missionsCatalog: [],
  liveSessionsPulse: [],
  missionNewOpen: false,
  missionNewTitle: '',
  missionNewCwd: '',
  missionNewObj: '',
  missionClaimDismissed: {},
  mainPageMode: 'workbench',
  uiLangPref: readSavedUiLang(),
  uiSkin: readSavedUiSkin(),
  navLayout: readSavedNavLayout(),
  hostGlass: readSavedHostGlass(),
  fontScale: readSavedFontScale(),
  claudeFont: readSavedClaudeFont(),
  uiExperienceMode: readSavedUiExperienceMode(),
  customNavIcons: readSavedCustomNavIcons(),
  chiefSubTab: 'all',
  tasksSubTab: 'plan',
  boundSubTab: 'walls',
  extMemSubTab: 'book',
  diyLocalPage: 'skin',
  customSkin: readSavedCustomSkin(),
  customThemeModalOpen: false,
  skinMenuOpen: false,
  placementPref: readSavedPlacementPref(),
  seenAlertEventIds: {},
  ledgerExpanded: false,
  settingsOpen: false,
  themeOpen: false,
  themeStudioTab: 'presets',
  diyWorkshopTab: 'hub',
  chiefRiskModalOpen: false,
  chiefRiskAgreed: false,
  chiefRiskBusy: false,
  safetyGuardModalOpen: false,
  safetyGuardModalScope: 'session',
  safetyGuardAgreed: false,
  safetyGuardPauseWalls: false,
  safetyGuardBusy: false,
  dismissedApprovalIds: {},
  openApprovalModalId: '',
  approvalBusyId: '',
  dismissedElevationIds: {},
  elevationChosenMode: '',
  elevationAgreed: false,
  elevationBusy: false,
  auditLogModalOpen: false,
  archiveRelayModal: null,
  relayArchivesBusy: false,
  distillGlobalModal: null,
  distillBusy: false,
  chiefAdviceModal: null,
  seenAdvicePopupIds: {},
  hazardHaltModal: null,
  seenHazardAlertIds: {},
  compactInputDraft: null,
  compactLowWarning: '',
  precipitateModal: null,
  deployArchivePolicy: 'none',
  deployDrawer: '',
  planResetPrompt: null,
  secModelsCatalog: null,
  // Engineering Memory Filing Cabinet (统一资料流 + 桌面/分范围筛选)
  archiveTabScope: 'all',
  archiveSearchOpen: false,
  archiveMoreMenuOpen: false,
  archiveShowEmptyDrawers: false,
  archiveSelectMode: false,
  chiefMoreMenuOpen: false,
  boundMoreMenuOpen: false,
  chiefDisclaimerOpen: false,
  archiveUnboundSession: false,
  archiveSessionLoaded: false,
  globalVaultLoaded: false,
  globalVaultStaleBlocked: false,
  globalVaultDiffFilter: 'all',
  globalShowLocalOnlyDrawer: false,
  archiveDiffSummary: null,
  selectedArchiveMap: {},
  archiveDeskItems: [],
  archiveDeskLoaded: false,
  archiveFocusKey: '',
  archiveOpenDeskSettings: false,
  archiveCounts: {
    sessionCount: 0,
    globalCount: 0,
    globalMountedCount: 0,
    precipitatedCount: 0,
    flippedCount: 0,
    unboundSession: false,
  },
  archiveMeta: {
    projectKey: '',
    activeCabinetId: '',
    cabinetCount: 0,
    totalCount: 0,
    folderCount: 0,
    takenOutCount: 0,
    unorganizedCount: 0,
    precipitatedCount: 0,
    flippedCount: 0,
  },
  archiveLoaded: false,
  archiveLoading: false,
  archiveOrganizing: false,
  archiveOrganizeOpen: false,
  archiveOrganizeScope: 'unorganized',
  archiveOrganizePrompt: '',
  archiveHarvesting: false,
  archiveSweeping: false,
  archivePrecipitating: false,
  archiveProjectKey: '',
  archiveCabinetId: '',
  archiveCabinets: [],
  archiveFolders: [],
  archiveItems: [],
  archiveDesktop: { pinnedDocuments: [], usedTokens: 0, tokenBudget: 2400, maxItems: 6, usagePct: 0, recentlyUnpinnedWatch: [] },
  archiveViewerSummary: null,
  globalVaultFolders: [],
  globalVaultItems: [],
  archivePrecipitated: [],
  precipitatedFolders: [],
  precipitatedViewerSummary: null,
  precipOpenDrawers: { coords: true, incidents: true, contracts: true, ops: true, plans: true, inbox: true },
  flippedPrecipitatedIds: [],
  archiveNewCabinetOpen: false,
  archiveNewCabinetName: '',
  archiveDetails: {},
  archiveDetailLoading: {},
  archiveOpenFolders: {},
  archiveOpenFiles: {},
  archiveOpenPoints: {},
  archiveRawView: {},
  archiveFilterClip: 'all',
  archiveQuery: '',
  archiveEditor: null,
  archiveMoveId: '',
  archiveNewFolderOpen: false,
  archiveNewFolderName: '',
  archiveSearchBusy: false,
}

const listeners = new Set()

export const runtimeRefs = {
  panelEl: null,
  navigation: null,
  layout: null,
  hostCtx: null,
  secInputEl: null,
  convViewOpenView: null,
  dockMountCount: 0,
  sessionClearTimer: null,
  boundSessionGeneration: 0,
  initialRightbarSeeded: false,
  userDismissedChief: false,
  alertBaselineBySession: {},
  ttsChatBaselineBySession: {},
  ttsSeenChatIds: {},
  ttsLastAutoAlertAt: 0,
  voiceControllerOwner: null,
  triggerVoiceAction: null,
  cancelVoiceCapture: null,
  activateVoiceByWakeCall: null,
  exitVoiceMode: null,
  toggleVoiceMode: null,
  toggleWakeWord: null,
}

let noticeTimer = null

let seedAt = 0

export const SESSION_SOURCES = new Map()

export function notify() {
  for (const listener of listeners) {
    try {
      listener()
    } catch (error) {
      console.error('dsh-chief listener failed', error)
    }
  }
}

export function patch(next) {
  Object.assign(store, next)
  if (next && typeof next.notice === 'string' && next.notice) {
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => {
      if (store.notice === next.notice) patch({ notice: '' })
    }, 2800)
  }
  notify()
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useStore() {
  const [, bump] = React.useState(0)
  React.useEffect(() => subscribe(() => bump(v => v + 1)), [])
  return store
}

/* ----------------------------------------------------------- text helpers */

/** Jump directly to the visual Pyramid view and spotlight-frame the subagents advancing `taskId`. */
export function focusObjectiveInPyramid(taskId, opts = {}) {
  if (!taskId) {
    patch({ focusTaskId: '' })
    return
  }
  const keepMode = store.taskViewMode === 'graph' ? 'graph' : 'canvas'
  patch({
    tab: 'tasks',
    taskViewMode: keepMode,
    topoSectionCollapsed: false,
    graphDir: 'TD',
    focusTaskId: taskId,
    filterAgent: '',
    taskStatusFilter: 'all',
    selectedTaskId: opts.openInspector ? taskId : '',
  })
}

export function focusSecInput() {
  setTimeout(() => {
    try {
      if (runtimeRefs.secInputEl && typeof runtimeRefs.secInputEl.focus === 'function') runtimeRefs.secInputEl.focus()
    } catch {}
  }, 30)
}

export function quoteTaskForSteer(task, opts = {}) {
  if (!task || !task.id) return false
  const rawAgent = String(task.subagent || task.owner || '').trim().replace(/^@+/, '')
  const agent = rawAgent && !['agent', 'operator', 'user'].includes(rawAgent.toLowerCase()) ? rawAgent : ''
  const secQuoteTask = {
    id: String(task.id),
    title: String(task.title || task.id),
    status: String(task.status || 'todo'),
    agent,
    intent: String(task.intent || ''),
    evidence: String(task.evidence || ''),
  }
  const targetPatch = {}
  if (opts.keepTarget !== true) {
    if (agent) {
      targetPatch.secTarget = agent
      targetPatch.secMode = secQuoteTask.status === 'doing' ? 'steer' : 'followup'
    } else if (opts.targetLead) {
      targetPatch.secTarget = 'lead'
      targetPatch.secMode = 'steer'
    }
  }
  const prefillPatch = typeof opts.prefill === 'string' ? { secInput: opts.prefill } : {}
  patch({
    secQuoteTask,
    settingsOpen: false,
    themeOpen: false,
    ...targetPatch,
    ...prefillPatch,
  })
  focusSecInput()
  return true
}

export function clearQuotedTask() {
  patch({ secQuoteTask: null })
}

export function ensureChiefVisibleForAction() {
  const dockShown = !!(store.dock && rightbarExpanded())
  if (store.open || store.convView || store.panel === SIDE_ID || dockShown) {
    return true
  }
  const placement = (store.placementPref && store.placementPref.placement) || DEFAULT_PLACEMENT_PREF.placement
  if (placement === 'topTab') return openChiefInMainPage()
  return openChief()
}

export function scrollWorkspaceSection(sectionKey) {
  const clean = String(sectionKey || '').trim()
  if (!clean) return
  setTimeout(() => {
    try {
      const host = runtimeRefs.panelEl || (typeof document !== 'undefined' ? document : null)
      if (!host || typeof host.querySelector !== 'function') return
      const el = host.querySelector(`[data-dnb-section="${clean}"]`)
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    } catch {}
  }, 45)
}

export function service(name) {
  if (!runtimeRefs.hostCtx || typeof runtimeRefs.hostCtx.get !== 'function') return null
  try {
    return runtimeRefs.hostCtx.get(name) || null
  } catch {
    return null
  }
}

/** Detect whether a DSH sessionId belongs to a subagent (should hide Chief entry). */
export function isSubagentSessionId(sessionId) {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!sid) return false
  const sessions = service('sessions')
  if (sessions) {
    try {
      if (typeof sessions.subagentAddress === 'function') {
        const addr = sessions.subagentAddress(sid)
        if (addr !== undefined && addr !== null) return true
      }
    } catch {}
    try {
      const snap = sessions.list && typeof sessions.list.getSnapshot === 'function'
        ? sessions.list.getSnapshot()
        : null
      const entry = snap && snap.byId ? snap.byId[sid] : null
      if (entry && typeof entry === 'object') {
        if (entry.origin === 'subagent' || entry.kind === 'subagent') return true
        const parent = entry.parentId || entry.parentSessionId
        if (typeof parent === 'string' && parent.trim() && parent.trim() !== sid) return true
      }
    } catch {}
  }
  const idt = store.agentIdentity
  if (idt && idt.sessionId === sid) {
    if (idt.isSubagent) return true
    if (idt.parentId && idt.parentId !== sid) return true
  }
  const subs = Array.isArray(store.subagents) ? store.subagents : []
  return subs.some(s => s && s.id === sid && s.parentId && s.parentId !== sid)
}

export function selectPanel(id) {
  if (!runtimeRefs.layout || typeof runtimeRefs.layout.selectPanel !== 'function') return false
  try {
    runtimeRefs.layout.selectPanel(id)
    return true
  } catch {
    return false
  }
}

function openTabInRightbar(kind) {
  const face = service('sidebarRight')
  if (!face || typeof face.openTab !== 'function') return false
  try {
    face.openTab(kind, { revealIfOpened: true })
    if (typeof face.isExpanded === 'function' && !face.isExpanded() && typeof face.toggleExpanded === 'function') {
      face.toggleExpanded()
    }
    return true
  } catch {
    const sessionId = store.sessionId
    if (sessionId && typeof face.openTabIn === 'function') {
      try {
        face.openTabIn(sessionId, kind, { revealIfOpened: true })
        return true
      } catch {}
    }
    return false
  }
}

/** Open a subagent's live chat stream as a right-sidebar tab by default (or a split pane if preferred). */
export function openSubagentChat(agent, opts = null) {
  if (!agent || !agent.id) return false
  const face = service('sidebarRight')
  if (!face || typeof face.openResource !== 'function') return false
  const parent = agent.parentId || (store.agentIdentity && store.agentIdentity.rootId) || store.sessionId
  if (!parent) return false
  const mode = agent.mode || 'continuable'
  const query = new URLSearchParams({ parent, mode })
  const url = 'dsh-resource://subagentchat/session/' + encodeURIComponent(agent.id) + '?' + query.toString()
  const openMode = (opts && opts.openMode)
    || (store.placementPref && store.placementPref.subagentOpenMode)
    || 'tab'
  const openOpts = openMode === 'split'
    ? { revealIfOpened: true, preferNewPane: true }
    : { revealIfOpened: true }
  try {
    face.openResource(url, openOpts)
    return true
  } catch {
    if (openMode === 'split') {
      try {
        face.openResource(url, { revealIfOpened: true })
        return true
      } catch {
        return false
      }
    }
    return false
  }
}

export function rightbarExpanded() {
  const face = service('sidebarRight')
  if (!face || typeof face.isExpanded !== 'function') return false
  try {
    return !!face.isExpanded()
  } catch {
    return false
  }
}

function chiefShown() {
  if (typeof document === 'undefined') return false
  const panel = document.querySelector('.dnb-panel')
  if (!panel) return false
  const rect = panel.getBoundingClientRect()
  if (rect.width < 40 || rect.height < 40) return false
  const style = getComputedStyle(panel)
  return style.visibility !== 'hidden' && style.display !== 'none'
}

function whenUnplaced(recover) {
  if (typeof requestAnimationFrame !== 'function') return
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (chiefShown()) return
      try {
        recover()
      } catch {}
    })
  })
}

function collapseRightbarIfOpen() {
  if (!store.dock || !rightbarExpanded()) return false
  const face = service('sidebarRight')
  if (face && typeof face.toggleExpanded === 'function') {
    try {
      face.toggleExpanded()
      return true
    } catch {}
  }
  return false
}

function findConversationTabEl(targetViewId) {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null
  const isInsideChiefOrDock = (el) => Boolean(
    el && typeof el.closest === 'function' && el.closest(
      '.dnb-panel, .dnb-dock-page, [data-dockkit-strip-tabs], [data-dockkit-pane], [data-dockkit-root], [data-dockkit-tab], [data-sidebar-right], [class*="dockkit"]',
    ),
  )
  const isChiefTab = (el) => {
    const txt = String(el.textContent || '').trim()
    const key = el.getAttribute && (
      el.getAttribute('data-view')
      || el.getAttribute('data-tab-id')
      || el.getAttribute('data-id')
      || el.getAttribute('id')
      || ''
    )
    return key === SIDE_ID || txt === BRAND_NAME || txt === 'DSH Chief' || txt.includes('助手') || txt.includes('参谋长') || txt === 'Chief'
  }
  const isChatTab = (el) => {
    if (isChiefTab(el)) return false
    const txt = String(el.textContent || '').trim().toLowerCase()
    const key = String((el.getAttribute && (el.getAttribute('data-view') || el.getAttribute('data-tab-id') || '')) || '').trim().toLowerCase()
    return txt === '对话' || txt === 'chat' || key === 'chat'
  }

  let tabs = Array.from(document.querySelectorAll('[data-conversation-tabs] [role="tab"], [data-conversation-tabs] button'))
    .filter(el => !isInsideChiefOrDock(el))

  if (!tabs.length) {
    const lists = Array.from(document.querySelectorAll('[role="tablist"]'))
      .filter(listEl => !isInsideChiefOrDock(listEl))
    for (const listEl of lists) {
      const listBtns = Array.from(listEl.querySelectorAll('[role="tab"], button'))
        .filter(el => !isInsideChiefOrDock(el))
      if (listBtns.some(isChatTab) && listBtns.some(isChiefTab)) {
        tabs = listBtns
        break
      }
    }
  }

  if (!tabs.length) return null
  if (targetViewId === SIDE_ID) {
    return tabs.find(isChiefTab) || null
  }
  if (targetViewId === 'chat') {
    return tabs.find(isChatTab) || tabs.find(el => !isChiefTab(el)) || null
  }
  return tabs.find(el => String(el.textContent || '').trim() === String(targetViewId)) || null
}

export function switchConversationView(targetViewId) {
  const target = String(targetViewId || '').trim()
  if (!target) return false
  if (target === 'chat' && typeof runtimeRefs.convViewOpenView === 'function') {
    try {
      runtimeRefs.convViewOpenView('chat', '')
      return true
    } catch {}
  }
  const tabEl = findConversationTabEl(target)
  if (tabEl) {
    if (tabEl.getAttribute && (tabEl.getAttribute('aria-selected') === 'true' || tabEl.getAttribute('data-state') === 'active')) {
      return true
    }
    if (typeof tabEl.click === 'function') {
      try {
        tabEl.click()
        return true
      } catch {}
    }
  }
  return false
}

export function saveUiSkin(nextSkin, { syncServer = true } = {}) {
  const clean = normalizeUiSkin(nextSkin)
  if (clean === 'custom') {
    applyCustomSkinStyle(store.customSkin)
  }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(SKIN_STORAGE_KEY, clean)
    }
  } catch {}
  try {
    if (typeof document !== 'undefined') {
      if (document.documentElement) document.documentElement.setAttribute('data-dnb-skin', clean)
      if (document.body) document.body.setAttribute('data-dnb-skin', clean)
    }
  } catch {}
  patch({ uiSkin: clean })
  if (syncServer !== false) {
    runtimeRefs.localSkinChangedAt = Date.now()
    if (typeof runtimeRefs.syncThemeToServer === 'function') {
      runtimeRefs.syncThemeToServer({ uiSkin: clean })
    }
  }
  return clean
}

export function saveUiExperienceMode(mode, { silent = false } = {}) {
  const next = normalizeUiExperienceMode(mode)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(UI_EXPERIENCE_MODE_KEY, next)
    }
  } catch {}
  patch({
    uiExperienceMode: next,
    ...(silent
      ? {}
      : {
          notice: next === 'expert'
            ? '已切到专家模式，权限不变'
            : '已切到精简模式，权限不变',
        }),
  })
  return next
}

export function saveCustomNavIcons(next, { silent = false, noticeText = '' } = {}) {
  if (next == null) {
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        localStorage.removeItem(CUSTOM_NAV_ICONS_KEY)
      }
    } catch {}
    patch({
      customNavIcons: null,
      ...(silent ? {} : { notice: noticeText || '✦ 边栏图标已恢复默认（自动跟随精简/专家视图）' }),
    })
    return null
  }
  const clean = normalizeCustomNavIcons(next)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(CUSTOM_NAV_ICONS_KEY, JSON.stringify(clean))
    }
  } catch {}
  patch({
    customNavIcons: clean,
    ...(silent ? {} : { notice: noticeText || '✦ 已更新自定义边栏图标' }),
  })
  return clean
}

export function toggleCustomNavIcon(group, key, fallbackCurrent = null, label = '') {
  const grp = group === 'tools' ? 'tools' : 'primary'
  const cleanKey = String(key || '').trim()
  if (grp === 'primary' && cleanKey === 'chief') return store.customNavIcons
  const base = store.customNavIcons
    ? { primary: [...store.customNavIcons.primary], tools: [...store.customNavIcons.tools] }
    : normalizeCustomNavIcons(fallbackCurrent || { primary: ['chief', 'tasks', 'missions'], tools: ['settings'] })
  const list = base[grp]
  const idx = list.indexOf(cleanKey)
  const tag = label ? `「${label}」` : ''
  let noticeText = ''
  if (idx >= 0) {
    list.splice(idx, 1)
    noticeText = `已将${tag}从边栏收进「更多功能」抽屉`
  } else {
    list.push(cleanKey)
    noticeText = `✦ 已将${tag}放到边栏`
  }
  return saveCustomNavIcons(base, { noticeText })
}

export function reorderCustomNavIcon(group, sourceKey, targetKey, fallbackCurrent = null, { silent = true } = {}) {
  const grp = group === 'tools' ? 'tools' : 'primary'
  const src = String(sourceKey || '').trim()
  const tgt = String(targetKey || '').trim()
  if (!src || src === tgt) return store.customNavIcons
  if (grp === 'primary' && src === 'chief') return store.customNavIcons
  const validSet = new Set(grp === 'tools' ? CUI_ALL_TOOL_NAV_KEYS : CUI_ALL_PRIMARY_NAV_KEYS)
  if (!validSet.has(src)) return store.customNavIcons
  const base = store.customNavIcons
    ? { primary: [...store.customNavIcons.primary], tools: [...store.customNavIcons.tools] }
    : normalizeCustomNavIcons(fallbackCurrent || { primary: ['chief', 'tasks', 'missions'], tools: ['settings'] })
  const prev = base[grp]
  const srcIdx = prev.indexOf(src)
  const tgtIdx = tgt ? prev.indexOf(tgt) : -1
  const list = [...prev]
  if (srcIdx >= 0 && tgtIdx >= 0) {
    const pos = grp === 'primary' ? Math.max(1, tgtIdx) : tgtIdx
    if (pos === srcIdx) return store.customNavIcons
    list.splice(srcIdx, 1)
    list.splice(pos, 0, src)
  } else {
    if (srcIdx >= 0) list.splice(srcIdx, 1)
    const rawPos = tgtIdx >= 0 ? tgtIdx : list.length
    const pos = grp === 'primary' ? Math.max(1, rawPos) : rawPos
    list.splice(pos, 0, src)
  }
  base[grp] = list
  return saveCustomNavIcons(base, {
    silent,
    noticeText: silent ? '' : '✦ 已拖动调整边栏图标顺序',
  })
}

export function pinCustomNavIconAt(group, key, targetIndex = -1, fallbackCurrent = null, label = '') {
  const grp = group === 'tools' ? 'tools' : 'primary'
  const cleanKey = String(key || '').trim()
  const validSet = new Set(grp === 'tools' ? CUI_ALL_TOOL_NAV_KEYS : CUI_ALL_PRIMARY_NAV_KEYS)
  if (!validSet.has(cleanKey)) return store.customNavIcons
  const base = store.customNavIcons
    ? { primary: [...store.customNavIcons.primary], tools: [...store.customNavIcons.tools] }
    : normalizeCustomNavIcons(fallbackCurrent || { primary: ['chief', 'tasks', 'missions'], tools: ['settings'] })
  const list = base[grp].filter(k => k !== cleanKey)
  let pos = Number.isFinite(targetIndex) && targetIndex >= 0 ? Math.min(list.length, Math.round(targetIndex)) : list.length
  if (grp === 'primary') pos = Math.max(1, pos)
  list.splice(pos, 0, cleanKey)
  base[grp] = list
  const tag = label ? `「${label}」` : ''
  return saveCustomNavIcons(base, { noticeText: `✦ 已将${tag}拖入边栏` })
}

export function unpinCustomNavIcon(group, key, fallbackCurrent = null, label = '') {
  const grp = group === 'tools' ? 'tools' : 'primary'
  const cleanKey = String(key || '').trim()
  if (grp === 'primary' && cleanKey === 'chief') return store.customNavIcons
  const base = store.customNavIcons
    ? { primary: [...store.customNavIcons.primary], tools: [...store.customNavIcons.tools] }
    : normalizeCustomNavIcons(fallbackCurrent || { primary: ['chief', 'tasks', 'missions'], tools: ['settings'] })
  base[grp] = base[grp].filter(k => k !== cleanKey)
  const tag = label ? `「${label}」` : ''
  return saveCustomNavIcons(base, { noticeText: `已将${tag}从边栏收进「更多功能」抽屉` })
}

export function resetCustomNavIcons() {
  return saveCustomNavIcons(null)
}

let wallpaperHydrating = false

export async function hydrateCustomSkinWallpaper() {
  if (wallpaperHydrating) return store.customSkin
  const cur = store.customSkin || {}
  if (cur.bgImageStorage !== 'idb' || cur.bgImageUrl) return cur
  wallpaperHydrating = true
  try {
    const blob = await loadCustomWallpaperBlob()
    if (!blob) return store.customSkin
    const latest = store.customSkin || {}
    if (latest.bgImageStorage !== 'idb' || latest.bgImageUrl) return latest
    const objUrl = createManagedWallpaperUrl(blob)
    if (!objUrl) return latest
    const hydrated = normalizeCustomSkinConfig({
      ...latest,
      bgImageUrl: objUrl,
      bgImageStorage: 'idb',
      bgMediaType: (blob.type && blob.type.startsWith('video/')) ? 'video' : (latest.bgMediaType || 'image'),
    })
    applyCustomSkinStyle(hydrated)
    patch({ customSkin: hydrated })
    return hydrated
  } catch {
    return store.customSkin
  } finally {
    wallpaperHydrating = false
  }
}

export function buildServerSafeCustomSkin(skin) {
  if (!skin || typeof skin !== 'object') return null
  const isInlineImg = skin.bgImageStorage === 'inline' && typeof skin.bgImageUrl === 'string' && skin.bgImageUrl.startsWith('data:image/')
  const isHttpsMedia = skin.bgImageStorage === 'https' && typeof skin.bgImageUrl === 'string' && skin.bgImageUrl.startsWith('https://')
  return {
    name: skin.name || '流光定制',
    accentHex: skin.accentHex,
    secondaryHex: skin.secondaryHex,
    warmHex: skin.warmHex,
    bgTintHex: skin.bgTintHex,
    bgImageUrl: (isInlineImg || isHttpsMedia) ? skin.bgImageUrl : '',
    bgImageStorage: isInlineImg ? 'inline' : (isHttpsMedia ? 'https' : ''),
    bgMediaType: skin.bgMediaType === 'video' ? 'video' : 'image',
    bgVideoMuted: skin.bgVideoMuted !== false,
    bgVideoVolume: Number(skin.bgVideoVolume ?? 0.35),
    bgImageEnabled: skin.bgImageEnabled !== false,
    bgImageOpacity: skin.bgImageOpacity,
    bgImageBlur: skin.bgImageBlur,
    bgImageDim: skin.bgImageDim,
    bgImageFit: skin.bgImageFit,
    ambientGlow: skin.ambientGlow !== false,
    radius: skin.radius,
    serifTitle: Boolean(skin.serifTitle),
    moodNote: skin.moodNote || '',
    source: skin.source || 'manual',
    updatedAt: Number(skin.updatedAt) || Date.now(),
  }
}

export function bridgeOptionalHostPluginFaces(ctx) {
  if (!ctx || typeof ctx.inject !== 'function') return
  try {
    ctx.inject(['remote.pluginManager'], sub => {
      const pm = (sub && sub.remote && sub.remote.pluginManager)
        || (sub && typeof sub.get === 'function' && sub.get('remote.pluginManager'))
        || null
      if (pm && typeof pm.installBundle === 'function') {
        runtimeRefs.pluginManager = pm
        if (typeof sub.effect === 'function') {
          sub.effect(() => () => {
            if (runtimeRefs.pluginManager === pm) runtimeRefs.pluginManager = null
          })
        }
      }
    })
  } catch {}
  try {
    ctx.inject(['pluginNavigation'], sub => {
      const nav = (sub && sub.pluginNavigation)
        || (sub && typeof sub.get === 'function' && sub.get('pluginNavigation'))
        || null
      if (nav && typeof nav.openBundle === 'function') {
        runtimeRefs.pluginNavigation = nav
        if (typeof sub.effect === 'function') {
          sub.effect(() => () => {
            if (runtimeRefs.pluginNavigation === nav) runtimeRefs.pluginNavigation = null
          })
        }
      }
    })
  } catch {}
}

export function saveCustomSkin(nextPartial, { activate = true, wallpaperBlob = undefined, syncServer = true } = {}) {
  const prev = store.customSkin || {}
  const baseMerged = { ...prev, ...(nextPartial || {}), updatedAt: (nextPartial && Number(nextPartial.updatedAt)) || Date.now() }
  if (wallpaperBlob && typeof Blob !== 'undefined' && wallpaperBlob instanceof Blob) {
    const objUrl = createManagedWallpaperUrl(wallpaperBlob)
    if (objUrl) {
      baseMerged.bgImageUrl = objUrl
      baseMerged.bgImageStorage = 'idb'
    }
  }
  const clean = writeSavedCustomSkin(baseMerged)
  applyCustomSkinStyle(clean)
  patch({ customSkin: clean })
  if (activate) saveUiSkin('custom', { syncServer: false })
  if (syncServer) {
    runtimeRefs.localSkinChangedAt = Date.now()
    if (typeof runtimeRefs.syncThemeToServer === 'function') {
      runtimeRefs.syncThemeToServer({
        customSkin: buildServerSafeCustomSkin(clean),
        ...(activate ? { uiSkin: 'custom' } : {}),
      })
    }
  }

  if (wallpaperBlob && typeof Blob !== 'undefined' && wallpaperBlob instanceof Blob) {
    void saveCustomWallpaperBlob(wallpaperBlob).then(async idbRes => {
      if (idbRes && idbRes.ok) return
      if (String(wallpaperBlob.type || '').startsWith('video/')) return
      const inlineUrl = await buildInlineWallpaperFallback(wallpaperBlob)
      if (!inlineUrl) return
      const fallbackCfg = writeSavedCustomSkin({
        ...(store.customSkin || {}),
        bgImageUrl: inlineUrl,
        bgImageStorage: 'inline',
      })
      applyCustomSkinStyle(fallbackCfg)
      patch({ customSkin: fallbackCfg })
    })
  } else if (nextPartial && nextPartial.bgImageUrl === '' && !nextPartial.bgImageStorage) {
    void deleteCustomWallpaperBlob()
  }
  return clean
}

export function openThemeStudio(subTab = '') {
  applyCustomSkinStyle(store.customSkin)
  void hydrateCustomSkinWallpaper()
  const targetTab = subTab === 'presets' || subTab === 'diy'
    ? subTab
    : (store.uiSkin === 'custom' ? 'diy' : 'presets')
  patch({
    themeOpen: true,
    themeStudioTab: targetTab,
    settingsOpen: false,
    skinMenuOpen: false,
    customThemeModalOpen: false,
    secModelMenuOpen: false,
    secPaceMenuOpen: false,
    secPermMenuOpen: false,
    tacticalMenuOpen: false,
  })
}

export function openCustomThemeModal() {
  openDiyWorkshop('skin-diy', 'skin')
}

export function openDiyWorkshop(subTab = 'hub', localPage = '') {
  applyCustomSkinStyle(store.customSkin)
  void hydrateCustomSkinWallpaper()
  const targetSub = (subTab === 'skin-diy' || subTab === 'plugins') ? subTab : 'hub'
  const validLocal = ['skin', 'prompts', 'walls'].includes(localPage) ? localPage : ''
  patch({
    tab: 'extensions',
    diyWorkshopTab: targetSub,
    ...(validLocal ? { diyLocalPage: validLocal } : {}),
    settingsOpen: false,
    themeOpen: false,
    skinMenuOpen: false,
    customThemeModalOpen: false,
    secModelMenuOpen: false,
    secPaceMenuOpen: false,
    secPermMenuOpen: false,
    tacticalMenuOpen: false,
  })
}

export function saveNavLayout(nextLayout) {
  const clean = normalizeNavLayout(nextLayout)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(NAV_LAYOUT_STORAGE_KEY, clean)
    }
  } catch {}
  patch({ navLayout: clean })
  return clean
}

export function saveHostGlass(nextOn) {
  const clean = Boolean(nextOn)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(HOST_GLASS_STORAGE_KEY, clean ? '1' : '0')
    }
  } catch {}
  patch({ hostGlass: clean })
  return clean
}

export function saveFontScale(nextScale) {
  const clean = normalizeFontScale(nextScale)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, clean)
    }
  } catch {}
  patch({ fontScale: clean })
  return clean
}

export function saveClaudeFont(nextMode) {
  const clean = normalizeClaudeFont(nextMode)
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(CLAUDE_FONT_STORAGE_KEY, clean)
    }
  } catch {}
  patch({ claudeFont: clean })
  return clean
}

if (typeof document !== 'undefined') {
  applyCustomSkinStyle(store.customSkin)
  void hydrateCustomSkinWallpaper()
}

export function savePlacementPref(nextPartial) {
  const cur = store.placementPref || DEFAULT_PLACEMENT_PREF
  const next = normalizePlacementPref({ ...cur, ...(nextPartial || {}) })
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(PLACEMENT_STORAGE_KEY, JSON.stringify(next))
    }
  } catch {}
  patch({ placementPref: next })
  if (next.placement === 'topTab') {
    collapseRightbarIfOpen()
  } else if (next.placement === 'sidebar') {
    if (store.convView) switchConversationView('chat')
    openTabInRightbar(SIDE_ID)
  }
  return next
}

export function openChiefInMainPage() {
  runtimeRefs.userDismissedChief = false
  const cur = (store.placementPref && store.placementPref.placement) || DEFAULT_PLACEMENT_PREF.placement
  if (cur === 'sidebar') {
    savePlacementPref({ placement: 'both' })
  }
  const hasMainMounted = () => Boolean(store.convView || store.panel === SIDE_ID)
  const scheduleVerify = () => {
    if (typeof setTimeout !== 'function') return
    setTimeout(() => {
      if (hasMainMounted()) return
      if (selectPanel(SIDE_ID)) {
        setTimeout(() => {
          if (!hasMainMounted()) patch({ open: true })
        }, 120)
        return
      }
      patch({ open: true })
    }, 220)
  }
  const tryActivateConvTab = () => {
    const tabEl = findConversationTabEl(SIDE_ID)
    if (tabEl && switchConversationView(SIDE_ID)) {
      collapseRightbarIfOpen()
      patch({ open: false })
      scheduleVerify()
      return true
    }
    return false
  }
  const tryActivateMainPage = () => {
    if (tryActivateConvTab()) return true
    if (runtimeRefs.layout && typeof runtimeRefs.layout.selectPanel === 'function' && selectPanel(SIDE_ID)) {
      collapseRightbarIfOpen()
      patch({ open: false })
      scheduleVerify()
      return true
    }
    return false
  }
  if (tryActivateConvTab()) return true
  if (store.sessionId && rightbarExpanded()) {
    collapseRightbarIfOpen()
  }
  const finishRetry = () => {
    if (!tryActivateMainPage()) {
      setTimeout(() => {
        if (!tryActivateMainPage()) patch({ open: true })
      }, 90)
    }
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!tryActivateConvTab()) finishRetry()
      })
    })
    return true
  }
  return tryActivateMainPage()
}

export function openChiefInRightbar() {
  runtimeRefs.userDismissedChief = false
  const cur = (store.placementPref && store.placementPref.placement) || DEFAULT_PLACEMENT_PREF.placement
  if (cur === 'topTab') {
    savePlacementPref({ placement: 'both' })
  }
  if (store.convView) switchConversationView('chat')
  if (store.panel === SIDE_ID) {
    selectPanel(null)
    if (store.panel === SIDE_ID) patch({ panel: '' })
  }
  return openTabInRightbar(SIDE_ID)
}

export function openChief() {
  runtimeRefs.userDismissedChief = false
  const placement = (store.placementPref && store.placementPref.placement) || DEFAULT_PLACEMENT_PREF.placement
  if (placement === 'topTab') {
    if (switchConversationView(SIDE_ID)) return 'conv-view'
    if (selectPanel(SIDE_ID)) return 'page'
  }
  if (openTabInRightbar(SIDE_ID)) {
    runtimeRefs.initialRightbarSeeded = true
    whenUnplaced(() => {
      if (switchConversationView(SIDE_ID)) return
      if (selectPanel(SIDE_ID)) {
        if (typeof setTimeout === 'function') {
          setTimeout(() => {
            if (!chiefShown()) patch({ open: true })
          }, 110)
        }
        return
      }
      patch({ open: true })
    })
    return 'dock'
  }
  if (switchConversationView(SIDE_ID)) return 'conv-view'
  if (selectPanel(SIDE_ID)) {
    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        if (!chiefShown()) patch({ open: true })
      }, 110)
    }
    return 'page'
  }
  patch({ open: true })
  return 'overlay'
}

export function closeChief() {
  runtimeRefs.userDismissedChief = true
  if (store.open) {
    patch({ open: false })
    return 'overlay'
  }
  if (store.convView) {
    if (switchConversationView('chat')) return 'conv-view'
  }
  if (collapseRightbarIfOpen()) {
    return 'dock'
  }
  if (store.panel === SIDE_ID) {
    selectPanel(null)
    if (store.panel === SIDE_ID) patch({ panel: '' })
    return 'page'
  }
  return ''
}

export function toggleChief() {
  const dockShown = !!(store.dock && rightbarExpanded())
  const showing = !!(store.open || store.convView || store.panel === SIDE_ID || dockShown)
  if (showing) {
    const closed = closeChief()
    if (closed) return closed
  }
  const opened = openChief()
  if (opened) return opened
  patch({ open: true })
  return 'overlay'
}

function tapAddTab(scope) {
  const button = scope && scope.querySelector('[data-dockkit-add-tab]')
  if (!button) return false
  try {
    button.click()
    return true
  } catch {
    return false
  }
}

export function seedRightbarIfEmpty() {
  if (typeof document === 'undefined') return false
  if (runtimeRefs.initialRightbarSeeded || runtimeRefs.userDismissedChief) return false
  if (store.placementPref && store.placementPref.placement === 'topTab') {
    runtimeRefs.initialRightbarSeeded = true
    return false
  }
  if (store.open || store.dock || store.convView || store.panel === SIDE_ID) {
    runtimeRefs.initialRightbarSeeded = true
    return false
  }
  const empty = document.querySelector('[data-dockkit-empty]')
  if (!empty) return false
  const strips = Array.from(empty.querySelectorAll('[data-dockkit-strip-tabs]'))
  if (strips.some(strip => strip.children.length > 0)) {
    runtimeRefs.initialRightbarSeeded = true
    return false
  }
  const now = Date.now()
  if (now - seedAt < 4000) return false
  seedAt = now
  runtimeRefs.initialRightbarSeeded = true
  if (openTabInRightbar(SIDE_ID)) {
    whenUnplaced(() => {
      if (runtimeRefs.userDismissedChief || chiefShown()) return
      const stillEmpty = document.querySelector('[data-dockkit-empty]')
      if (stillEmpty) tapAddTab(stillEmpty)
    })
    return true
  }
  return tapAddTab(empty)
}

/**
 * Horizontal-only clearance for fixed bottom-right desktop mascots overlapping the composer bar.
 * Never reserves vertical top/bottom padding (fixes body center jump & bottom void bugs).
 */
export function reserveCornerSpace(panelNode, secBarNode) {
  const none = { right: 0 }
  if (!panelNode || typeof document === 'undefined' || typeof window === 'undefined') return none
  const rect = panelNode.getBoundingClientRect()
  if (!rect.width || !rect.height) return none

  const barRect = secBarNode && typeof secBarNode.getBoundingClientRect === 'function'
    ? secBarNode.getBoundingClientRect()
    : { top: rect.bottom - 120, bottom: rect.bottom, left: rect.left, right: rect.right }

  const winW = window.innerWidth || document.documentElement.clientWidth || 0
  const winH = window.innerHeight || document.documentElement.clientHeight || 0
  const isFixedOverlay = el => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.position === 'fixed' && (Number(s.zIndex) >= 10 || s.zIndex === 'auto')) return true
    }
    return false
  }

  let right = 0
  const candidates = document.body.querySelectorAll('img, video, canvas, [data-mascot], [class*="mascot"], [class*="pet"]')
  for (const el of candidates) {
    if (panelNode.contains(el)) continue
    const er = el.getBoundingClientRect()
    if (er.width < 28 || er.height < 28 || er.width > 320 || er.height > 320) continue
    if (er.bottom < winH - 60 || er.right < winW - 80) continue
    const yOverlap = Math.min(er.bottom, barRect.bottom) - Math.max(er.top, barRect.top - 4)
    if (yOverlap <= 0) continue
    if (er.left >= rect.right - 4 || er.right <= rect.left) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
    if (!isFixedOverlay(el)) continue
    const needed = Math.ceil(rect.right - er.left + 8)
    if (needed > right) right = needed
  }
  return {
    right: Math.max(0, Math.min(right, Math.round(rect.width * 0.36), 148)),
  }
}

/* ------------------------------------------------------------------- API */
