/**
 * src/client/api.js — 客户端 API 总入口门面与会话绑定协调器（`adoptSession`）
 *
 * 【核心职责】
 *   1. 对外部组件统一暴露原本来自单一巨石 `api.js` 的全部动作与请求函数（零改动外部导入路径）。
 *   2. 持有 `clearBoundSessionToBlank` 与 `adoptSession`，负责多宿主入口切换会话时的防抖清理与状态重置。
 *
 * 【模块拆分布局（`src/client/api/`）】
 *   - `api/transport.js` 底层 HTTP `call`、`applySecView`、工作态流光动效与 `apiBridge`
 *   - `api/board.js`     任务板 `act` / `refresh`、交接单、记忆检索、红线与自定义拦截规则
 *   - `api/archives.js`  档案柜加载、收割/沉淀/蒸馏、跨窗口接力与目标审批
 *   - `api/chief.js`     助手视图、模型目录、协同水泡控制与许愿盒对话提交
 */

import { store, SESSION_SOURCES, patch, isSubagentSessionId, runtimeRefs } from './store.js'
import { sessionIdFromUrl } from './utils.js'
import { call, applySecView } from './api/transport.js'
import {
  refresh,
  act,
  loadTargets,
  loadHandoff,
  saveHandoffCustom,
  toggleHandoffPin,
  resetHandoffAuto,
  toggleSyncHandoffOnDigest,
  requestTransferWithGuard,
  transfer,
  searchBoard,
  sendToComposer,
  askLeadModel,
  copyText,
  addBoundRule,
  toggleBoundPin,
  toggleBoundPause,
  setBoundScope,
  removeBoundRule,
  editBoundRule,
  toggleBoundSelect,
  saveGuardWallApi,
  setGuardWallScopeApi,
  setAllGuardWallsScopeApi,
  removeGuardWallApi,
  toggleGuardWallSelect,
  mergeGuardWallsApi,
  openTaskEditor,
} from './api/board.js'

export const TEAM_PRESET_SETTINGS_TAB = 'team-presets'

export async function refreshTeam(sessionId, generation = runtimeRefs.boundSessionGeneration) {
  if (!sessionId || sessionId !== store.sessionId || generation !== runtimeRefs.boundSessionGeneration) return
  try {
    const result = await call('snapshot?' + new URLSearchParams({ session: sessionId, view: 'team' }))
    if (!result || result.teamView) return
  } catch {}
  if (sessionId === store.sessionId && generation === runtimeRefs.boundSessionGeneration) {
    patch({ teamSnapshotError: true })
  }
}

export async function loadTeamRecords(sessionId, roleId, instanceId) {
  const params = new URLSearchParams({ view: 'team-records' })
  if (sessionId) params.set('session', sessionId)
  if (roleId) params.set('roleId', roleId)
  if (instanceId) params.set('instanceId', instanceId)
  const result = await call('snapshot?' + params.toString())
  if (!result || !result.teamRecords) throw new Error('团队记录暂不可用。')
  return result.teamRecords
}

export async function updateTeamFormation(sessionId, formation, generation = runtimeRefs.boundSessionGeneration) {
  if (!sessionId || sessionId !== store.sessionId || generation !== runtimeRefs.boundSessionGeneration) return null
  const result = await call('action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'team.formation.set', ...formation, session: sessionId, by: 'user' }),
  }, { sessionBound: true })
  if (!result || sessionId !== store.sessionId || generation !== runtimeRefs.boundSessionGeneration) return null
  await call('snapshot?' + new URLSearchParams({ session: sessionId, view: 'team' }).toString())
  return sessionId === store.sessionId && generation === runtimeRefs.boundSessionGeneration ? result : null
}

export function openTeamPresetSettings() {
  patch({ tab: 'chief', settingsOpen: true, themeOpen: false, settingsSubTab: TEAM_PRESET_SETTINGS_TAB })
  return true
}
import {
  loadArchives,
  loadArchiveDetail,
  mutateArchiveApi,
  requestOrganizeArchives,
  harvestArchivesApi,
  precipitateArchivesApi,
  toggleSelectArchive,
  clearSelectedArchives,
  openArchiveRelayModal,
  relayArchivesWithChiefApi,
  distillToGlobalApi,
  approveGoalApi,
  rejectGoalApi,
  deliverArchiveToChat,
  searchColdArchives,
  searchArchivesRemoteApi,
} from './api/archives.js'
import {
  loadChiefView,
  loadChiefModels,
  updateSecConfig,
  applyScenarioPreset,
  decideApproval,
  decideElevation,
  togglePeerSessionLink,
  toggleBubbleHarness,
  toggleBubbleLock,
  emergencyStopBubble,
  dispatchBubbleHarness,
  refreshBubbleDiscovery,
  requestTogglePeerLink,
  decideSuggestion,
  executePendingSuggestions,
  dismissPendingSuggestions,
  requestConsolidateBounds,
  prefillSuggestion,
  ingestSecImageFiles,
  submitChiefBar,
  fetchGithubStarStatus,
  toggleGithubStarApi,
  probeExternalMemoryApi,
  retractExternalMemoryApi,
  discoverExternalMemoryApi,
  importExternalMemorySourceApi,
  listExternalMemoryApi,
  addExternalMemoryApi,
  updateExternalMemoryApi,
  removeExternalMemoryApi,
  designCustomThemeApi,
  probeEmbeddingApi,
  listMemoryDiaryApi,
  addMemoryDiaryApi,
  updateMemoryDiaryApi,
  deleteMemoryDiaryApi,
  getMemoryProfileApi,
  saveMemoryProfileApi,
  getMemoryPromptsApi,
  saveMemoryPromptApi,
  resetMemoryPromptApi,
  distillMemoryNowApi,
  fetchChiefTtsStatusApi,
  probeChiefTtsApi,
  recordBrowserVoiceTranscriptApi,
  fetchVoiceInboxApi,
  deleteVoiceInboxApi,
  dreamDigestVoiceInboxApi,
  fetchRemotePagerStatusApi,
  testRemotePagerApi,
  sendRemotePagerDigestApi,
  cancelAdvisorConsultApi,
  triggerAdvisorConsultApi,
  fetchDiagnosticsSnapshotApi,
  exportChiefBundleApi,
  previewChiefBundleImportApi,
  importChiefBundleApi,
  rollbackChiefBundleApi,
  runColdCompactApi,
  retireSubagentsApi,
  restoreArchivedSubagentApi,
  cuiFormatColdCompactFeedback,
  cuiFormatRetireSubagentsFeedback,
  fetchExtensionsStatusApi,
  controlExtensionsApi,
} from './api/chief.js'

import {
  getHostOpenableSessions,
  v300OpenSession,
  listMissionsApi,
  createMissionApi,
  renameMissionApi,
  setMissionStatusApi,
  removeMissionApi,
  archiveHostSessionApi,
  unarchiveHostSessionApi,
  bindSessionToMissionApi,
  createIndependentMissionApi,
  pitStopSwapMissionApi,
  kickoffMissionApi,
  fetchSttProvidersApi,
  probeSttApi,
} from './api/v300.js'

export {
  call,
  applySecView,
  refresh,
  act,
  loadTargets,
  loadHandoff,
  saveHandoffCustom,
  toggleHandoffPin,
  resetHandoffAuto,
  toggleSyncHandoffOnDigest,
  requestTransferWithGuard,
  transfer,
  searchBoard,
  sendToComposer,
  askLeadModel,
  copyText,
  addBoundRule,
  toggleBoundPin,
  toggleBoundPause,
  setBoundScope,
  removeBoundRule,
  editBoundRule,
  toggleBoundSelect,
  saveGuardWallApi,
  setGuardWallScopeApi,
  setAllGuardWallsScopeApi,
  removeGuardWallApi,
  toggleGuardWallSelect,
  mergeGuardWallsApi,
  openTaskEditor,
  loadArchives,
  loadArchiveDetail,
  mutateArchiveApi,
  requestOrganizeArchives,
  harvestArchivesApi,
  precipitateArchivesApi,
  toggleSelectArchive,
  clearSelectedArchives,
  openArchiveRelayModal,
  relayArchivesWithChiefApi,
  distillToGlobalApi,
  approveGoalApi,
  rejectGoalApi,
  deliverArchiveToChat,
  searchColdArchives,
  searchArchivesRemoteApi,
  loadChiefView,
  loadChiefModels,
  updateSecConfig,
  applyScenarioPreset,
  decideApproval,
  decideElevation,
  togglePeerSessionLink,
  toggleBubbleHarness,
  toggleBubbleLock,
  emergencyStopBubble,
  dispatchBubbleHarness,
  refreshBubbleDiscovery,
  requestTogglePeerLink,
  decideSuggestion,
  executePendingSuggestions,
  dismissPendingSuggestions,
  requestConsolidateBounds,
  prefillSuggestion,
  ingestSecImageFiles,
  submitChiefBar,
  fetchGithubStarStatus,
  toggleGithubStarApi,
  probeExternalMemoryApi,
  retractExternalMemoryApi,
  discoverExternalMemoryApi,
  importExternalMemorySourceApi,
  listExternalMemoryApi,
  addExternalMemoryApi,
  updateExternalMemoryApi,
  removeExternalMemoryApi,
  designCustomThemeApi,
  probeEmbeddingApi,
  listMemoryDiaryApi,
  addMemoryDiaryApi,
  updateMemoryDiaryApi,
  deleteMemoryDiaryApi,
  getMemoryProfileApi,
  saveMemoryProfileApi,
  getMemoryPromptsApi,
  saveMemoryPromptApi,
  resetMemoryPromptApi,
  distillMemoryNowApi,
  fetchChiefTtsStatusApi,
  probeChiefTtsApi,
  recordBrowserVoiceTranscriptApi,
  fetchVoiceInboxApi,
  deleteVoiceInboxApi,
  dreamDigestVoiceInboxApi,
  fetchRemotePagerStatusApi,
  testRemotePagerApi,
  sendRemotePagerDigestApi,
  cancelAdvisorConsultApi,
  triggerAdvisorConsultApi,
  fetchDiagnosticsSnapshotApi,
  exportChiefBundleApi,
  previewChiefBundleImportApi,
  importChiefBundleApi,
  rollbackChiefBundleApi,
  runColdCompactApi,
  retireSubagentsApi,
  restoreArchivedSubagentApi,
  cuiFormatColdCompactFeedback,
  cuiFormatRetireSubagentsFeedback,
  fetchExtensionsStatusApi,
  controlExtensionsApi,
  getHostOpenableSessions,
  v300OpenSession,
  listMissionsApi,
  createMissionApi,
  renameMissionApi,
  setMissionStatusApi,
  removeMissionApi,
  archiveHostSessionApi,
  unarchiveHostSessionApi,
  bindSessionToMissionApi,
  createIndependentMissionApi,
  pitStopSwapMissionApi,
  kickoffMissionApi,
  fetchSttProvidersApi,
  probeSttApi,
}

function clearBoundSessionToBlank() {
  runtimeRefs.sessionClearTimer = null
  let stillActive = ''
  for (const value of SESSION_SOURCES.values()) {
    if (value) stillActive = value
  }
  if (stillActive || sessionIdFromUrl()) return
  if (!store.sessionId) return
  runtimeRefs.boundSessionGeneration++
  store.sessionId = ''
  patch({
    sessionId: '',
    teamSnapshot: null,
    teamSnapshotError: false,
    open: false,
    board: null,
    secView: null,
    secLatestReply: null,
    secQuoteTask: null,
    blockerDockDismissKey: '',
    secTarget: 'auto',
    selectedTaskId: '',
    focusTaskId: '',
    fleetShowAll: false,
    pyramidShowAllAgents: false,
    editTaskId: '',
    editNoteId: '',
    newNote: false,
    askHits: null,
    handoffText: '',
    handoffEdit: null,
    handoffEditing: false,
    handoffDraft: '',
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
    handoffWarnModal: null,
    peerLinkConfirmModal: null,
    mailChannelFilter: 'all',
    mailOpenDrawers: {},
    tacticalMenuOpen: false,
    interventionModalOpen: false,
    interventionAgreed: false,
    chiefRiskModalOpen: false,
    chiefRiskAgreed: false,
    chiefRiskBusy: false,
    dismissedApprovalIds: {},
    openApprovalModalId: '',
    approvalBusyId: '',
    dismissedElevationIds: {},
    elevationChosenMode: '',
    elevationAgreed: false,
    elevationBusy: false,
    auditLogModalOpen: false,
    precipitateModal: null,
    autoPilotConfirmOpen: false,
    archiveRelayModal: null,
    distillGlobalModal: null,
    chiefAdviceModal: null,
    seenAdvicePopupIds: {},
    selectedArchiveMap: {},
    archiveDeskItems: [],
    archiveDeskLoaded: false,
    compactLowWarning: '',
    archiveLoaded: false,
    archiveSessionLoaded: false,
    globalVaultLoaded: false,
    archiveDiffSummary: null,
    archiveCabinetId: '',
    archiveCabinets: [],
    archiveFolders: [],
    archiveItems: [],
    archiveDetails: {},
    archiveOpenFolders: {},
    archiveOpenFiles: {},
    archiveSearchOpen: false,
    archiveMoreMenuOpen: false,
    archiveSelectMode: false,
    chiefMoreMenuOpen: false,
    boundMoreMenuOpen: false,
    qaCollapsedTurnIds: {},
    wallSelectedIds: [],
    wallMergeError: '',
    voiceInboxData: null,
    chiefWorkFx: null,
    seenBackendWorkIds: {},
    secModelsCatalog: null,
    chiefMeta: {
      ...(store.chiefMeta || {}),
      modelRef: '',
      followModelRef: '',
      resolvedModelRef: '',
    },
    archiveUnboundSession: true,
  })
  void refresh()
  if (store.tab === 'archive') void loadArchives(true)
}

export function adoptSession(source, sessionId, inputActions) {
  const cleanSid = sessionId && isSubagentSessionId(sessionId) ? '' : sessionId
  if (cleanSid) SESSION_SOURCES.set(source, cleanSid)
  else SESSION_SOURCES.delete(source)
  if (cleanSid && inputActions && inputActions !== store.inputActions) store.inputActions = inputActions

  let next = ''
  for (const value of SESSION_SOURCES.values()) {
    if (value) next = value
  }
  if (next && runtimeRefs.sessionClearTimer) {
    clearTimeout(runtimeRefs.sessionClearTimer)
    runtimeRefs.sessionClearTimer = null
  }
  // When navigating back to a blank new-chat screen without a session UUID, debounce-clear after 180ms
  if (!next && store.sessionId) {
    if (!runtimeRefs.sessionClearTimer && !sessionIdFromUrl()) {
      runtimeRefs.sessionClearTimer = setTimeout(clearBoundSessionToBlank, 180)
    }
    return
  }
  if (next === store.sessionId) return

  const switchedConversation = Boolean(store.sessionId && next && store.sessionId !== next)
  runtimeRefs.boundSessionGeneration++
  store.sessionId = next
  patch({
    sessionId: next,
    teamSnapshot: null,
    teamSnapshotError: false,
    open: false,
    ...(switchedConversation
      ? {
          board: null,
          secView: null,
          secLatestReply: null,
          secQuoteTask: null,
          blockerDockDismissKey: '',
          secTarget: 'auto',
          selectedTaskId: '',
          focusTaskId: '',
          fleetShowAll: false,
          pyramidShowAllAgents: false,
          editTaskId: '',
          editNoteId: '',
          newNote: false,
          askHits: null,
          handoffText: '',
          handoffEdit: null,
          handoffEditing: false,
          handoffDraft: '',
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
          handoffWarnModal: null,
          peerLinkConfirmModal: null,
          mailChannelFilter: 'all',
          mailOpenDrawers: {},
          tacticalMenuOpen: false,
          interventionModalOpen: false,
          interventionAgreed: false,
          chiefRiskModalOpen: false,
          chiefRiskAgreed: false,
          chiefRiskBusy: false,
          dismissedApprovalIds: {},
          openApprovalModalId: '',
          approvalBusyId: '',
          dismissedElevationIds: {},
          elevationChosenMode: '',
          elevationAgreed: false,
          elevationBusy: false,
          auditLogModalOpen: false,
          precipitateModal: null,
          autoPilotConfirmOpen: false,
          archiveRelayModal: null,
          distillGlobalModal: null,
          chiefAdviceModal: null,
          seenAdvicePopupIds: {},
          hazardHaltModal: null,
          seenHazardAlertIds: {},
          selectedArchiveMap: {},
          archiveDeskItems: [],
          archiveDeskLoaded: false,
          compactLowWarning: '',
          archiveLoaded: false,
          archiveSessionLoaded: false,
          globalVaultLoaded: false,
          archiveDiffSummary: null,
          archiveCabinetId: '',
          archiveCabinets: [],
          archiveFolders: [],
          archiveItems: [],
          archiveDesktop: { pinnedDocuments: [], usedTokens: 0, tokenBudget: 2400, maxItems: 6, usagePct: 0, recentlyUnpinnedWatch: [] },
          archiveViewerSummary: null,
          archiveDetails: {},
          archiveOpenFolders: {},
          archiveOpenFiles: {},
          archiveSearchOpen: false,
          archiveMoreMenuOpen: false,
          archiveSelectMode: false,
          chiefMoreMenuOpen: false,
          boundMoreMenuOpen: false,
          qaCollapsedTurnIds: {},
          wallSelectedIds: [],
          wallMergeError: '',
          voiceInboxData: null,
          chiefWorkFx: null,
          seenBackendWorkIds: {},
          secModelsCatalog: null,
          chiefMeta: {
            ...(store.chiefMeta || {}),
            missionMeta: null,
            modelRef: '',
            followModelRef: '',
            resolvedModelRef: '',
          },
          archiveUnboundSession: !next,
        }
      : {}),
  })
  void refresh()
  if (switchedConversation && store.tab === 'archive') void loadArchives(true)
}
