/**
 * src/client/v3/shell.js — V3 四套独立主题工作台外壳引擎 (`CuiWorkbench`)
 *
 * 根据当前 `v3Theme` 分派 4 套截然不同的 React 组件骨架（而非仅改 CSS）：
 *   1. `slate` & `custom-diy` (`原生简约`): 44px 机械停靠左轨 + 40px 硬件仪表顶栏 + 贴底凹槽输入栏
 *   2. `linen` (`温润纸感`): 无左侧轨！双层书页顶栏（下划线文字导航）+ 宽留白阅读区 + 暖纸浮卡圆钮输入区
 *   3. `glass`      (`晨雾琉璃`): 云母三岛悬浮布局（左导轨岛 + 独立悬浮圆角顶栏岛 + 主内容岛）+ 24px 悬浮输入胶囊
 *   4. `prism`     (`星夜幻想`): 52px 禅意晶石轨 (glide 滑块) + 38px 蚀刻顶条 + 四色折射输入坞 + 24px 光学状态底栏
 */

import { React, h } from '../react-runtime.js'
import {
  BRAND_NAME,
  EXPECTED_BACKEND_BUILD,
  THINKING_EFFORT_OPTIONS,
  STATUS_BG,
} from '../constants.js'
import { bi, tabLabel, effortMeta, chiefDisplayName, chiefShortName } from '../i18n.js'
import {
  store,
  patch,
  focusObjectiveInPyramid,
  selectPanel,
  openChiefInMainPage,
  openChiefInRightbar,
  switchConversationView,
  closeChief,
  openThemeStudio,
  saveFontScale,
  saveClaudeFont,
  saveUiExperienceMode,
  CUI_ALL_PRIMARY_NAV_KEYS,
  CUI_ALL_TOOL_NAV_KEYS,
  normalizeCustomNavIcons,
  saveCustomNavIcons,
  reorderCustomNavIcon,
  pinCustomNavIconAt,
  unpinCustomNavIcon,
  resetCustomNavIcons,
  runtimeRefs,
} from '../store.js'
import {
  clampTitle,
  shortModelName,
  isInternalProbeName,
  normalizeCursorBlocked,
} from '../utils.js'
import {
  loadChiefView,
  loadChiefModels,
  updateSecConfig,
  applyScenarioPreset,
  loadArchives,
  refresh,
  fetchVoiceInboxApi,
  listMissionsApi,
  triggerAdvisorConsultApi,
} from '../api.js'
import { stopChiefSpeech } from '../tts.js'
import { Icon, ChiefErrorBoundary, SearchDrawer } from '../components/common.js'
import { PortabilityPanel } from '../components/PortabilityPanel.js'
import { ModelPickerPopover, SuggestionBanner } from '../components/modals.js'
import { TasksTab } from '../tabs/tasks.js'
import { TeamTab } from '../tabs/team.js'
import { HandoffTab } from '../tabs/plan.js'
import { BoundariesTab } from '../tabs/boundaries.js'
import { ChiefTab, ChiefComposerBar } from '../tabs/chief.js'
import { PeersTab } from '../tabs/peers.js'
import { CUI_THEMES, CUI_THEME_ORDER, CUI_DEFAULT_THEME } from './themes.js'
import { CuiPageLeadBand, CuiTooltipLayer } from './page-chrome.js'
import { CuiSatellitesCard, renderChiefChildSlot } from './extension-slots.js'
import { CuiMemoryView } from './memory-view.js'
import { CuiDocsView } from './docs-view.js'
import { CuiThemePickerGallery } from './theme-pickers.js'
import { ChiefBlockerBar } from './blocker-bar.js'
import { CuiMissionBanner, CuiMissionCommandRoom } from './mission-room.js'
import { CuiDiyWorkshopHub } from './diy-workshop.js'

const CUI_CHATTER_CYCLE = ['silent', 'keypoint', 'chatty']

const CUI_CHATTER_META = {
  silent: {
    badge: '🤫',
    labelZh: '沉默',
    labelEn: 'Silent',
    descZh: '仅硬阻塞、高危急停与必守红线时打扰，日常零旁白',
    descEn: 'Silent by default; alerts only on hard blockers or hazards',
    linesZh: [
      '嘘——收到摸头，乖乖闭麦待命。',
      '摸头确认🤫 非紧要关头绝不啰嗦！',
    ],
    linesEn: [
      'Shh—pat received. Staying quiet unless critical.',
      'Quiet mode locked🤫 Speaking only on hard blockers.',
    ],
  },
  keypoint: {
    badge: '✦',
    labelZh: '关键点插话',
    labelEn: 'Keypoint',
    descZh: '卡点与关键转折主动提示，平时安静值守不打扰',
    descEn: 'Interjects on blockers and milestones without noise',
    linesZh: [
      '舒服～切回关键点插话，卡点一定提醒你！',
      '收到摸头✦ 关键时刻才开口，不打乱节奏～',
    ],
    linesEn: [
      'Nice pat~ Back to keypoint alerts when it counts!',
      'Keypoint cadence✦ Quietly watching, ready on turns.',
    ],
  },
  chatty: {
    badge: '💬',
    labelZh: '话痨',
    labelEn: 'Chatty',
    descZh: '每轮积极点评亮点、提醒细节并主动陪你多聊几句',
    descEn: 'Chimes in every turn with lively commentary & tips',
    linesZh: [
      '欸嘿～话痨助手上线！等会儿多陪你唠几句～',
      '摸头充能完毕💬 待会儿每轮都来汇报新发现！',
    ],
    linesEn: [
      'Hehe~ Chatty mode! Ready to chime in every turn~',
      'Pat power-up💬 Expect lively commentary after each turn!',
    ],
  },
}

const CUI_PRIMARY_NAV = [
  {
    key: 'chief',
    icon: 'sparkles',
    zh: '主页',
    en: 'Home',
    subZh: '汇报与建议',
    subEn: 'Briefing',
    tipTitleZh: '主工作台',
    tipTitleEn: 'Home Workbench',
    tipMetaZh: '随时待命',
    tipMetaEn: 'Standby',
    tipZh: '查看助手汇报、实时建议与对话沟通；默认只看、不动你的代码。',
    tipEn: 'View Chief status reports, proactive tips & chat. Read-only by default.',
  },
  {
    key: 'tasks',
    icon: 'list',
    zh: '任务',
    en: 'Tasks',
    subZh: '推进追踪',
    subEn: 'Progress',
    tipTitleZh: '任务进度看板',
    tipTitleEn: 'Task Board',
    tipMetaZh: '推进追踪',
    tipMetaEn: 'Live Flow',
    tipZh: '追踪主对话与子代理拆解的待办步骤、执行断点与卡点。',
    tipEn: 'Track steps, cursor progress & blockers across main chat and subagents.',
  },
  {
    key: 'missions',
    icon: 'layers',
    zh: '任务线',
    en: 'Task Lines',
    subZh: '跨对话接力',
    subEn: 'Task Lines',
    tipTitleZh: '任务线与多对话接力',
    tipTitleEn: 'Task Lines & Chat Handoff',
    tipMetaZh: '换对话不丢进度',
    tipMetaEn: 'Continue in New Chat',
    tipZh: '管理独立任务线、查看正在后台运行的对话，可带着进度换新对话。',
    tipEn: 'Manage independent task lines, monitor running sessions, and continue in a new chat.',
    key: 'team',
    icon: 'team',
    zh: '团队',
    en: 'Team',
    subZh: '编制与成员',
    subEn: 'Formation & Members',
    tipTitleZh: '团队工作台',
    tipTitleEn: 'Team Workspace',
    tipMetaZh: '成员与通讯',
    tipMetaEn: 'Members & Activity',
    tipZh: '应用团队编制，查看成员会话与工作记录。',
    tipEn: 'Apply a formation and inspect member sessions and records.',
  },
  {
    key: 'peers',
    icon: 'network',
    zh: '协同',
    en: 'Peers',
    subZh: '协作编队',
    subEn: 'Squad',
    tipTitleZh: '多代理协作编队',
    tipTitleEn: 'Agent Squad',
    tipMetaZh: '团队视图',
    tipMetaEn: 'Multi-Agent',
    tipZh: '查看子代理、关联窗口、本机外协与任务线接力。',
    tipEn: 'Inspect subagents, linked windows, local CLIs & task line continuations.',
  },
  {
    key: 'archive',
    icon: 'archive',
    zh: '资料',
    en: 'Docs',
    subZh: '可复现经验与避坑',
    subEn: 'Playbooks & pitfalls',
    tipTitleZh: '经验与档案柜',
    tipTitleEn: 'Playbooks & Archives',
    tipMetaZh: '可递主对话',
    tipMetaEn: 'Shared Vault',
    tipZh: '存放可复现步骤、避坑清单与专题 Wiki，平时 0 字节不打扰。',
    tipEn: 'Stores reusable playbooks, pitfalls & Wikis. 0-byte until pinned to Desk or relayed.',
  },
  {
    key: 'extmem',
    icon: 'brain',
    zh: '记忆',
    en: 'Memory',
    subZh: '大概细节与偏好',
    subEn: 'Light clues & prefs',
    tipTitleZh: '私密记忆',
    tipTitleEn: 'Private Memory',
    tipMetaZh: '仅助手私密',
    tipMetaEn: '0-Byte Isolated',
    tipZh: '仅记习惯偏好与轻量线索，对主对话 0 字节隔离，可一键沉淀为资料。',
    tipEn: 'Remembers habits & light clues privately (0-byte isolated from @lead). Promote lessons to Docs anytime.',
  },
]

const CUI_TOOL_NAV_META = [
  {
    key: 'boundaries',
    icon: 'shield',
    zh: '安全边界',
    en: 'Guards & Limits',
    descZh: '调 L0–L3 权限与执行前防误操作拦截墙',
    descEn: 'Permission tiers L0–L3 & pre-execute safety walls',
    tipTitleZh: '安全边界与拦截墙',
    tipTitleEn: 'Safety Guards & Boundaries',
    tipMetaZh: '执行前门禁',
    tipMetaEn: 'Pre-Execute',
    tipZh: '配置 4 档权限与执行前拦截规则。',
    tipEn: 'Configure 4 permission levels and pre-execute guard walls.',
    kind: 'tab',
  },
  {
    key: 'extensions',
    icon: 'puzzle',
    zh: 'DIY 工坊',
    en: 'DIY workshop',
    descZh: '壁纸、配色、提示词、拦截墙和插件',
    descEn: 'Wallpapers, colors, prompts, guard walls and plugins',
    tipTitleZh: 'DIY 工坊',
    tipTitleEn: 'DIY workshop',
    tipMetaZh: '插件 · 色板 · 皮肤',
    tipMetaEn: 'Add-ons · Skins',
    tipZh: '调整壁纸和配色，管理提示词、拦截墙和插件。',
    tipEn: 'Customize colors and wallpaper, manage prompts, guard walls and plugins.',
    kind: 'tab',
  },
  {
    key: 'portability',
    icon: 'package',
    zh: '备份与迁移',
    en: 'Backup & Transfer',
    descZh: '脱敏导出配置包、跨端恢复与回滚',
    descEn: 'Redacted ZIP backup, restore & rollback',
    tipTitleZh: '备份与换机迁移',
    tipTitleEn: 'Backup, Export & Rollback',
    tipMetaZh: '脱敏导出',
    tipMetaEn: 'Redacted ZIP',
    tipZh: '导出配置/档案包、换机恢复、体积体检与回滚快照。',
    tipEn: 'Export redacted backups, restore and inspect snapshots.',
    kind: 'tab',
  },
  {
    key: 'theme',
    icon: 'palette',
    zh: '主题预览',
    en: 'Appearance',
    descZh: '预览并切换界面主题',
    descEn: 'Preview and switch themes',
    tipTitleZh: '主题预览',
    tipTitleEn: 'Appearance',
    tipMetaZh: '5 套主题',
    tipMetaEn: 'Themes',
    tipZh: `预览并切换 ${CUI_THEME_ORDER.length} 套界面风格。`,
    tipEn: `Switch among ${CUI_THEME_ORDER.length} UI themes.`,
    kind: 'theme',
  },
  {
    key: 'settings',
    icon: 'settings',
    zh: '偏好设置',
    en: 'Settings',
    descZh: '助手称呼、语音音色、传呼告警与边栏设置',
    descEn: 'Chief name, voice, remote pager & preferences',
    tipTitleZh: '偏好设置与传呼告警',
    tipTitleEn: 'Preferences & Remote Pager',
    tipMetaZh: '系统偏好',
    tipMetaEn: 'Preferences',
    tipZh: '设置助手称呼、语音音色、手机远程传呼与上下文安全上限。',
    tipEn: 'Configure Chief name, TTS voice, mobile pager & safety caps.',
    kind: 'settings',
  },
]

export function CuiWorkbench({
  view,
  board,
  isPage,
  isDock,
  inConversationView,
  openView,
  renderSlot,
  childSlotPrefix = 'chief.panel',
  secBarRef,
  composerExpanded,
  setComposerExpanded,
  v3Theme = CUI_DEFAULT_THEME,
  onSelectV3Theme,
  githubStarNode,
  voiceStageNode,
}) {
  const [moreOpen, setMoreOpen] = React.useState(false)
  const [usageOpen, setUsageOpen] = React.useState(false)
  const [moreModulesOpen, setMoreModulesOpen] = React.useState(false)
  const [dragNav, setDragNav] = React.useState(null)
  const [removeDropOver, setRemoveDropOver] = React.useState(false)
  const [diyZoneOver, setDiyZoneOver] = React.useState(null)
  const dragSessionRef = React.useRef(null)
  const justDraggedUntilRef = React.useRef(0)
  const [wakeLockActive, setWakeLockActive] = React.useState(false)
  const [addSignals, setAddSignals] = React.useState({ extmem: 0, archive: 0 })
  const [patFx, setPatFx] = React.useState(null)
  const patTimerRef = React.useRef(null)
  const patSeqRef = React.useRef(0)
  const preMuteRunModeRef = React.useRef('')

  React.useEffect(() => () => {
    if (patTimerRef.current) clearTimeout(patTimerRef.current)
  }, [])

  React.useEffect(() => {
    setMoreOpen(false)
    setUsageOpen(false)
    setMoreModulesOpen(false)
    dragSessionRef.current = null
    setDragNav(null)
    setRemoveDropOver(false)
    setDiyZoneOver(null)
  }, [view.tab, view.settingsOpen, view.themeOpen])

  React.useEffect(() => {
    if (!view.sessionId) return undefined
    void fetchVoiceInboxApi(40, 'session')
    return undefined
  }, [view.sessionId])

  React.useEffect(() => {
    if ((!moreOpen && !usageOpen && !moreModulesOpen) || typeof document === 'undefined') return undefined
    const close = () => {
      setMoreOpen(false)
      setUsageOpen(false)
      setMoreModulesOpen(false)
      dragSessionRef.current = null
      setDragNav(null)
      setRemoveDropOver(false)
      setDiyZoneOver(null)
    }
    const timer = setTimeout(() => document.addEventListener('click', close), 0)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', close)
    }
  }, [moreOpen, usageOpen, moreModulesOpen])

  const meta = view.chiefMeta || {}
  const tasks = (board && Array.isArray(board.tasks)) ? board.tasks : []
  const openCount = tasks.filter(t => t && t.status !== 'done').length
  const doneCount = tasks.filter(t => t && t.status === 'done').length

  const subagentChildrenCount = Array.isArray(view.subagents)
    ? view.subagents.filter(a => (
        a
        && a.name
        && a.name !== 'lead'
        && (view.showInternalProbes || a.status === 'running' || !isInternalProbeName(a.name))
      )).length
    : 0
  const peersBadge = subagentChildrenCount + (meta.linkedPeersCount || 0)
  const secBadge = meta.pendingSuggestions || 0
  const archMeta = view.archiveMeta || {}
  const archiveBadge = archMeta.takenOutCount || 0
  const livePulseList = Array.isArray(view.liveSessionsPulse) ? view.liveSessionsPulse : []
  const missionsCatalogList = Array.isArray(view.missionsCatalog) ? view.missionsCatalog : []
  const runningSessionIds = new Set(livePulseList.filter(s => s && s.running && s.sessionId).map(s => String(s.sessionId)))
  let missionsLiveCount = livePulseList.filter(s => s && s.running).length
  for (const m of missionsCatalogList) {
    if (m && m.liveState && m.liveState.running) {
      const mSid = String(m.activeSessionId || '')
      if (!mSid || !runningSessionIds.has(mSid)) missionsLiveCount += 1
    }
  }
  const missionsActiveCount = missionsCatalogList.filter(m => m && m.status === 'active').length
  const missionsBadge = missionsLiveCount > 0 ? missionsLiveCount : missionsActiveCount
  const voiceInboxRaw = view.voiceInboxData && typeof view.voiceInboxData === 'object' ? view.voiceInboxData : null
  const voiceInboxMatched = Boolean(
    voiceInboxRaw
    && (!view.sessionId || !voiceInboxRaw.sessionId || voiceInboxRaw.sessionId === view.sessionId || voiceInboxRaw.scope === 'all'),
  )
  const voicePendingCount = voiceInboxMatched
    ? Number(voiceInboxRaw.sessionPendingCount ?? voiceInboxRaw.pendingCount ?? 0)
    : 0
  const voiceOtherPendingCount = voiceInboxMatched
    ? Math.max(0, Number(voiceInboxRaw.otherSessionPendingCount) || 0)
    : 0

  const extMemBadge = Boolean(
    meta.externalMemory
    && meta.externalMemory.enabled
    && meta.externalMemory.memorySlot
    && meta.externalMemory.memorySlot.kind !== 'none'
    && (!meta.externalMemoryStatus || meta.externalMemoryStatus.policy !== 'disabled'),
  )

  const panelWorking = Boolean(
    meta.sessionEnabled !== false
    && (
      view.chiefWorkFx
      || (meta && meta.activeWork)
      || (meta && meta.advisorConsults && meta.advisorConsults.active)
      || view.secBusy
      || view.secRegenerating
      || (Array.isArray(view.subagents) && view.subagents.some(a => a && a.status === 'running'))
    ),
  )

  const curTabKey = view.tab === 'plan' ? 'tasks' : (view.tab || 'chief')
  const uiExperienceMode = (view.uiExperienceMode || store.uiExperienceMode || 'simple') === 'expert' ? 'expert' : 'simple'
  const isSimpleMode = uiExperienceMode !== 'expert'
  const isTopTabArch = v3Theme === 'linen' || v3Theme === 'class'
  const customNavCfg = normalizeCustomNavIcons(
    view.customNavIcons !== undefined ? view.customNavIcons : store.customNavIcons,
  )
  const isCustomNav = Boolean(customNavCfg)
  const defaultPrimaryNav = isSimpleMode
    ? CUI_PRIMARY_NAV.filter(n => (
        n.key === 'chief'
        || n.key === 'tasks'
        || n.key === 'missions'
        || n.key === 'team'
        || (!view.settingsOpen && !view.themeOpen && curTabKey === n.key)
      ))
    : CUI_PRIMARY_NAV
  const visiblePrimaryNav = (() => {
    if (!customNavCfg) return defaultPrimaryNav
    const mapByKey = new Map(CUI_PRIMARY_NAV.map(n => [n.key, n]))
    const list = customNavCfg.primary.map(k => mapByKey.get(k)).filter(Boolean)
    if (!view.settingsOpen && !view.themeOpen && mapByKey.has(curTabKey) && !list.some(n => n.key === curTabKey)) {
      list.push(mapByKey.get(curTabKey))
    }
    return list
  })()
  const pinnedPrimarySet = new Set(customNavCfg ? customNavCfg.primary : defaultPrimaryNav.map(n => n.key))
  const defaultToolsBase = isTopTabArch
    ? (isSimpleMode ? ['settings'] : ['boundaries', 'settings'])
    : (isSimpleMode ? ['settings'] : [...CUI_ALL_TOOL_NAV_KEYS])
  const visibleToolKeys = (() => {
    const activeToolKey = view.settingsOpen
      ? 'settings'
      : (view.themeOpen
          ? 'theme'
          : (['boundaries', 'extensions', 'portability'].includes(curTabKey) ? curTabKey : ''))
    if (customNavCfg) {
      const list = [...customNavCfg.tools]
      if (activeToolKey && !list.includes(activeToolKey)) list.push(activeToolKey)
      return list
    }
    const list = [...defaultToolsBase]
    if (activeToolKey && !list.includes(activeToolKey)) {
      if (activeToolKey !== 'settings' && list.includes('settings')) {
        const sIdx = list.indexOf('settings')
        list.splice(sIdx, 0, activeToolKey)
      } else {
        list.push(activeToolKey)
      }
    }
    return list
  })()
  const pinnedToolsSet = new Set(customNavCfg ? customNavCfg.tools : defaultToolsBase)
  const fallbackCurrentForDiy = {
    primary: defaultPrimaryNav.map(n => n.key),
    tools: defaultToolsBase,
  }
  React.useEffect(() => {
    void listMissionsApi(view.sessionId)
  }, [curTabKey === 'missions' ? 'missions' : '', view.sessionId])
  const curNavMeta = CUI_PRIMARY_NAV.find(x => x.key === curTabKey)
  const chiefNameText = chiefDisplayName(view)
  const activeTitle = view.settingsOpen
    ? bi('偏好设置', 'Settings')
    : view.themeOpen
      ? bi('主题预览', 'Appearance')
      : curTabKey === 'boundaries'
        ? bi('安全边界', 'Guards')
        : curTabKey === 'extensions'
          ? bi('DIY 工坊', 'DIY workshop')
          : curTabKey === 'portability'
            ? bi('备份与迁移', 'Transfer')
            : (tabLabel(curTabKey) || chiefNameText)
  const pageContextSub = view.settingsOpen
    ? bi('偏好设置', 'Settings')
    : view.themeOpen
      ? bi('主题预览', 'Appearance')
      : curTabKey === 'boundaries'
        ? bi('安全边界', 'Guards')
        : curTabKey === 'extensions'
          ? bi('DIY 工坊', 'DIY workshop')
          : curTabKey === 'portability'
            ? bi('备份与迁移', 'Transfer')
            : (curTabKey !== 'chief' ? (tabLabel(curTabKey) || '') : '')

  const activeSub = view.settingsOpen
    ? bi('名称、通知与上限', 'Name & limits')
    : view.themeOpen
      ? ''
      : curTabKey === 'boundaries'
        ? bi('护栏与权限', 'Safety rules')
        : curTabKey === 'extensions'
          ? bi('社区资源、本地定制与插件', 'Add-ons, palettes & skin DIY')
          : curTabKey === 'portability'
            ? bi('导出、导入与回滚', 'Export, import & rollback')
            : (curNavMeta ? bi(curNavMeta.subZh, curNavMeta.subEn) : '')

  const dotState = meta.stopped || meta.sessionEnabled === false
    ? 'idle'
    : (panelWorking ? 'working' : 'on')

  const curChatterMode = CUI_CHATTER_CYCLE.includes(meta.chatterMode) ? meta.chatterMode : 'keypoint'
  const curChatterInfo = CUI_CHATTER_META[curChatterMode] || CUI_CHATTER_META.keypoint

  const handleChiefHeadPat = (e) => {
    if (e && e.stopPropagation) e.stopPropagation()
    const curIdx = CUI_CHATTER_CYCLE.indexOf(curChatterMode)
    const nextMode = CUI_CHATTER_CYCLE[(curIdx + 1) % CUI_CHATTER_CYCLE.length]
    const nextInfo = CUI_CHATTER_META[nextMode] || CUI_CHATTER_META.keypoint
    const nextSeq = (patSeqRef.current || 0) + 1
    patSeqRef.current = nextSeq
    const lines = bi(nextInfo.linesZh, nextInfo.linesEn)
    const line = Array.isArray(lines) && lines.length ? lines[nextSeq % lines.length] : bi(nextInfo.labelZh, nextInfo.labelEn)
    let anchor = { btnLeft: 18, btnWidth: 84, btnTop: 10, btnBottom: 34, panelWidth: 380 }
    try {
      if (e && e.currentTarget && typeof e.currentTarget.getBoundingClientRect === 'function') {
        const btnR = e.currentTarget.getBoundingClientRect()
        const hostEl = runtimeRefs.panelEl || (typeof e.currentTarget.closest === 'function' ? e.currentTarget.closest('.dnb-panel') : null)
        const hostR = hostEl && typeof hostEl.getBoundingClientRect === 'function' ? hostEl.getBoundingClientRect() : null
        if (btnR && hostR && hostR.width > 0) {
          anchor = {
            btnLeft: Math.round(btnR.left - hostR.left),
            btnWidth: Math.round(btnR.width),
            btnTop: Math.round(btnR.top - hostR.top),
            btnBottom: Math.round(btnR.bottom - hostR.top),
            panelWidth: Math.round(hostR.width),
          }
        }
      }
    } catch {}
    setPatFx({
      id: nextSeq,
      mode: nextMode,
      badge: nextInfo.badge,
      modeLabel: bi(nextInfo.labelZh, nextInfo.labelEn),
      line,
      anchor,
    })
    if (patTimerRef.current) clearTimeout(patTimerRef.current)
    patTimerRef.current = setTimeout(() => setPatFx(null), 2150)
    patch({ chiefMeta: { ...meta, chatterMode: nextMode } })
    void updateSecConfig({ chatterMode: nextMode, _quietToast: true })
  }

  const renderPatOverlay = () => {
    if (!patFx) return null
    const anc = patFx.anchor || { btnLeft: 18, btnWidth: 84, btnTop: 10, btnBottom: 34, panelWidth: 380 }
    const maxPanelW = Math.max(260, Number(anc.panelWidth) || 380)
    const bubbleLeft = Math.max(10, Math.min(Number(anc.btnLeft) || 18, maxPanelW - 246))
    const bubbleTop = Math.max(36, (Number(anc.btnBottom) || 34) + 7)
    const arrowX = Math.max(14, Math.min(200, Math.round((Number(anc.btnLeft) || 18) + Math.min(Number(anc.btnWidth) || 72, 96) * 0.42 - bubbleLeft)))
    return h(
      'div',
      { key: 'pat-' + patFx.id, className: 'cui-pat-layer', 'aria-live': 'polite' },
      h(
        'div',
        {
          className: 'cui-pat-bubble',
          'data-chatter': patFx.mode,
          style: {
            left: `${bubbleLeft}px`,
            top: `${bubbleTop}px`,
            '--cui-pat-arrow-x': `${arrowX}px`,
          },
        },
        h('span', { className: 'cui-pat-badge', 'data-chatter': patFx.mode }, `${patFx.badge} ${patFx.modeLabel}`),
        h('span', { className: 'cui-pat-line' }, patFx.line),
      ),
    )
  }

  const renderBrandIdentity = (titleClass = 'cui-topbar-title') => {
    const chiefChars = Array.from(String(chiefNameText || '参谋长'))
    return h(
      React.Fragment,
      null,
      h('span', { className: 'cui-status-dot', 'data-state': dotState, 'aria-hidden': 'true' }),
      h(
        'button',
        {
          type: 'button',
          className: `${titleClass} cui-chief-name cui-chief-pat-btn`,
          'data-cui-pat-toggle': '1',
          'data-chatter': curChatterMode,
          'data-patting': patFx ? '1' : '0',
          'data-pat-mode': patFx ? patFx.mode : '',
          'aria-label': bi(
            `摸头切换助手交互频率（当前：${curChatterInfo.labelZh}）`,
            `Pat Chief to switch chatter mode (current: ${curChatterInfo.labelEn})`,
          ),
          ...(patFx
            ? {}
            : {
                'data-cui-tip-title': `${chiefNameText} · ${curChatterInfo.badge} ${bi(curChatterInfo.labelZh, curChatterInfo.labelEn)}`,
                'data-cui-tip-meta': bi('点击摸头切换', 'Head-Pat Toggle'),
                'data-cui-tip': `${bi(curChatterInfo.descZh, curChatterInfo.descEn)} ${bi('点一下名字摸头，在「沉默 → 关键点插话 → 话痨」间循环切换。', 'Click name to head-pat and cycle Silent → Keypoint → Chatty.')}`,
              }),
          onClick: handleChiefHeadPat,
        },
        h(
          'span',
          { key: patFx ? 'pat-' + patFx.id : 'idle', className: 'cui-chief-name-txt' },
          ...chiefChars.map((ch, idx) =>
            h(
              'span',
              {
                key: 'ch-' + idx,
                className: 'cui-chief-char',
                style: { '--cui-char-i': idx },
              },
              ch,
            ),
          ),
        ),
        h('span', { className: 'cui-chatter-pip', 'data-chatter': curChatterMode, 'aria-hidden': 'true' },
          curChatterMode === 'silent'
            ? h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
                h('circle', { cx: 8, cy: 8, r: 2.3, stroke: 'currentColor', strokeWidth: 1.45 }),
                h('path', { d: 'M5.2 10.8 10.8 5.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
            : curChatterMode === 'chatty'
              ? h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
                  h('path', {
                    d: 'M2.6 9.8V6.2a2.2 2.2 0 0 1 2.2-2.2h6.4a2.2 2.2 0 0 1 2.2 2.2v2.7a2.2 2.2 0 0 1-2.2 2.2H7.1l-2.6 2.1v-2.1h-.1a1.8 1.8 0 0 1-1.8-1.3Z',
                    fill: 'currentColor',
                    fillOpacity: 0.18,
                    stroke: 'currentColor',
                    strokeWidth: 1.35,
                    strokeLinejoin: 'round',
                  }),
                  h('circle', { cx: 5.7, cy: 7.6, r: 0.85, fill: 'currentColor', stroke: 'none' }),
                  h('circle', { cx: 8, cy: 7.6, r: 0.85, fill: 'currentColor', stroke: 'none' }),
                  h('circle', { cx: 10.3, cy: 7.6, r: 0.85, fill: 'currentColor', stroke: 'none' }))
              : h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
                  h('path', { d: 'M8 2.1l1.35 3.65L13 7.1l-3.65 1.35L8 12.1l-1.35-3.65L3 7.1l3.65-1.35L8 2.1z', fill: 'currentColor' }))),
      ),
      h('span', {
        className: 'cui-head-ver',
        'data-stale': view.staleBackendDetected ? '1' : '0',
        'data-cui-tip-title': view.staleBackendDetected ? bi(`后台版本未同步 (v${EXPECTED_BACKEND_BUILD})`, 'Backend Restart Needed') : `${BRAND_NAME} v${EXPECTED_BACKEND_BUILD}`,
        'data-cui-tip': view.staleBackendDetected
          ? bi(`面板 v${EXPECTED_BACKEND_BUILD}，后台 ${meta.backendBuild || '旧版'}，重启 DSH 后完整生效。`, `Panel v${EXPECTED_BACKEND_BUILD}, backend ${meta.backendBuild || 'old'}. Restart DSH to sync.`)
          : bi('当前运行版本；右旁星星可点亮 GitHub Star 或查看仓库。', 'Current plugin build; click the star beside it to Star on GitHub.'),
      }, `v${EXPECTED_BACKEND_BUILD}`),
      githubStarNode,
      renderChiefChildSlot(renderSlot, `${childSlotPrefix}.statusBadges`, {
        view,
        meta,
        extensions: meta.extensionsMeta || {},
        presenceMode: meta.presenceMode || (meta.extensionsMeta && meta.extensionsMeta.presenceMode) || 'casual',
      }),
      pageContextSub
        ? h('span', { className: 'cui-topbar-sub cui-head-ctx' }, `· ${pageContextSub}`)
        : null,
    )
  }

  const ttsPlayer = view.ttsPlayer || {}
  const isTtsActive = ttsPlayer.status === 'playing' || ttsPlayer.status === 'loading'
  const cat = view.secModelsCatalog || (view.secView && view.secView.models) || null
  const eff = meta.modelRef || meta.resolvedModelRef || meta.followModelRef || ''
  const effortKey = meta.thinkingEffort || 'auto'
  const effortOpt = effortMeta(effortKey) || THINKING_EFFORT_OPTIONS.find(x => x.key === effortKey)
  const effBadge = effortOpt ? effortOpt.shortLabel : bi('自动', 'Auto')
  const rawShort = (eff && eff !== '__none__') ? shortModelName(eff, cat, false).replace(/^deepseek[\s\-_]*/i, '').trim() : ''
  const modelShort = meta.advisorEnabled === false
    ? bi('顾问已关', 'Adv Off')
    : ((meta.advisorDisabled === true || meta.modelRef === '__none__')
        ? bi('顾问：无', 'No Adv')
        : (rawShort ? clampTitle(rawShort, 16) : ((eff && eff !== '__none__') ? clampTitle(shortModelName(eff, cat, false), 16) : bi('跟随主对话', 'Auto'))))

  const curRunMode = meta.stopped
    ? 'off'
    : (meta.runMode && ['off', 'patrol', 'managed'].includes(meta.runMode)
        ? meta.runMode
        : (meta.paceMode === 'auto' ? 'managed' : (meta.paceMode === 'smart' ? 'patrol' : 'off')))

  const isChiefMuted = meta.sessionEnabled === false
  const isChiefStopped = !isChiefMuted && (Boolean(meta.stopped) || curRunMode === 'off')
  const managedWakeLockWanted = curRunMode === 'managed' && !isChiefMuted && !isChiefStopped

  React.useEffect(() => {
    if (!managedWakeLockWanted) {
      setWakeLockActive(false)
      return undefined
    }
    if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      setWakeLockActive(false)
      return undefined
    }
    let cancelled = false
    let sentinel = null
    const acquire = async () => {
      if (cancelled || sentinel) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const lock = await navigator.wakeLock.request('screen')
        if (cancelled) {
          try { await lock.release() } catch {}
          return
        }
        sentinel = lock
        setWakeLockActive(true)
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null
          if (!cancelled) setWakeLockActive(false)
        }, { once: true })
      } catch {
        if (!cancelled) setWakeLockActive(false)
      }
    }
    const onVis = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !sentinel) {
        void acquire()
      }
    }
    void acquire()
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis)
      if (sentinel) {
        const toRelease = sentinel
        sentinel = null
        try { void toRelease.release() } catch {}
      }
      setWakeLockActive(false)
    }
  }, [managedWakeLockWanted])
  const mutePillState = isChiefMuted
    ? 'muted'
    : (panelWorking ? 'working' : (isChiefStopped ? 'off' : (curRunMode === 'managed' ? 'managed' : 'on')))
  const mutePillLabel = isChiefMuted
    ? bi('未启用', 'Off')
    : (isSimpleMode && meta.permissionMode === 'chief'
        ? bi('可自主修改', 'Can edit')
        : (panelWorking ? bi('思考中', 'Busy')
          : (isChiefStopped ? bi('手动', 'Manual')
            : (curRunMode === 'managed' ? bi('托管中', 'Managed') : bi('巡检', 'Patrol')))))
  const handleSessionMuteToggle = e => {
    if (e && e.stopPropagation) e.stopPropagation()
    setUsageOpen(false)
    if (isChiefMuted) {
      const restoreMode = preMuteRunModeRef.current === 'off' ? 'off' : 'patrol'
      void updateSecConfig({
        sessionEnabled: true,
        runMode: restoreMode,
        paceMode: restoreMode === 'off' ? 'manual' : 'smart',
      })
      return
    }
    preMuteRunModeRef.current = curRunMode
    void updateSecConfig({ sessionEnabled: false })
  }
  const renderChiefMutePill = () => h(
    'button',
    {
      type: 'button',
      className: 'cui-mute-pill',
      'data-cui-mute-toggle': '1',
      'data-cui-usage-trigger': '1',
      'data-state': mutePillState,
      'data-cui-wake-lock': wakeLockActive ? '1' : '0',
      'data-active': usageOpen ? '1' : '0',
      'aria-expanded': usageOpen ? 'true' : 'false',
      'aria-pressed': isChiefMuted ? 'true' : 'false',
      'data-cui-tip-title': `${mutePillLabel} · ${bi('模式与用量控制', 'Mode & Usage Controls')}`,
      'data-cui-tip-meta': isChiefMuted
        ? bi('未启用', 'Off')
        : (wakeLockActive ? bi('防休眠守护中', 'Wake Lock Active') : bi('点击展开', 'Open Menu')),
      'data-cui-tip': wakeLockActive
        ? bi('离桌托管中：已启用防休眠守护，离开托管或停用时自动释放。', 'Managed mode: Wake Lock active to prevent system sleep; released automatically on exit.')
        : (isSimpleMode
            ? bi('查看本对话状态、今日用量或停用助手；工作方式可在底栏左下角随时切换。', 'Check status, usage, or disable Chief; switch posture at bottom-left.')
            : bi('切换运行模式（关停 / 巡检 / 托管）、停用助手或查看今日用量。', 'Switch run mode, disable Chief, or inspect usage.')),
      onClick: e => {
        if (e && e.stopPropagation) e.stopPropagation()
        setMoreOpen(false)
        setMoreModulesOpen(false)
        setUsageOpen(v => !v)
      },
    },
    h('span', { className: 'cui-mute-pill-dot', 'aria-hidden': 'true' }),
    h('span', { className: 'cui-mute-pill-txt' }, mutePillLabel),
    h('span', { className: 'cui-mute-pill-caret', 'aria-hidden': 'true' }, '▾'),
  )

  const navigateTab = nextTab => {
    setMoreOpen(false)
    setMoreModulesOpen(false)
    patch({
      tab: nextTab,
      settingsOpen: false,
      themeOpen: false,
      secModelMenuOpen: false,
      secPaceMenuOpen: false,
      secPermMenuOpen: false,
      tacticalMenuOpen: false,
      boundMoreMenuOpen: false,
    })
  }

  const navBadgeCount = key => {
    if (key === 'tasks') return openCount
    if (key === 'missions') return missionsBadge
    if (key === 'peers') return peersBadge
    if (key === 'chief') return secBadge
    if (key === 'archive') return archiveBadge
    return 0
  }

  const cursorBlocked = normalizeCursorBlocked(board && board.cursor && board.cursor.blocked)
  const cursorText = board && board.cursor && (board.cursor.next || board.cursor.step || cursorBlocked)
    ? (cursorBlocked ? bi('卡住了：', 'Blocked: ') + cursorBlocked : (board.cursor.next || board.cursor.step))
    : ''
  const liveAct = meta && meta.liveToolActivity && typeof meta.liveToolActivity === 'object' ? meta.liveToolActivity : null
  const liveActUpdatedAt = Number(liveAct && liveAct.updatedAt) || 0
  const liveActRecent = Boolean(liveAct && liveAct.toolCalls > 0 && (liveAct.running || (liveActUpdatedAt > 0 && Date.now() - liveActUpdatedAt < 10 * 60_000)))
  const formatLiveActAge = ts => {
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000))
    if (sec < 60) return bi(`${sec}s 前`, `${sec}s ago`)
    const min = Math.floor(sec / 60)
    return bi(`${min}m 前`, `${min}m ago`)
  }
  const liveActivityText = liveActRecent
    ? [
        liveAct.running ? bi('⚡ 主会话执行中', '⚡ Active') : bi('✓ 上轮执行', '✓ Last turn'),
        liveAct.editedFilesCount > 0
          ? bi(`改 ${liveAct.editedFilesCount} 文件`, `${liveAct.editedFilesCount} files`)
          : bi(`${liveAct.toolCalls} 次工具`, `${liveAct.toolCalls} tools`),
        liveAct.lastCommand
          ? clampTitle(liveAct.lastCommand, 32)
          : (liveAct.lastTarget ? clampTitle(liveAct.lastTarget, 26) : (liveAct.lastTool || '')),
        liveActUpdatedAt > 0 ? formatLiveActAge(liveActUpdatedAt) : '',
      ].filter(Boolean).join(' · ')
    : ''

  const showVoiceStage = Boolean(view.voiceModeActive && !view.voiceStageMinimized)

  const bodyNode = view.settingsOpen
    ? h('div', { className: 'dnb-view' }, h(HandoffTab, { view, themeId: v3Theme }))
    : view.themeOpen
      ? h(CuiThemePickerGallery, { v3Theme, view, onSelectV3Theme })
      : curTabKey === 'extmem'
        ? h(CuiMemoryView, {
            view,
            themeId: v3Theme,
            addSignal: addSignals.extmem,
          })
        : curTabKey === 'archive'
          ? h(CuiDocsView, {
              board,
              view,
              themeId: v3Theme,
              addSignal: addSignals.archive,
            })
          : curTabKey === 'chief'
            ? h(ChiefTab, { board, view, themeId: v3Theme })
            : curTabKey === 'team'
              ? h(TeamTab, { key: view.sessionId || '', view })
            : curTabKey === 'peers'
              ? h(PeersTab, {
                  key: view.sessionId,
                  view,
                  themeId: v3Theme,
                })
              : curTabKey === 'boundaries'
                ? h(BoundariesTab, { store: view, themeId: v3Theme })
                : curTabKey === 'extensions'
                  ? h(CuiDiyWorkshopHub, {
                      view,
                      v3Theme,
                      onSelectV3Theme,
                      satellitesNode: h(CuiSatellitesCard, { view }),
                      extensionSlotNode: renderChiefChildSlot(renderSlot, 'chief.settings.extensions', {
                        view,
                        meta,
                        extensions: meta.extensionsMeta || {},
                      }),
                    })
                  : curTabKey === 'missions'
                    ? h(CuiMissionCommandRoom, {
                        view,
                        themeId: v3Theme,
                        compact: !isPage,
                        onBackToWorkbench: null,
                        onExpandMainPage: !isPage
                          ? () => {
                              patch({ tab: 'missions', mainPageMode: 'workbench' })
                              openChiefInMainPage()
                            }
                          : null,
                      })
                  : curTabKey === 'portability'
                    ? h(
                        'div',
                        {
                          className: 'cui-page-wrap',
                          'data-cui-page': 'portability',
                          'data-cui-theme': v3Theme,
                          style: { display: 'flex', flexDirection: 'column', gap: 9 },
                        },
                        h(PortabilityPanel, { view, themeId: v3Theme }),
                      )
                    : h(TasksTab, { board, view, themeId: v3Theme })

  const activeRailSub = ''

  const showFullComposer = Boolean(
    (!view.settingsOpen && !view.themeOpen && (curTabKey === 'chief' || !curTabKey))
    || composerExpanded
    || view.secBusy
    || Boolean(view.secQuoteTask && view.secQuoteTask.id)
    || (view.secInput && view.secInput.trim())
    || view.voiceModeActive,
  )
  const collapsedBlockerDock = !showFullComposer
    ? h(ChiefBlockerBar, { view, board, compact: true })
    : null

  const toggleVoiceAction = () => {
    if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
    else patch({ voiceModeActive: !view.voiceModeActive, voiceStageMinimized: false })
  }

  const headerUtilityBtns = (btnClass = 'cui-sq-btn') => h(
    React.Fragment,
    null,
    renderChiefMutePill(),
    h('button', {
      type: 'button',
      className: 'cui-mode-track-btn',
      'data-cui-mode-track-toggle': '1',
      'data-mode': uiExperienceMode,
      'aria-label': isSimpleMode
        ? bi('当前精简模式，点击切到专家模式', 'Simple mode active, click for Expert mode')
        : bi('当前专家模式，点击切回精简模式', 'Expert mode active, click for Simple mode'),
      'data-cui-tip-title': isSimpleMode
        ? bi('精简模式（开箱即用）', 'Simple Mode (Quick Start)')
        : bi('专家模式（全能工作台）', 'Expert Mode (Full Controls)'),
      'data-cui-tip-meta': bi('前端双轨 · 1 键切换', 'Dual-Track Toggle'),
      'data-cui-tip': isSimpleMode
        ? bi('显示全部工具，不改变权限。', 'Show all tools without changing permissions.')
        : bi('只显示常用工具，不改变权限。', 'Show essentials without changing permissions.'),
      onClick: e => {
        if (e && e.stopPropagation) e.stopPropagation()
        setMoreOpen(false)
        setUsageOpen(false)
        setMoreModulesOpen(false)
        saveUiExperienceMode(isSimpleMode ? 'expert' : 'simple')
      },
    }, isSimpleMode ? bi('✨ 精简', '✨ Simple') : bi('⚡ 专家', '⚡ Expert')),
    (curTabKey === 'extmem' || curTabKey === 'archive') && !view.settingsOpen && !view.themeOpen
      ? h('button', {
          type: 'button',
          className: btnClass,
          'aria-label': curTabKey === 'extmem' ? bi('记一条新记忆', 'New Memory') : bi('新建资料', 'New Doc'),
          'data-cui-tip-title': curTabKey === 'extmem' ? bi('记一条轻量记忆', 'New Private Memory') : bi('新建工程资料', 'New Playbook / Archive'),
          'data-cui-tip': curTabKey === 'extmem'
            ? bi('记下习惯偏好、个人底线或轻量阶段线索（仅助手可见）。', 'Save personal preferences or light clues privately for Chief.')
            : bi('记录可复现排障步骤、避坑清单或工程坐标，供日后复用。', 'Record reusable playbooks, pitfalls, or project anchors.'),
          onClick: () => setAddSignals(prev => ({ ...prev, [curTabKey]: (prev[curTabKey] || 0) + 1 })),
        }, h(Icon, { name: 'plus', size: 13.5 }))
      : null,
    !isSimpleMode
      ? h('button', {
          type: 'button',
          className: btnClass,
          'data-cui-search-toggle': '1',
          'data-active': view.searchOpen ? '1' : '0',
          'aria-label': bi('全局搜索或问助手', 'Search Board'),
          'data-cui-tip-title': bi('搜索或问助手', 'Search or Ask Chief'),
          'data-cui-tip': bi('快速检索当前看板、档案资料与跨会话线索。', 'Quickly search tasks, playbooks & cross-session clues.'),
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            patch({ searchOpen: !store.searchOpen, askHits: null })
          },
        }, h(Icon, { name: 'search', size: 13 }))
      : null,
    isTtsActive
      ? h('button', {
          type: 'button',
          className: btnClass,
          'data-active': '1',
          'aria-label': bi('停止语音播报', 'Stop Speech'),
          'data-cui-tip-title': bi('停止语音播报', 'Stop Voice Playback'),
          'data-cui-tip': bi('立即打断当前助手的语音朗读。', 'Immediately stop the current voice output.'),
          onClick: () => stopChiefSpeech(),
        }, h(Icon, { name: 'waves', size: 13 }))
      : ((!isSimpleMode || view.voiceModeActive || voicePendingCount > 0)
          ? h('button', {
              type: 'button',
              className: `${btnClass} cui-voice-head-btn`,
              'data-active': view.voiceModeActive ? '1' : '0',
              'aria-label': bi(`语音面聊 (Alt+V · ${chiefShortName(view)})`, 'Voice Chat (Alt+V)'),
              'data-cui-tip-title': bi(`语音面聊与手记箱 · ${chiefShortName(view)}`, 'Voice Stage & Inbox'),
              'data-cui-tip-meta': voicePendingCount > 0 && voiceOtherPendingCount > 0
                ? bi(`本对话 ${voicePendingCount} 条 · 另 ${voiceOtherPendingCount} 条在历史对话 · Alt+V`, `${voicePendingCount} here · ${voiceOtherPendingCount} other · Alt+V`)
                : (voicePendingCount > 0
                    ? bi(`本对话 ${voicePendingCount} 条待分拣 · Alt+V`, `${voicePendingCount} pending here · Alt+V`)
                    : (voiceOtherPendingCount > 0
                        ? bi(`本对话 0 条 · 另有 ${voiceOtherPendingCount} 条在历史对话 · Alt+V`, `0 here · ${voiceOtherPendingCount} in other chats · Alt+V`)
                        : 'Alt+V')),
              'data-cui-tip': bi('打开语音舞台与口述手记箱；默认仅显示当前对话手记（可切全部），经梦境整理入库。', 'Open Voice Stage; defaults to active session notes (switch to All in Inbox drawer).'),
              onClick: toggleVoiceAction,
            },
            h(Icon, { name: 'voiceSpark', size: 13 }),
            voicePendingCount > 0 ? h('span', { className: 'cui-voice-inbox-dot', 'aria-hidden': 'true' }, voicePendingCount > 9 ? '9+' : String(voicePendingCount)) : null)
          : null),
    h('button', {
      type: 'button',
      className: `${btnClass} dnb-head-rail-moved`,
      'data-active': moreOpen ? '1' : '0',
      'aria-label': bi('工作台控制', 'Workbench Controls'),
      'data-cui-tip-title': bi('工作台与模型控制', 'Model & Workbench Controls'),
      'data-cui-tip': bi('切模型、切换精简/专家视图、换主题或切全屏。', 'Switch model, Simple/Expert view, quick theme, refresh or full-page view.'),
      onClick: () => {
        setUsageOpen(false)
        setMoreModulesOpen(false)
        setMoreOpen(v => !v)
      },
    }, h(Icon, { name: 'more', size: 14 })),
  )

  const renderMoreGridSvg = (size = 14) => h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      style: { display: 'inline-block', verticalAlign: '-2px', flexShrink: 0 },
    },
    h('rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.6 }),
    h('rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.6 }),
    h('rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.6 }),
    h('rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.6 }),
  )

  const renderExperienceSegSwitch = (variant = 'compact') => h(
    'div',
    {
      className: 'cui-exp-seg',
      'data-variant': variant,
      'data-cui-exp-toggle': '1',
      onClick: e => e.stopPropagation(),
    },
    [
      { key: 'simple', zh: '精简视图', en: 'Simple' },
      { key: 'expert', zh: '专家视图', en: 'Expert' },
    ].map(opt => h('button', {
      key: opt.key,
      type: 'button',
      className: 'cui-exp-seg-btn',
      'data-cui-exp-switch': opt.key,
      'data-active': uiExperienceMode === opt.key ? '1' : '0',
      onClick: () => saveUiExperienceMode(opt.key),
    }, bi(opt.zh, opt.en))),
  )

  const morePopoverNode = moreOpen
    ? h(
        'div',
        { className: 'cui-popover' },
        h(
          'div',
          { className: 'cui-pop-brand-row' },
          h('span', null, `${chiefNameText} · v${EXPECTED_BACKEND_BUILD}`),
        ),
        !isSimpleMode
          ? h(
              React.Fragment,
              null,
              h(
                'div',
                { className: 'cui-exp-row' },
                h('span', { className: 'cui-exp-row-label' }, bi('界面视图', 'Layout Mode')),
                renderExperienceSegSwitch('compact'),
              ),
              h('button', {
                type: 'button',
                className: 'cui-pop-item',
                'data-cui-open-nav-diy': '1',
                onClick: e => {
                  if (e && e.stopPropagation) e.stopPropagation()
                  setMoreOpen(false)
                  setUsageOpen(false)
                  setMoreModulesOpen(true)
                },
              },
              h('span', { className: 'cui-pop-item-main' },
                renderMoreGridSvg(13.5),
                h('span', null, bi('自定义边栏', 'Customize sidebar'))),
              isCustomNav ? h('span', { style: { fontSize: 10.5, color: 'var(--cui-accent)' } }, bi('已定制', 'DIY')) : null),
            )
          : null,
        isSimpleMode
          ? h('button', {
              type: 'button',
              className: 'cui-pop-item',
              'data-cui-search-toggle': '1',
              onClick: e => {
                if (e && e.stopPropagation) e.stopPropagation()
                setMoreOpen(false)
                patch({ searchOpen: !store.searchOpen, askHits: null })
              },
            },
            h('span', { className: 'cui-pop-item-main' },
              h(Icon, { name: 'search', size: 13.5, className: 'cui-pop-ico' }),
              h('span', null, view.searchOpen ? bi('收起全局搜索', 'Close Search') : bi('全局搜索 / 问助手', 'Search / Ask Chief'))))
          : null,
        h('div', { className: 'cui-pop-sep' }),
        h('button', {
          type: 'button',
          className: 'cui-pop-item',
          onClick: () => {
            setMoreOpen(false)
            const nextOpen = !view.secModelMenuOpen
            patch({ secModelMenuOpen: nextOpen, secPaceMenuOpen: false, secPermMenuOpen: false })
            if (nextOpen) void loadChiefModels(true)
          },
        },
        h('span', { className: 'cui-pop-item-main', style: { color: 'var(--cui-muted)' } },
          h(Icon, { name: 'sliders', size: 13.5, className: 'cui-pop-ico' }),
          h('span', null, bi('模型', 'Model'))),
        h('span', { style: { color: 'var(--cui-accent)', fontWeight: 500 } }, `${modelShort} / ${effBadge}`)),
        h('div', { className: 'cui-pop-sep' }),
        h('div', { style: { padding: '3px 6px 2px', fontSize: 10.5, color: 'var(--cui-faint)' } }, bi('外观主题', 'Themes')),
        h(
          'div',
          { className: 'cui-theme-quick' },
          CUI_THEME_ORDER.map(tid => {
            const spec = CUI_THEMES[tid]
            if (!spec) return null
            const isCur = v3Theme === tid
            return h('button', {
              key: tid,
              type: 'button',
              className: 'cui-btn',
              'data-quick-theme': tid,
              'data-tone': isCur ? 'primary' : undefined,
              style: { justifyContent: 'center', height: 24, padding: '0 4px', fontSize: 11 },
              onClick: () => {
                setMoreOpen(false)
                if (onSelectV3Theme) onSelectV3Theme(tid)
              },
            }, bi(spec.shortZh, spec.shortEn))
          }),
          !isSimpleMode && h('button', {
            type: 'button',
            className: 'cui-btn',
            'data-pop-tool': 'theme',
            style: { justifyContent: 'center', height: 24, padding: '0 4px', fontSize: 11 },
            onClick: () => {
              setMoreOpen(false)
              if (view.themeOpen) patch({ themeOpen: false })
              else openThemeStudio('presets')
            },
          }, bi(view.themeOpen ? '关闭预览' : '预览主题', view.themeOpen ? 'Close preview' : 'Preview themes')),
        ),
        h('div', { className: 'cui-pop-sep' }),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '4px 6px' } },
          h('span', { style: { fontSize: 11.5, color: 'var(--cui-muted)' } }, bi('字号', 'Font size')),
          h(
            'div',
            { className: 'cui-btn-group' },
            [
              { key: 'compact', zh: '紧凑', en: 'S' },
              { key: 'standard', zh: '标准', en: 'M' },
              { key: 'large', zh: '大字', en: 'L' },
            ].map(sc => {
              const curScale = view.fontScale || 'standard'
              return h('button', {
                key: sc.key,
                type: 'button',
                className: 'cui-btn',
                'data-quick-scale': sc.key,
                'data-tone': curScale === sc.key ? 'primary' : undefined,
                style: { height: 21, padding: '0 7px', fontSize: 10.5 },
                onClick: () => saveFontScale(sc.key),
              }, bi(sc.zh, sc.en))
            }),
          ),
        ),
        v3Theme === 'linen'
          ? h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '4px 6px' } },
              h('span', { style: { fontSize: 11.5, color: 'var(--cui-muted)' } }, bi('纸感字体', 'Paper Font')),
              h(
                'div',
                { className: 'cui-btn-group' },
                [
                  { key: 'official', zh: '衬线混排', en: 'Serif' },
                  { key: 'system', zh: '纯无衬线', en: 'Sans' },
                ].map(cf => {
                  const curFont = view.claudeFont || 'official'
                  return h('button', {
                    key: cf.key,
                    type: 'button',
                    className: 'cui-btn',
                    'data-quick-claude-font': cf.key,
                    'data-tone': curFont === cf.key ? 'primary' : undefined,
                    style: { height: 21, padding: '0 6px', fontSize: 10.5 },
                    onClick: () => saveClaudeFont(cf.key),
                  }, bi(cf.zh, cf.en))
                }),
              ),
            )
          : null,
        !isSimpleMode
          ? h(
              React.Fragment,
              null,
              h('div', { className: 'cui-pop-sep' }),
              view.sessionId && !(meta.missionMeta && meta.missionMeta.retired)
                ? h('button', {
                    type: 'button',
                    className: 'cui-pop-item',
                    onClick: () => {
                      setMoreOpen(false)
                      patch({ missionSwapModalOpen: true })
                    },
                  },
                  h('span', { className: 'cui-pop-item-main' },
                    h(Icon, { name: 'cornerDownRight', size: 13.5, className: 'cui-pop-ico' }),
                    h('span', null, bi('在新对话中继续', 'Continue in New Chat'))))
                : null,
              h('button', {
                type: 'button',
                className: 'cui-pop-item',
                onClick: () => {
                  setMoreOpen(false)
                  navigateTab('missions')
                },
              },
              h('span', { className: 'cui-pop-item-main' },
                h(Icon, { name: 'layers', size: 13.5, className: 'cui-pop-ico' }),
                h('span', null, bi('任务线', 'Task Lines')))),
              h('div', { className: 'cui-pop-sep' }),
              h('div', { style: { padding: '3px 6px 2px', fontSize: 10.5, color: 'var(--cui-faint)' } }, bi('工具', 'Tools')),
              h('button', {
                type: 'button',
                className: 'cui-pop-item',
                'data-pop-tool': 'extensions',
                'data-cui-tip': bi('壁纸、自由调色、提示词、拦截墙和插件', 'Wallpaper, colors, prompts, guard walls and plugins'),
                onClick: () => {
                  setMoreOpen(false)
                  navigateTab('extensions')
                },
              },
              h('span', { className: 'cui-pop-item-main', style: !view.settingsOpen && !view.themeOpen && curTabKey === 'extensions' ? { color: 'var(--cui-accent)', fontWeight: 600 } : undefined },
                h(Icon, { name: 'puzzle', size: 13.5, className: 'cui-pop-ico' }),
                h('span', null, bi('DIY 工坊', 'DIY workshop'))),
              !view.settingsOpen && !view.themeOpen && curTabKey === 'extensions'
                ? h('span', { style: { fontSize: 10.5, color: 'var(--cui-accent)' } }, bi('当前', 'Active'))
                : null),
              h('button', {
                type: 'button',
                className: 'cui-pop-item',
                'data-pop-tool': 'portability',
                'data-cui-tip': bi('导出脱敏配置包、跨端恢复备份与查看回滚点', 'Export redacted ZIP backups, migrate or rollback'),
                onClick: () => {
                  setMoreOpen(false)
                  navigateTab('portability')
                },
              },
              h('span', { className: 'cui-pop-item-main', style: !view.settingsOpen && !view.themeOpen && curTabKey === 'portability' ? { color: 'var(--cui-accent)', fontWeight: 600 } : undefined },
                h(Icon, { name: 'package', size: 13.5, className: 'cui-pop-ico' }),
                h('span', null, bi('备份与迁移', 'Backup & Transfer'))),
              !view.settingsOpen && !view.themeOpen && curTabKey === 'portability'
                ? h('span', { style: { fontSize: 10.5, color: 'var(--cui-accent)' } }, bi('当前', 'Active'))
                : null),
            )
          : null,
        h('div', { className: 'cui-pop-sep' }),
        h('button', {
          type: 'button',
          className: 'cui-pop-item',
          onClick: () => {
            setMoreOpen(false)
            void refresh()
            if (curTabKey === 'archive') void loadArchives(true)
            else void loadChiefView(false)
          },
        },
        h('span', { className: 'cui-pop-item-main' },
          h(Icon, { name: 'refresh', size: 13.5, className: 'cui-pop-ico' }),
          h('span', null, bi('刷新状态', 'Refresh')))),
        h('button', {
          type: 'button',
          className: 'cui-pop-item',
          onClick: () => {
            setMoreOpen(false)
            if (isPage) openChiefInRightbar()
            else openChiefInMainPage()
          },
        },
        h('span', { className: 'cui-pop-item-main' },
          h(Icon, { name: isPage ? 'sidebarRight' : 'maximize', size: 13.5, className: 'cui-pop-ico' }),
          h('span', null, isPage ? bi('切回右侧栏', 'Switch to Sidebar') : bi('在主页面全屏打开', 'Open Full Page')))),
        h('button', {
          type: 'button',
          className: 'cui-pop-item',
          onClick: () => {
            setMoreOpen(false)
            if (inConversationView) {
              if (typeof openView === 'function') {
                try { openView('chat', ''); return } catch {}
              }
              if (switchConversationView('chat')) return
            }
            if (closeChief()) return
            if (isPage) { selectPanel(null); return }
            patch({ open: false })
          },
        },
        h('span', { className: 'cui-pop-item-main' },
          h(Icon, { name: isPage ? 'arrowLeft' : 'panelClose', size: 13.5, className: 'cui-pop-ico' }),
          h('span', null, isPage ? bi('回到对话', 'Back to Chat') : bi('收起面板', 'Collapse Panel')))),
      )
    : null

  const bannersNode = h(
    React.Fragment,
    null,
    cursorText
      ? h(
          'div',
          {
            className: 'cui-banner',
            'data-tone': cursorBlocked ? 'danger' : undefined,
            style: { cursor: 'pointer' },
            onClick: () => {
              const targetTask = (board.cursor.expectedTaskId && tasks.find(t => t && t.id === board.cursor.expectedTaskId))
                || tasks.find(t => t && (cursorBlocked ? t.status === 'blocked' : t.status === 'doing'))
              if (targetTask) focusObjectiveInPyramid(targetTask.id)
              else patch({ tab: 'tasks', taskBoardMode: 'beam', settingsOpen: false })
            },
          },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, cursorText),
        )
      : null,
    liveActivityText
      ? h(
          'div',
          {
            className: 'cui-banner',
            style: { cursor: 'pointer', color: 'var(--cui-muted)', fontSize: 11 },
            title: Array.isArray(liveAct && liveAct.recentFiles) && liveAct.recentFiles.length
              ? bi('最近改动：', 'Recent files: ') + liveAct.recentFiles.join(', ')
              : bi('主会话工具执行脉搏（零模型开销）', 'Zero-token live tool pulse'),
            onClick: () => patch({ tab: 'tasks', taskBoardMode: 'beam', settingsOpen: false }),
          },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, liveActivityText),
        )
      : null,
    h(SuggestionBanner, { view }),
    h(CuiMissionBanner, { view }),
    h(SearchDrawer, { view }),
    view.sessionId && meta.sessionEnabled === false && !(meta.missionMeta && meta.missionMeta.retired)
      ? h(
          'div',
          { className: 'cui-banner' },
          h('span', { style: { color: 'var(--cui-muted)' } }, bi('本对话未启用参谋长，插件拦截已关闭。', 'Chief and its checks are off in this chat.')),
          h('button', {
            type: 'button',
            className: 'cui-btn',
            'data-tone': 'primary',
            onClick: handleSessionMuteToggle,
          }, bi('启用助手', 'Enable Chief')),
        )
      : null,
    view.sessionId && meta.sessionEnabled !== false && isChiefStopped && !isSimpleMode
      ? h(
          'div',
          { className: 'cui-banner' },
          h('span', { style: { color: 'var(--cui-muted)' } }, bi('后台巡检已暂停（手动模式 · 仅在你发话时响应）', 'Background patrol paused (manual replies only)')),
          h('button', {
            type: 'button',
            className: 'cui-btn',
            'data-tone': 'primary',
            onClick: () => void updateSecConfig({ sessionEnabled: true, runMode: 'patrol', paceMode: 'smart' }),
          }, bi('恢复值守', 'Resume Patrol')),
        )
      : null,
    view.staleBackendDetected && !view.staleBackendDismissed
      ? h(
          'div',
          { className: 'cui-banner', 'data-tone': 'warn' },
          h('span', null, `⚠ 后台还在跑旧版本（面板 v${EXPECTED_BACKEND_BUILD}），重启 DSH 后生效。`),
          h('button', {
            type: 'button',
            className: 'cui-btn',
            'aria-label': bi('关闭提示', 'Dismiss notice'),
            'data-cui-tip': bi('暂不提示此版本更新通知', 'Dismiss this notice'),
            onClick: () => patch({ staleBackendDismissed: true }),
          }, '×'),
        )
      : null,
    view.hostCompat && view.hostCompat.present && view.hostCompat.namedSubagentsSupported === false && !view.hostCompatDismissed
      ? h(
          'div',
          { className: 'cui-banner', 'data-tone': 'warn' },
          h('span', null, `⚠ ${view.hostCompat.warning || '当前 DSH 版本过旧，不支持命名子代理。'}`),
          h('button', {
            type: 'button',
            className: 'cui-btn',
            'aria-label': bi('关闭提示', 'Dismiss warning'),
            'data-cui-tip': bi('关闭兼容性提示', 'Dismiss compatibility warning'),
            onClick: () => patch({ hostCompatDismissed: true }),
          }, '×'),
        )
      : null,
    view.error
      ? h(
          'div',
          { className: 'cui-banner', 'data-tone': 'danger', style: { background: STATUS_BG.blocked } },
          h('span', null, /^failed to fetch$/i.test(String(view.error).trim())
            ? bi('与本地服务暂时断开连接，正在自动重连…', 'Reconnecting to local service…')
            : view.error),
          h('button', {
            type: 'button',
            className: 'cui-btn',
            'aria-label': bi('清除报错提示', 'Dismiss error'),
            'data-cui-tip': bi('关闭报错提示条', 'Dismiss error banner'),
            onClick: () => patch({ error: '' }),
          }, '×'),
        )
      : null,
  )

  const ledger = (view.secView && view.secView.llmLedger) || meta.llmLedgerSummary || {}
  const ledgerBuckets = (ledger && ledger.buckets) || {}
  const deskCap = Math.max(1, Number((view.archiveDesktop && view.archiveDesktop.maxItems) || (archMeta && archMeta.desktopMaxItems)) || 6)
  const advState = meta.advisorConsults || (view.secView && view.secView.advisorConsults) || null
  const advHist = advState && Array.isArray(advState.history) ? advState.history : []
  const advAct = advState && advState.active && typeof advState.active === 'object' ? advState.active : null
  const advTotal = advHist.length + (advAct ? 1 : 0)
  const advLatest = advAct || (advHist.length > 0 ? advHist[advHist.length - 1] : null)
  const advLatestSec = advLatest ? Math.max(0, Math.round((Number(advLatest.elapsedMs) || 0) / 1000)) : 0
  const advTone = meta.advisorEnabled === false || meta.advisorDisabled === true || meta.modelRef === '__none__'
    ? 'muted'
    : (advAct ? 'running' : (advTotal > 0 ? 'ready' : 'idle'))
  const advSummary = meta.advisorEnabled === false
    ? bi('全局已暂停', 'Global Off')
    : ((meta.advisorDisabled === true || meta.modelRef === '__none__')
        ? bi('本对话已关', 'Off Here')
        : (advAct
            ? bi('把关中…', 'Reviewing…')
            : (advTotal > 0
                ? `${advTotal} ${bi('次', 'x')}${advLatestSec > 0 ? ` · ${advLatestSec}s` : ''}${advLatest && advLatest.truncated ? ` · ${bi('截断', 'Trimmed')}` : ''}`
                : bi('待命 · 0 次', 'Ready · 0'))))
  const CUI_RUNMODE_CARDS = [
    {
      key: 'off',
      titleZh: '手动',
      titleEn: 'Manual',
      descZh: '平时完全不动不花钱，仅在你主动提问时回复',
      descEn: 'Idle until you explicitly ask',
    },
    {
      key: 'patrol',
      titleZh: '巡检',
      titleEn: 'Patrol',
      descZh: '平时不动不花钱，仅在报错、断线或触发拦截时兜底',
      descEn: 'Zero idle cost; intervenes on errors, drops or guard blocks',
    },
    {
      key: 'managed',
      titleZh: '托管',
      titleEn: 'Managed',
      descZh: '持续跟进，空闲超时或达到预算后停止',
      descEn: 'Stops on idle timeout or budget limit',
    },
  ]

  const parseDragPayload = e => {
    if (dragSessionRef.current && dragSessionRef.current.key) return dragSessionRef.current
    if (dragNav && dragNav.key) return dragNav
    try {
      const raw = e && e.dataTransfer ? e.dataTransfer.getData('text/plain') : ''
      const idx = raw.indexOf(':')
      if (idx > 0) {
        return {
          group: raw.slice(0, idx) === 'tools' ? 'tools' : 'primary',
          key: raw.slice(idx + 1).trim(),
          fromBar: true,
        }
      }
    } catch {}
    return null
  }

  const clearDragState = (commitToast = false) => {
    const sess = dragSessionRef.current
    if (commitToast && sess && sess.moved) {
      patch({ notice: '✦ 已调整边栏图标顺序' })
    }
    if (sess) {
      justDraggedUntilRef.current = Date.now() + 140
    }
    dragSessionRef.current = null
    setDragNav(null)
    setRemoveDropOver(false)
    setDiyZoneOver(null)
  }

  const startDragSession = (e, group, key, fromBar) => {
    const payload = {
      group,
      key,
      fromBar,
      moved: false,
      lastTargetKey: '',
      lastSwapAt: 0,
    }
    dragSessionRef.current = payload
    setDragNav({ group, key })
    setRemoveDropOver(false)
    setDiyZoneOver(null)
    try {
      if (e && e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', `${group}:${key}`)
      }
    } catch {}
  }

  const liveSwapNav = (group, targetKey) => {
    const sess = dragSessionRef.current
    if (!sess || sess.group !== group || !targetKey || sess.key === targetKey) return false
    const now = Date.now()
    if (sess.lastTargetKey === targetKey && now - sess.lastSwapAt < 160) return true
    const beforeCfg = store.customNavIcons
    reorderCustomNavIcon(group, sess.key, targetKey, fallbackCurrentForDiy, { silent: true })
    sess.lastTargetKey = targetKey
    sess.lastSwapAt = now
    if (store.customNavIcons !== beforeCfg) {
      sess.moved = true
      sess.fromBar = true
    }
    return true
  }

  const bindBarContainerDropProps = () => ({
    onDragOver: e => {
      if (!dragSessionRef.current) return
      e.preventDefault()
      try {
        if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      } catch {}
    },
    onDrop: e => {
      if (!dragSessionRef.current) return
      e.preventDefault()
      clearDragState(true)
    },
  })

  const bindBarDragProps = (group, key, isLocked = false) => ({
    draggable: !isLocked,
    'data-dragging': dragNav && dragNav.group === group && dragNav.key === key ? '1' : undefined,
    onDragStart: isLocked
      ? undefined
      : e => startDragSession(e, group, key, true),
    onDragEnter: e => {
      const payload = parseDragPayload(e)
      if (!payload) return
      e.preventDefault()
      try {
        if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      } catch {}
      if (payload.group === group && payload.key !== key) {
        liveSwapNav(group, key)
      }
    },
    onDragOver: e => {
      const payload = parseDragPayload(e)
      if (!payload) return
      e.preventDefault()
      try {
        if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      } catch {}
      if (payload.group === group && payload.key !== key) {
        liveSwapNav(group, key)
      }
    },
    onDrop: e => {
      const payload = parseDragPayload(e)
      if (!payload) return
      e.preventDefault()
      e.stopPropagation()
      if (payload.group === group && payload.key !== key) {
        liveSwapNav(group, key)
      }
      clearDragState(true)
    },
    onDragEnd: () => clearDragState(true),
  })

  const bindRemoveDropProps = () => ({
    'data-drop-remove': removeDropOver ? '1' : undefined,
    onDragOver: e => {
      const payload = parseDragPayload(e)
      if (!payload || !payload.fromBar) return
      if (payload.group === 'primary' && payload.key === 'chief') return
      e.preventDefault()
      e.stopPropagation()
      try {
        if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      } catch {}
      if (!removeDropOver) setRemoveDropOver(true)
    },
    onDragLeave: e => {
      if (removeDropOver && e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
        setRemoveDropOver(false)
      }
    },
    onDrop: e => {
      const payload = parseDragPayload(e)
      if (!payload || !payload.fromBar) return
      if (payload.group === 'primary' && payload.key === 'chief') return
      e.preventDefault()
      e.stopPropagation()
      const metaList = payload.group === 'tools' ? CUI_TOOL_NAV_META : CUI_PRIMARY_NAV
      const found = metaList.find(m => m.key === payload.key)
      const label = found ? bi(found.zh, found.en) : payload.key
      unpinCustomNavIcon(payload.group, payload.key, fallbackCurrentForDiy, label)
      clearDragState(false)
    },
  })

  const moreModulesPopoverNode = moreModulesOpen
    ? (() => {
        const primaryMetaByKey = new Map(CUI_PRIMARY_NAV.map(n => [n.key, n]))
        const toolMetaByKey = new Map(CUI_TOOL_NAV_META.map(n => [n.key, n]))
        const pinnedPrimaryArr = customNavCfg ? customNavCfg.primary : fallbackCurrentForDiy.primary
        const pinnedToolsArr = customNavCfg ? customNavCfg.tools : fallbackCurrentForDiy.tools
        const pinnedEntries = [
          ...pinnedPrimaryArr.map(k => ({ group: 'primary', item: primaryMetaByKey.get(k) })).filter(e => e.item),
          ...pinnedToolsArr.map(k => ({ group: 'tools', item: toolMetaByKey.get(k) })).filter(e => e.item),
        ]
        const unpinnedEntries = [
          ...CUI_ALL_PRIMARY_NAV_KEYS.filter(k => !pinnedPrimarySet.has(k)).map(k => ({ group: 'primary', item: primaryMetaByKey.get(k) })).filter(e => e.item),
          ...CUI_ALL_TOOL_NAV_KEYS.filter(k => !pinnedToolsSet.has(k)).map(k => ({ group: 'tools', item: toolMetaByKey.get(k) })).filter(e => e.item),
        ]

        const jumpToModule = (item) => {
          setMoreModulesOpen(false)
          clearDragState()
          if (item.key === 'theme') {
            if (view.themeOpen) patch({ themeOpen: false })
            else openThemeStudio()
          } else if (item.key === 'settings') {
            patch({ settingsOpen: !view.settingsOpen, themeOpen: false })
          } else {
            navigateTab(item.key)
          }
        }

        const renderDiyCardRow = ({ group, item }, isPinned) => {
          const isCur = item.key === 'settings'
            ? Boolean(view.settingsOpen)
            : (item.key === 'theme'
                ? Boolean(view.themeOpen)
                : (!view.settingsOpen && !view.themeOpen && curTabKey === item.key))
          const badge = group === 'primary' ? navBadgeCount(item.key) : 0
          const isAnchoredChief = group === 'primary' && item.key === 'chief'
          const itemTitle = bi(item.zh, item.en)
          const itemDesc = group === 'primary'
            ? bi(item.subZh || item.tipZh, item.subEn || item.tipEn)
            : bi(item.descZh, item.descEn)
          const isBeingDragged = Boolean(dragNav && dragNav.group === group && dragNav.key === item.key)
          return h(
            'div',
            {
              key: `${group}:${item.key}`,
              className: 'cui-more-mod-row cui-diy-chip-row',
              draggable: !isAnchoredChief,
              'data-active': isCur ? '1' : '0',
              'data-pinned': isPinned ? '1' : '0',
              'data-mod-key': item.key,
              'data-dragging': isBeingDragged ? '1' : undefined,
              onDragStart: isAnchoredChief
                ? undefined
                : e => startDragSession(e, group, item.key, isPinned),
              onDragOver: isPinned
                ? e => {
                    const payload = parseDragPayload(e)
                    if (!payload) return
                    e.preventDefault()
                    try {
                      if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                    } catch {}
                    if (diyZoneOver !== 'pinned') setDiyZoneOver('pinned')
                    if (payload.group === group && payload.key !== item.key && !isAnchoredChief) {
                      liveSwapNav(group, item.key)
                    }
                  }
                : undefined,
              onDrop: isPinned
                ? e => {
                    const payload = parseDragPayload(e)
                    if (!payload) return
                    if (payload.group === group && payload.key !== item.key) {
                      e.preventDefault()
                      e.stopPropagation()
                      if (!isAnchoredChief) liveSwapNav(group, item.key)
                      clearDragState(true)
                    }
                  }
                : undefined,
              onDragEnd: () => clearDragState(true),
            },
            !isAnchoredChief
              ? h('span', { className: 'cui-diy-drag-handle', 'aria-hidden': 'true', title: bi('按住拖动', 'Drag to move') }, '⋮⋮')
              : h('span', { className: 'cui-diy-drag-handle', 'data-locked': '1', 'aria-hidden': 'true' }, '•'),
            h(
              'button',
              {
                type: 'button',
                className: 'cui-more-mod-main',
                onClick: () => jumpToModule(item),
              },
              h('div', { className: 'cui-more-mod-ico' }, h(Icon, { name: item.icon, size: 13.5 })),
              h(
                'div',
                { className: 'cui-more-mod-txt' },
                h(
                  'div',
                  { className: 'cui-more-mod-name' },
                  h('span', null, itemTitle),
                  badge > 0 ? h('span', { className: 'cui-more-mod-badge' }, badge > 99 ? '99+' : String(badge)) : null,
                ),
                h('div', { className: 'cui-more-mod-desc' }, itemDesc),
              ),
            ),
            h(
              'div',
              { className: 'cui-more-mod-ops' },
              isAnchoredChief
                ? h('span', { className: 'cui-nav-lock-tag' }, bi('常驻', 'Lock'))
                : h('button', {
                    type: 'button',
                    className: 'cui-nav-pin-btn',
                    'data-cui-nav-pin': item.key,
                    'data-pinned': isPinned ? '1' : '0',
                    title: isPinned
                      ? bi(`将「${itemTitle}」从边栏撤回`, `Remove ${itemTitle}`)
                      : bi(`将「${itemTitle}」放到边栏`, `Add ${itemTitle}`),
                    onClick: e => {
                      e.stopPropagation()
                      if (isPinned) unpinCustomNavIcon(group, item.key, fallbackCurrentForDiy, itemTitle)
                      else pinCustomNavIconAt(group, item.key, -1, fallbackCurrentForDiy, itemTitle)
                    },
                  }, isPinned ? '×' : '+'),
            ),
          )
        }

        return h(
          'div',
          {
            className: 'cui-popover cui-more-modules-pop',
            'data-cui-more-modules': '1',
            'data-arch': isTopTabArch ? 'top' : 'rail',
            onClick: e => e.stopPropagation(),
          },
          h(
            'div',
            { className: 'cui-more-mod-hd' },
            h(
              'div',
              null,
              h('div', { className: 'cui-more-mod-title' }, bi('自由 DIY 边栏图标', 'Drag & DIY Sidebar Icons')),
              h('div', { className: 'cui-more-mod-sub' }, bi('按住 ⋮⋮ 拖动可跨区放进/撤出边栏，或直接在边栏上拖动换顺序', 'Drag ⋮⋮ between zones or right on the sidebar to reorder')),
            ),
            renderExperienceSegSwitch('compact'),
          ),
          h(
            'div',
            { className: 'cui-diy-nav-bar' },
            h('span', { className: 'cui-diy-nav-status', 'data-custom': isCustomNav ? '1' : '0' },
              isCustomNav ? bi('✦ 已自定义布局', '✦ Custom Layout') : bi('当前默认布局', 'Default Layout')),
            h(
              'div',
              { className: 'cui-diy-nav-actions' },
              h('button', {
                type: 'button',
                className: 'cui-diy-nav-act-btn',
                'data-cui-nav-preset': 'minimal',
                onClick: () => saveCustomNavIcons(
                  { primary: ['chief', 'tasks', 'missions', 'team'], tools: ['settings'] },
                  { noticeText: '✦ 已套用精简 4 图标布局' },
                ),
              }, bi('精简', 'Min')),
              h('button', {
                type: 'button',
                className: 'cui-diy-nav-act-btn',
                'data-cui-nav-preset': 'all',
                onClick: () => saveCustomNavIcons(
                  { primary: [...CUI_ALL_PRIMARY_NAV_KEYS], tools: [...CUI_ALL_TOOL_NAV_KEYS] },
                  { noticeText: '✦ 已将全部图标放到边栏' },
                ),
              }, bi('全放', 'All')),
              isCustomNav
                ? h('button', {
                    type: 'button',
                    className: 'cui-diy-nav-act-btn',
                    'data-cui-nav-reset': '1',
                    onClick: () => resetCustomNavIcons(),
                  }, bi('恢复默认', 'Reset'))
                : null,
            ),
          ),
          h(
            'div',
            { className: 'cui-more-mod-grid' },
            h(
              'div',
              {
                className: 'cui-diy-drop-zone',
                'data-cui-diy-zone': 'pinned',
                'data-drop-active': diyZoneOver === 'pinned' ? '1' : undefined,
                onDragOver: e => {
                  const payload = parseDragPayload(e)
                  if (!payload) return
                  e.preventDefault()
                  try {
                    if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                  } catch {}
                  if (diyZoneOver !== 'pinned') setDiyZoneOver('pinned')
                },
                onDragLeave: e => {
                  if (diyZoneOver === 'pinned' && e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
                    setDiyZoneOver(null)
                  }
                },
                onDrop: e => {
                  const payload = parseDragPayload(e)
                  if (!payload) return
                  e.preventDefault()
                  const alreadyPinned = payload.group === 'tools'
                    ? pinnedToolsSet.has(payload.key)
                    : pinnedPrimarySet.has(payload.key)
                  if (alreadyPinned) {
                    clearDragState(true)
                    return
                  }
                  const metaList = payload.group === 'tools' ? CUI_TOOL_NAV_META : CUI_PRIMARY_NAV
                  const found = metaList.find(m => m.key === payload.key)
                  const label = found ? bi(found.zh, found.en) : payload.key
                  pinCustomNavIconAt(payload.group, payload.key, -1, fallbackCurrentForDiy, label)
                  clearDragState(false)
                },
              },
              h('div', { className: 'cui-more-mod-sec' }, `📌 ${bi('已在边栏（按住拖动换顺序 · 点 × 撤出）', 'Pinned in Bar (Drag to reorder)')}`),
              pinnedEntries.map(ent => renderDiyCardRow(ent, true)),
            ),
            h(
              'div',
              {
                className: 'cui-diy-drop-zone',
                'data-cui-diy-zone': 'unpinned',
                'data-drop-active': diyZoneOver === 'unpinned' ? '1' : undefined,
                onDragOver: e => {
                  const payload = parseDragPayload(e)
                  if (!payload || (payload.group === 'primary' && payload.key === 'chief')) return
                  e.preventDefault()
                  try {
                    if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                  } catch {}
                  if (diyZoneOver !== 'unpinned') setDiyZoneOver('unpinned')
                },
                onDragLeave: e => {
                  if (diyZoneOver === 'unpinned' && e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
                    setDiyZoneOver(null)
                  }
                },
                onDrop: e => {
                  const payload = parseDragPayload(e)
                  if (!payload || (payload.group === 'primary' && payload.key === 'chief')) return
                  e.preventDefault()
                  const isCurPinned = payload.group === 'tools'
                    ? pinnedToolsSet.has(payload.key)
                    : pinnedPrimarySet.has(payload.key)
                  if (!isCurPinned) {
                    clearDragState(false)
                    return
                  }
                  const metaList = payload.group === 'tools' ? CUI_TOOL_NAV_META : CUI_PRIMARY_NAV
                  const found = metaList.find(m => m.key === payload.key)
                  const label = found ? bi(found.zh, found.en) : payload.key
                  unpinCustomNavIcon(payload.group, payload.key, fallbackCurrentForDiy, label)
                  clearDragState(false)
                },
              },
              h('div', { className: 'cui-more-mod-sec' }, `📦 ${bi('更多功能（按住拖到上方放边栏，或点 + / 点名称打开）', 'Available Modules (Drag up to pin or click)')}`),
              unpinnedEntries.length > 0
                ? unpinnedEntries.map(ent => renderDiyCardRow(ent, false))
                : h('div', { className: 'cui-diy-empty-tip' }, bi('所有功能图标都已放到边栏啦！按住任意图标拖下来可撤出。', 'All icons pinned! Drag any down here to unpin.')),
            ),
          ),
        )
      })()
    : null

  const renderUsagePopover = (bottomPos = false) => (usageOpen
    ? h(
        'div',
        {
          className: 'cui-usage-popover',
          'data-pos': bottomPos ? 'bottom' : 'top',
          onClick: e => e.stopPropagation(),
        },
        h(
          'div',
          { className: 'cui-mode-pop-mute' },
          h(
            'div',
            { className: 'cui-mode-pop-mute-info' },
            h('span', { className: 'cui-mode-pop-mute-title' }, bi('本对话状态', 'This Chat')),
            h(
              'span',
              { className: 'cui-mode-pop-mute-sub' },
              isChiefMuted
                ? bi('本对话未启用助手和拦截', 'Chief and its checks are off')
                : bi('停用后，本对话不再拦截', 'Disabling also stops checks here'),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'cui-btn',
              'data-cui-session-mute-btn': '1',
              'data-tone': isChiefMuted ? 'primary' : undefined,
              onClick: handleSessionMuteToggle,
            },
            isChiefMuted ? bi('启用助手', 'Enable') : bi('停用助手', 'Disable Chief'),
          ),
        ),
        !isSimpleMode
          ? h(
              React.Fragment,
              null,
              h('div', { className: 'cui-mode-pop-hd' },
                h('span', null, bi('工作模式', 'Work Mode')),
                h('span', { className: 'cui-mode-pop-scope' }, bi('当前窗口', 'This Chat'))),
              h(
                'div',
                { className: 'cui-mode-pop-list' },
                CUI_RUNMODE_CARDS.map(opt => {
                  const isCur = !isChiefMuted && curRunMode === opt.key
                  return h(
                    'button',
                    {
                      key: opt.key,
                      type: 'button',
                      className: 'cui-mode-opt',
                      'data-cui-runmode-opt': opt.key,
                      'data-active': isCur ? '1' : '0',
                      onClick: () => {
                        setUsageOpen(false)
                        if (opt.key === 'managed' && curRunMode !== 'managed') {
                          patch({ autoPilotConfirmOpen: true, secPaceMenuOpen: false })
                          return
                        }
                        patch({ secPaceMenuOpen: false })
                        void updateSecConfig({
                          sessionEnabled: true,
                          runMode: opt.key,
                          ...(opt.key === 'off' ? { paceMode: 'manual', autoPilot: false } : { paceMode: 'smart' }),
                        })
                      },
                    },
                    h('div', { className: 'cui-mode-opt-top' },
                      h('span', null, bi(opt.titleZh, opt.titleEn)),
                      isCur ? h('span', { className: 'cui-mode-opt-tag' }, bi('当前', 'Active')) : null),
                    h('div', { className: 'cui-mode-opt-desc' }, bi(opt.descZh, opt.descEn)),
                  )
                }),
              ),
            )
          : null,
        h('div', { className: 'cui-pop-sep' }),
        h(
          'div',
          { className: 'cui-usage-section' },
          h('div', { className: 'cui-usage-pop-hd' },
            h('span', null, isSimpleMode ? bi('本对话概览', 'Chat Overview') : bi('工作台概览 & 用量', 'Workbench & Usage')),
            h('span', { className: 'cui-usage-pop-tok' }, `${ledger.totalCalls || 0} ${bi('次', 'x')} · ${Math.round((Number(ledger.totalTokens) || 0) / 1000)}K`)),
          h(
            'div',
            { className: 'cui-usage-grid' },
            h('button', {
              type: 'button',
              className: 'cui-usage-cell',
              'data-cui-tip-title': bi('待办任务（当前进度）', 'Open & Total Tasks'),
              'data-cui-tip': bi('任务板进度（未完成 / 总数），点此切到「任务」页。', 'Progress of the task board (open / total). Click to jump to the Tasks tab.'),
              onClick: () => { setUsageOpen(false); navigateTab('tasks') },
            },
            h('span', null, bi('待办任务', 'Tasks')),
            h('b', null, `${openCount} / ${tasks.length}`)),
            !isSimpleMode
              ? h('button', {
                  type: 'button',
                  className: 'cui-usage-cell',
                  'data-cui-tip-title': bi('认知桌面（在读资料）', 'Cognitive Desk'),
                  'data-cui-tip': bi('当前置顶桌面的共享资料数（上限 6 份），点此切到「资料」页调整。', 'Pinned playbooks shared live with @lead (up to 6). Click to open Docs.'),
                  onClick: () => { setUsageOpen(false); navigateTab('archive') },
                },
                h('span', null, bi('认知桌面', 'Desk')),
                h('b', null, `${archiveBadge}/${deskCap}`))
              : null,
            !isSimpleMode
              ? h('button', {
                  type: 'button',
                  className: 'cui-usage-cell',
                  'data-cui-tip-title': bi('私密记忆（外接连接器）', 'Private Memory Connectors'),
                  'data-cui-tip': bi('助手独立记忆与外接连接器状态（0 字节隔离），点此去「记忆」页管理。', 'Status of Chief private memory & connectors (0-byte isolated). Click to open Memory.'),
                  onClick: () => { setUsageOpen(false); navigateTab('extmem') },
                },
                h('span', null, bi('私密记忆', 'Memory')),
                h('b', null, extMemBadge ? bi('就绪', 'ON') : bi('待机', 'Idle')))
              : null,
            h('button', {
              type: 'button',
              className: 'cui-usage-cell',
              'data-cui-tip-title': bi('费用账本（本对话用量）', 'Usage & Budget Ledger'),
              'data-cui-tip': bi('助手本对话累计 Token（不含主模型），点此调上限。', 'Cumulative Chief LLM tokens in this chat (excludes main chat). Click to open Settings.'),
              onClick: () => { setUsageOpen(false); patch({ settingsOpen: true, settingsSubTab: 'safety', themeOpen: false }) },
            },
            h('span', null, isSimpleMode ? bi('本局用量', 'Usage') : bi('费用账本', 'Budget')),
            h('b', null, `${Math.round((Number(ledger.totalTokens) || 0) / 1000)}K`)),
          ),
          h('div', {
            className: 'cui-usage-advisor-row',
            'data-cui-advisor-usage': '1',
            'data-tone': advTone,
          },
          h('button', {
            type: 'button',
            style: {
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              font: 'inherit',
              padding: 0,
              cursor: 'pointer',
              textAlign: 'left',
            },
            'data-cui-tip-title': bi('🩺 顾问把关（独立只读顾问）', '🩺 Advisor Review (Read-Only)'),
            'data-cui-tip-meta': bi('四档权限通用', 'All Tiers L0–L3'),
            'data-cui-tip': bi('主对话遇关键节点向独立只读顾问请求第二意见，L0–L3 通用，不改代码。', 'Main chat asks a read-only advisor model for a second opinion at key points (all tiers L0–L3).'),
            onClick: () => {
              setUsageOpen(false)
              if (meta.advisorEnabled === false) patch({ settingsOpen: true, settingsSubTab: 'safety', themeOpen: false })
              else navigateTab('chief')
            },
          },
          h('span', null, `🩺 ${bi('顾问把关', 'Advisor Consults')}`),
          h('b', { className: 'cui-usage-advisor-val' }, advSummary)),
          (meta.advisorEnabled !== false && meta.advisorDisabled !== true && !advAct)
            ? h('button', {
                type: 'button',
                className: 'dnb-ghost-btn',
                style: { flexShrink: 0, fontSize: 10.5, padding: '2px 7px', marginLeft: 6 },
                'data-cui-usage-advisor-trigger': '1',
                'data-cui-tip': bi('立即让独立只读顾问给当前工作把关一次', 'Trigger an immediate read-only advisor review now'),
                onClick: e => {
                  e.stopPropagation()
                  setUsageOpen(false)
                  navigateTab('chief')
                  void triggerAdvisorConsultApi({ stage: 'general' })
                },
              }, bi('立即把关', 'Review'))
            : null),
          !isSimpleMode
            ? h('div', { className: 'cui-usage-buckets' },
                h('span', {
                  className: 'cui-usage-bucket-item',
                  'data-cui-usage-bucket': 'chat',
                  'data-cui-tip-title': bi('对话次数', 'Chat Calls'),
                  'data-cui-tip-meta': bi('人工交互', 'Direct'),
                  'data-cui-tip': bi('你在侧栏提问、下指令或语音聊天的调用次数。', 'Model calls triggered when you directly ask or voice-chat with Chief.'),
                }, `${bi('对话', 'Chat')} ${(ledgerBuckets.chat && ledgerBuckets.chat.calls) || 0}`),
                h('span', { 'aria-hidden': 'true' }, '·'),
                h('span', {
                  className: 'cui-usage-bucket-item',
                  'data-cui-usage-bucket': 'review',
                  'data-cui-tip-title': bi('后台巡检次数', 'Background Review Calls'),
                  'data-cui-tip-meta': bi('巡检 / 托管', 'Patrol / Managed'),
                  'data-cui-tip': bi('后台自动复盘、排障核验与督导的调用次数（手动模式为 0）。', 'Background review calls for progress, errors & guardrails (0 in Manual mode).'),
                }, `${bi('巡检', 'Review')} ${(ledgerBuckets.review && ledgerBuckets.review.calls) || 0}`),
                h('span', { 'aria-hidden': 'true' }, '·'),
                h('span', {
                  className: 'cui-usage-bucket-item',
                  'data-cui-usage-bucket': 'dream',
                  'data-cui-tip-title': bi('梦境漫游（空闲整理）', 'Dream Roam (Idle Tidying)'),
                  'data-cui-tip-meta': bi('托管空闲整理', 'Idle Consolidation'),
                  'data-cui-tip': bi('托管空闲时后台把语音手记与工程结论整理进记忆或资料的次数。', 'Idle-time consolidation in Managed mode into Memory & Wiki docs.'),
                }, `${bi('梦境', 'Dream')} ${(ledgerBuckets.dream && ledgerBuckets.dream.calls) || 0}`),
              )
            : null,
          !isSimpleMode
            ? h('button', {
                type: 'button',
                className: 'cui-posture-mode-link',
                'data-cui-usage-exp-btn': '1',
                onClick: () => {
                  setUsageOpen(false)
                  saveUiExperienceMode('simple')
                },
              }, bi('✨ 想简化界面？切回精简视图 →', '✨ Simplify controls? Switch back to Simple View →'))
            : null,
        ),
      )
    : null)

  const stageNode = showVoiceStage
    ? h('div', { className: 'cui-stage', style: { padding: 0, display: 'flex', flexDirection: 'column' } }, voiceStageNode)
    : h(
        'div',
        { className: 'cui-stage' },
        h(ChiefErrorBoundary, { key: (view.tab || 'chief') + ':' + (view.sessionId || 'none') }, bodyNode),
      )

  const toolMetaByKeyMap = new Map(CUI_TOOL_NAV_META.map(t => [t.key, t]))

  const renderToolIconBtn = (toolKey, btnClass, iconSize, withZenGlide = false, horizontal = false) => {
    const spec = toolMetaByKeyMap.get(toolKey)
    if (!spec) return null
    const isCur = spec.key === 'settings'
      ? Boolean(view.settingsOpen)
      : (spec.key === 'theme'
          ? Boolean(view.themeOpen)
          : (!view.settingsOpen && !view.themeOpen && curTabKey === spec.key))
    return h(
      'button',
      {
        key: spec.key,
        type: 'button',
        className: btnClass,
        ...(spec.kind === 'tab' ? { 'data-tab': spec.key } : {}),
        ...(spec.key === 'theme' || spec.key === 'settings' ? { 'data-tool-key': spec.key } : {}),
        'data-active': isCur ? '1' : '0',
        'aria-label': bi(spec.zh, spec.en),
        'data-cui-tip-title': bi(spec.tipTitleZh, spec.tipTitleEn),
        ...(spec.tipMetaZh ? { 'data-cui-tip-meta': bi(spec.tipMetaZh, spec.tipMetaEn) } : {}),
        'data-cui-tip': bi(spec.tipZh, spec.tipEn) + ' · ' + bi('按住拖动换序', 'Drag to reorder'),
        ...bindBarDragProps('tools', spec.key, false),
        onClick: () => {
          if (Date.now() < justDraggedUntilRef.current) return
          if (spec.key === 'settings') patch({ settingsOpen: !view.settingsOpen, themeOpen: false })
          else if (spec.key === 'theme') {
            if (view.themeOpen) patch({ themeOpen: false })
            else openThemeStudio()
          } else navigateTab(spec.key)
        },
      },
      withZenGlide && isCur ? h('span', { className: 'cui-prm-glide', 'aria-hidden': 'true' }) : null,
      h(Icon, { name: spec.icon, size: iconSize }),
    )
  }

  const showMoreModulesBtn = !isSimpleMode || isCustomNav

  const renderLeftRail = (withZenGlide = false) => h(
    'aside',
    {
      className: withZenGlide ? 'cui-rail cui-prm-rail' : 'cui-rail',
      'aria-label': bi('主导航', 'Navigation'),
      ...bindBarContainerDropProps(),
    },
    visiblePrimaryNav.map(nav => {
      const isCur = !view.settingsOpen && !view.themeOpen && curTabKey === nav.key
      const cnt = navBadgeCount(nav.key)
      const memOff = nav.key === 'extmem' && !extMemBadge
      const isLocked = nav.key === 'chief'
      return h(
        'button',
        {
          key: nav.key,
          type: 'button',
          className: withZenGlide ? 'cui-rail-btn cui-prm-rail-btn' : 'cui-rail-btn',
          'data-tab': nav.key,
          'data-active': isCur ? '1' : '0',
          ...(memOff ? { 'data-mem-off': '1' } : {}),
          'aria-label': `${bi(nav.zh, nav.en)} ${bi(nav.subZh, nav.subEn)}`,
          'data-cui-tip-title': bi(nav.tipTitleZh, nav.tipTitleEn),
          'data-cui-tip-meta': bi(nav.tipMetaZh, nav.tipMetaEn),
          'data-cui-tip': isLocked
            ? bi(nav.tipZh, nav.tipEn)
            : `${bi(nav.tipZh, nav.tipEn)} · ${bi('按住拖动换序，或拖到 ⊞ 收起', 'Drag to reorder, or drop on ⊞ to remove')}`,
          ...bindBarDragProps('primary', nav.key, isLocked),
          onClick: () => {
            if (Date.now() < justDraggedUntilRef.current) return
            navigateTab(nav.key)
          },
        },
        withZenGlide && isCur ? h('span', { className: 'cui-prm-glide', 'aria-hidden': 'true' }) : null,
        h(Icon, { name: nav.icon, size: 15.5 }),
        cnt > 0 ? h('span', { className: 'cui-rail-cnt' }, cnt > 99 ? '99+' : String(cnt)) : null,
      )
    }),
    renderChiefChildSlot(renderSlot, `${childSlotPrefix}.tabs`, { view, meta, activeTab: curTabKey, navigateTab }),
    h('div', { className: 'cui-rail-spacer' }),
    h('div', { className: 'cui-rail-div' }),
    visibleToolKeys.map(toolKey => renderToolIconBtn(
      toolKey,
      withZenGlide ? 'cui-rail-btn cui-prm-rail-btn' : 'cui-rail-btn',
      15,
      withZenGlide,
      false,
    )),
    showMoreModulesBtn
      ? h(
          'button',
          {
            type: 'button',
            className: withZenGlide ? 'cui-rail-btn cui-prm-rail-btn' : 'cui-rail-btn',
            'data-cui-more-modules-btn': '1',
            'data-active': moreModulesOpen ? '1' : '0',
            'aria-label': bi('更多功能与边栏 DIY', 'All Modules & Sidebar DIY'),
            'data-cui-tip-title': bi('更多功能 & 拖拽 DIY 边栏', 'Modules & Drag DIY'),
            'data-cui-tip-meta': bi('拖动放/撤/换序', 'Drag Pin / Order'),
            'data-cui-tip': bi('点击打开双区拖拽面板；也可直接把边栏图标拖到此处收起。', 'Open drag-and-drop DIY drawer, or drop an icon here to unpin.'),
            ...bindRemoveDropProps(),
            onClick: e => {
              if (e && e.stopPropagation) e.stopPropagation()
              setMoreOpen(false)
              setUsageOpen(false)
              setMoreModulesOpen(v => !v)
            },
          },
          withZenGlide && moreModulesOpen ? h('span', { className: 'cui-prm-glide', 'aria-hidden': 'true' }) : null,
          renderMoreGridSvg(15),
        )
      : null,
  )

  const renderTopToolIcons = (btnClass, iconSize = 13.5) => h(
    React.Fragment,
    null,
    visibleToolKeys.map(toolKey => renderToolIconBtn(toolKey, btnClass, iconSize, false, true)),
    showMoreModulesBtn
      ? h('button', {
          type: 'button',
          className: btnClass,
          'data-cui-more-modules-btn': '1',
          'data-active': moreModulesOpen ? '1' : '0',
          'aria-label': bi('更多功能与导航 DIY', 'More Modules & Nav DIY'),
          'data-cui-tip-title': bi('更多功能 & 拖拽 DIY 导航', 'Modules & Drag DIY'),
          'data-cui-tip': bi('打开双区拖拽面板自由挑选并排序图标，或把图标拖到此处收起。', 'Open drag-and-drop DIY drawer, or drop an icon here to unpin.'),
          ...bindRemoveDropProps(),
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            setMoreOpen(false)
            setUsageOpen(false)
            setMoreModulesOpen(v => !v)
          },
        }, renderMoreGridSvg(iconSize))
      : null,
  )

  /* ==========================================================================
   * SHELL ARCHITECTURE B: Warm Paper (温润纸感 — 无左侧轨 + 双层书页顶栏 + 悬浮纸卡)
   * ======================================================================== */
  if (v3Theme === 'linen') {
    return h(
      React.Fragment,
      null,
      h(
        'div',
        {
          className: 'cui-root cui-ed-shell',
          'data-cui-theme': v3Theme,
          ...(activeRailSub ? { 'data-rail-sub': activeRailSub } : {}),
        },
        h(
          'header',
          { className: 'cui-ed-header', onClick: e => e.stopPropagation() },
          h(
            'div',
            { className: 'cui-ed-header-top' },
            h(
              'div',
              { className: 'cui-topbar-left' },
              renderBrandIdentity('cui-ed-title'),
            ),
            h(
              'div',
              { className: 'cui-topbar-right' },
              headerUtilityBtns('cui-ed-icon-btn'),
            ),
            morePopoverNode,
            moreModulesPopoverNode,
            renderUsagePopover(false),
            h(ModelPickerPopover, { view }),
          ),
          h(
            'nav',
            {
              className: 'cui-ed-nav-tabs',
              'aria-label': bi('书页导航', 'Sections'),
              ...bindBarContainerDropProps(),
            },
            visiblePrimaryNav.map(nav => {
              const isCur = !view.settingsOpen && !view.themeOpen && curTabKey === nav.key
              const cnt = navBadgeCount(nav.key)
              const memOff = nav.key === 'extmem' && !extMemBadge
              return h(
                'button',
                {
                  key: nav.key,
                  type: 'button',
                  className: 'cui-ed-tab',
                  'data-tab': nav.key,
                  'data-active': isCur ? '1' : '0',
                  ...(memOff ? { 'data-mem-off': '1' } : {}),
                  'data-cui-tip-title': bi(nav.tipTitleZh, nav.tipTitleEn),
                  'data-cui-tip-meta': bi(nav.tipMetaZh, nav.tipMetaEn),
                  'data-cui-tip': bi(nav.tipZh, nav.tipEn),
                  ...bindBarDragProps('primary', nav.key, nav.key === 'chief'),
                  onClick: () => {
                    if (Date.now() < justDraggedUntilRef.current) return
                    navigateTab(nav.key)
                  },
                },
                h('span', null, bi(nav.zh, nav.en)),
                cnt > 0 ? h('span', { className: 'cui-ed-tab-cnt' }, cnt > 99 ? '99+' : String(cnt)) : null,
              )
            }),
            renderChiefChildSlot(renderSlot, `${childSlotPrefix}.tabs`, { view, meta, activeTab: curTabKey, navigateTab }),
            h('div', { className: 'cui-ed-nav-tools', ...bindBarContainerDropProps() }, renderTopToolIcons('cui-ed-icon-btn', 13.5)),
          ),
        ),
        bannersNode,
        stageNode,
      ),
      showFullComposer
        ? h('div', { className: 'cui-ed-composer-shell' }, h(ChiefComposerBar, { view, barRef: secBarRef, board, usageOpen }))
        : h(
            React.Fragment,
            null,
            collapsedBlockerDock,
            h(
              'div',
              { ref: secBarRef, className: 'cui-ed-composer-wrap' },
              h(
                'div',
                { className: 'cui-ed-composer-card' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'cui-ed-composer-prompt',
                    onClick: () => setComposerExpanded(true),
                  },
                  h(Icon, { name: 'plus', size: 13.5, style: { color: 'var(--cui-faint)' } }),
                  h('span', null, bi('给当前对话助手发消息…', 'Message Chief for this chat…')),
                ),
                h(
                  'div',
                  { className: 'cui-ed-composer-actions' },
                  h('button', {
                    type: 'button',
                    className: 'cui-ed-icon-btn',
                    'aria-label': bi('语音模式 (Alt+V)', 'Voice Mode (Alt+V)'),
                    'data-cui-tip': bi('打开语音面聊模式 (Alt+V)', 'Open Voice Mode (Alt+V)'),
                    onClick: () => {
                      if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
                      else patch({ voiceModeActive: true, voiceStageMinimized: false })
                    },
                  }, h(Icon, { name: 'mic', size: 13.5 })),
                  h('button', {
                    type: 'button',
                    className: 'cui-ed-send-circle',
                    'aria-label': bi('展开对话输入', 'Open Composer'),
                    'data-cui-tip': bi('展开完整输入框，支持 @指定目标与快捷指令', 'Expand full composer'),
                    onClick: () => setComposerExpanded(true),
                  }, '↑'),
                ),
              ),
            ),
          ),
      renderPatOverlay(),
    h(CuiTooltipLayer, null),
    )
  }

  /* ==========================================================================
   * SHELL ARCHITECTURE C: Frosted Mist (晨雾琉璃 — 悬浮云母三岛 + 24px 胶囊)
   * ======================================================================== */
  if (v3Theme === 'glass') {
    return h(
      React.Fragment,
      null,
      h(
        'div',
        {
          className: 'cui-root cui-cdx-shell',
          'data-cui-theme': v3Theme,
          ...(activeRailSub ? { 'data-rail-sub': activeRailSub } : {}),
        },
        renderLeftRail(false),
        h(
          'div',
          { className: 'cui-cdx-col' },
          h(
            'header',
            { className: 'cui-topbar cui-cdx-float-bar', onClick: e => e.stopPropagation() },
            h(
              'div',
              { className: 'cui-topbar-left' },
              renderBrandIdentity('cui-topbar-title'),
            ),
            h(
              'div',
              { className: 'cui-topbar-right' },
              headerUtilityBtns('cui-sq-btn'),
            ),
            morePopoverNode,
            moreModulesPopoverNode,
            renderUsagePopover(false),
            h(ModelPickerPopover, { view }),
          ),
          h(
            'div',
            { className: 'cui-main cui-cdx-float-stage' },
            bannersNode,
            stageNode,
          ),
        ),
      ),
      showFullComposer
        ? h(ChiefComposerBar, { view, barRef: secBarRef, board, usageOpen })
        : h(
            React.Fragment,
            null,
            collapsedBlockerDock,
            h(
              'div',
              { ref: secBarRef, className: 'cui-cdx-composer-dock' },
              h(
                'div',
                { className: 'cui-cdx-composer-pill' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'cui-cdx-composer-prompt',
                    onClick: () => setComposerExpanded(true),
                  },
                  h(Icon, { name: 'sparkles', size: 12.5, style: { color: 'var(--cui-accent)' } }),
                  h('span', null, bi('向助手发送指令…', 'Message Chief…')),
                ),
                h('button', {
                  type: 'button',
                  className: 'cui-sq-btn',
                  title: bi('语音模式 (Alt+V)', 'Voice Mode (Alt+V)'),
                  onClick: () => {
                    if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
                    else patch({ voiceModeActive: true, voiceStageMinimized: false })
                  },
                }, h(Icon, { name: 'mic', size: 13 })),
                h('button', {
                  type: 'button',
                  className: 'cui-cdx-send-circle',
                  title: bi('展开对话输入', 'Open Composer'),
                  onClick: () => setComposerExpanded(true),
                }, '↑'),
              ),
            ),
          ),
      renderPatOverlay(),
    h(CuiTooltipLayer, null),
    )
  }

  /* ==========================================================================
   * SHELL ARCHITECTURE D: Starlight (星夜幻想 — 52px 禅意晶石轨 + 四色折射 + 24px 光谱底栏)
   * ======================================================================== */
  if (v3Theme === 'prism') {
    return h(
      React.Fragment,
      null,
      h(
        'div',
        {
          className: 'cui-root cui-prm-shell',
          'data-cui-theme': v3Theme,
          ...(activeRailSub ? { 'data-rail-sub': activeRailSub } : {}),
        },
        h(
          'div',
          { className: 'cui-prm-workspace' },
          renderLeftRail(true),
          h(
            'div',
            { className: 'cui-main cui-prm-main' },
            h(
              'header',
              { className: 'cui-topbar cui-prm-topbar', onClick: e => e.stopPropagation() },
              h(
                'div',
                { className: 'cui-topbar-left' },
                renderBrandIdentity('cui-topbar-title'),
              ),
              h(
                'div',
                { className: 'cui-topbar-right' },
                headerUtilityBtns('cui-sq-btn'),
              ),
              morePopoverNode,
              moreModulesPopoverNode,
              renderUsagePopover(false),
              h(ModelPickerPopover, { view }),
            ),
            bannersNode,
            stageNode,
            showFullComposer
              ? h('div', { className: 'cui-prm-rim cui-prm-composer-wrap' }, h(ChiefComposerBar, { view, barRef: secBarRef, board, usageOpen }))
              : h(
                  React.Fragment,
                  null,
                  collapsedBlockerDock,
                  h(
                    'div',
                    { ref: secBarRef, className: 'cui-prm-slim-wrap' },
                    h(
                      'div',
                      { className: 'cui-prm-rim cui-prm-slim-box' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'cui-prm-slim-prompt',
                          onClick: () => setComposerExpanded(true),
                        },
                        h(Icon, { name: 'sparkles', size: 12, style: { color: 'var(--cui-accent-hi)' } }),
                        h('span', null, bi('向助手提问…', 'Ask Chief…')),
                      ),
                      h('button', {
                        type: 'button',
                        className: 'cui-sq-btn',
                        style: { width: 26, height: 26 },
                        title: bi('语音模式 (Alt+V)', 'Voice Mode (Alt+V)'),
                        onClick: () => {
                          if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
                          else patch({ voiceModeActive: true, voiceStageMinimized: false })
                        },
                      }, h(Icon, { name: 'mic', size: 12.5 })),
                      h('button', {
                        type: 'button',
                        className: 'cui-sq-btn',
                        style: { width: 26, height: 26 },
                        'aria-label': bi('展开对话输入', 'Open Composer'),
                        'data-cui-tip': bi('展开完整输入框，支持 @指定目标与快捷指令', 'Expand full composer'),
                        onClick: () => setComposerExpanded(true),
                      }, '↑'),
                    ),
                  ),
                ),
          ),
        ),
        h(
          'footer',
          { className: 'cui-prm-statusbar' },
          h(
            'div',
            { className: 'cui-prm-status-left' },
            h('span', { className: 'cui-prm-dots', 'aria-hidden': 'true' },
              h('span', { style: { background: '#4C8DF6' } }),
              h('span', { style: { background: '#9B72CB' } }),
              h('span', { style: { background: '#D96570' } }),
              h('span', { style: { background: '#F2B84B' } })),
            h('span', { className: 'cui-prm-status-page' }, activeTitle),
            h('span', { className: 'cui-prm-status-sep', 'aria-hidden': 'true' }, '·'),
            h(
              'button',
              {
                type: 'button',
                className: 'cui-prm-status-btn',
                title: bi('切换助手模型与思考档位', 'Switch Chief model & effort'),
                onClick: e => {
                  e.stopPropagation()
                  setMoreOpen(false)
                  setUsageOpen(false)
                  const nextOpen = !view.secModelMenuOpen
                  patch({ secModelMenuOpen: nextOpen, secPaceMenuOpen: false, secPermMenuOpen: false })
                  if (nextOpen) void loadChiefModels(true)
                },
              },
              `${modelShort} / ${effBadge}`,
            ),
          ),
          h(
            'div',
            { className: 'cui-prm-status-right' },
            h(
              'button',
              {
                type: 'button',
                className: 'cui-prm-status-state',
                'data-state': mutePillState,
                title: bi('切换本对话助手状态、后台模式或查看用量', 'Toggle chat mute, run mode or inspect usage'),
                onClick: e => {
                  e.stopPropagation()
                  setMoreOpen(false)
                  setUsageOpen(v => !v)
                },
              },
              h('span', { className: 'cui-prm-status-dot', 'aria-hidden': 'true' }),
              h('span', null, mutePillLabel),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'cui-prm-status-btn',
                title: bi('查看 Token 用量与账本详情', 'Inspect token usage & ledger'),
                onClick: e => {
                  e.stopPropagation()
                  setMoreOpen(false)
                  setUsageOpen(v => !v)
                },
              },
              `${ledger.totalCalls || 0}x · ${Math.round((Number(ledger.totalTokens) || 0) / 1000)}K`,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'cui-prm-kbd',
                style: { cursor: 'pointer', background: 'transparent', border: 'none' },
                'data-cui-tip-title': bi('语音对话快捷键', 'Voice Mode Shortcut'),
                'data-cui-tip': bi('点击切换语音界面（快捷键 Alt+V）', 'Click to toggle voice mode (Alt+V)'),
                onClick: toggleVoiceAction,
              },
              'ALT+V',
            ),
          ),
        ),
      ),
      renderPatOverlay(),
    h(CuiTooltipLayer, null),
    )
  }

  /* ==========================================================================
   * SHELL ARCHITECTURE E: Class Theme (Class 主题 — 无左侧轨 + 顶部分段胶囊 + 零纹理)
   * ======================================================================== */
  if (v3Theme === 'class') {
    return h(
      React.Fragment,
      null,
      h(
        'div',
        {
          className: 'cui-root cui-cls-shell',
          'data-cui-theme': v3Theme,
          ...(activeRailSub ? { 'data-rail-sub': activeRailSub } : {}),
        },
        h(
          'header',
          { className: 'cui-cls-header', onClick: e => e.stopPropagation() },
          h(
            'div',
            { className: 'cui-cls-header-top' },
            h(
              'div',
              { className: 'cui-topbar-left' },
              renderBrandIdentity('cui-cls-title'),
            ),
            h(
              'div',
              { className: 'cui-topbar-right' },
              headerUtilityBtns('cui-cls-icon-btn'),
            ),
            morePopoverNode,
            moreModulesPopoverNode,
            renderUsagePopover(false),
            h(ModelPickerPopover, { view }),
          ),
          h(
            'div',
            { className: 'cui-cls-nav-row' },
            h(
              'nav',
              {
                className: 'cui-cls-seg-tabs',
                'aria-label': bi('分段导航', 'Segmented Navigation'),
                ...bindBarContainerDropProps(),
              },
              visiblePrimaryNav.map(nav => {
                const isCur = !view.settingsOpen && !view.themeOpen && curTabKey === nav.key
                const cnt = navBadgeCount(nav.key)
                const memOff = nav.key === 'extmem' && !extMemBadge
                return h(
                  'button',
                  {
                    key: nav.key,
                    type: 'button',
                    className: 'cui-cls-seg-tab',
                    'data-tab': nav.key,
                    'data-active': isCur ? '1' : '0',
                    ...(memOff ? { 'data-mem-off': '1' } : {}),
                    'data-cui-tip-title': bi(nav.tipTitleZh, nav.tipTitleEn),
                    'data-cui-tip-meta': bi(nav.tipMetaZh, nav.tipMetaEn),
                    'data-cui-tip': bi(nav.tipZh, nav.tipEn),
                    ...bindBarDragProps('primary', nav.key, nav.key === 'chief'),
                    onClick: () => {
                      if (Date.now() < justDraggedUntilRef.current) return
                      navigateTab(nav.key)
                    },
                  },
                  h('span', null, bi(nav.zh, nav.en)),
                  cnt > 0 ? h('span', { className: 'cui-cls-seg-cnt' }, cnt > 99 ? '99+' : String(cnt)) : null,
                )
              }),
              renderChiefChildSlot(renderSlot, `${childSlotPrefix}.tabs`, { view, meta, activeTab: curTabKey, navigateTab }),
            ),
            h('div', { className: 'cui-cls-nav-tools', ...bindBarContainerDropProps() }, renderTopToolIcons('cui-cls-icon-btn', 13.5)),
          ),
        ),
        bannersNode,
        stageNode,
      ),
      showFullComposer
        ? h('div', { className: 'cui-cls-composer-shell' }, h(ChiefComposerBar, { view, barRef: secBarRef, board, usageOpen }))
        : h(
            React.Fragment,
            null,
            collapsedBlockerDock,
            h(
              'div',
              { ref: secBarRef, className: 'cui-cls-composer-bar' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'cui-cls-composer-prompt',
                  onClick: () => setComposerExpanded(true),
                },
                h(Icon, { name: 'sparkles', size: 12.5, style: { color: 'var(--cui-accent)' } }),
                h('span', null, bi('向当前对话助手发消息…', 'Message Chief for this chat…')),
              ),
              h('button', {
                type: 'button',
                className: 'cui-cls-icon-btn',
                'aria-label': bi('语音模式 (Alt+V)', 'Voice Mode (Alt+V)'),
                'data-cui-tip': bi('打开语音面聊模式 (Alt+V)', 'Open Voice Mode (Alt+V)'),
                onClick: () => {
                  if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
                  else patch({ voiceModeActive: true, voiceStageMinimized: false })
                },
              }, h(Icon, { name: 'mic', size: 13 })),
              h('button', {
                type: 'button',
                className: 'cui-cls-send-btn',
                'aria-label': bi('展开对话输入', 'Open Composer'),
                'data-cui-tip': bi('展开完整输入框，支持 @指定目标与快捷指令', 'Expand full composer'),
                onClick: () => setComposerExpanded(true),
              }, bi('发送', 'Send')),
            ),
          ),
      renderPatOverlay(),
    h(CuiTooltipLayer, null),
    )
  }

  /* ==========================================================================
   * SHELL ARCHITECTURE A: Classic Clean & Custom DIY (原生简约 — 44px 停靠左轨)
   * ======================================================================== */
  return h(
    React.Fragment,
    null,
    h(
      'div',
      {
        className: 'cui-root',
        'data-cui-theme': v3Theme,
        ...(activeRailSub ? { 'data-rail-sub': activeRailSub } : {}),
      },
      renderLeftRail(false),
      h(
        'div',
        { className: 'cui-main' },
        h(
          'header',
          { className: 'cui-topbar', onClick: e => e.stopPropagation() },
          h(
            'div',
            { className: 'cui-topbar-left' },
            renderBrandIdentity('cui-topbar-title'),
          ),
          h(
            'div',
            { className: 'cui-topbar-right' },
            headerUtilityBtns('cui-sq-btn'),
          ),
          morePopoverNode,
          moreModulesPopoverNode,
          renderUsagePopover(false),
          h(ModelPickerPopover, { view }),
        ),
        bannersNode,
        stageNode,
      ),
    ),
    showFullComposer
      ? h(ChiefComposerBar, { view, barRef: secBarRef, board, usageOpen })
      : h(
          React.Fragment,
          null,
          collapsedBlockerDock,
          h(
            'div',
            { ref: secBarRef, className: 'cui-slim-bar' },
            h(
              'button',
              {
                type: 'button',
                className: 'cui-slim-trigger',
                onClick: () => setComposerExpanded(true),
              },
              h(Icon, { name: 'sparkles', size: 12, style: { color: 'var(--cui-cyan)' } }),
              h('span', null, bi('问问助手…', 'Ask Chief…')),
            ),
            h('button', {
              type: 'button',
              className: 'cui-sq-btn',
              style: { width: 30, height: 30 },
              title: bi('语音模式 (Alt+V)', 'Voice Mode (Alt+V)'),
              onClick: () => {
                if (typeof runtimeRefs.toggleVoiceMode === 'function') void runtimeRefs.toggleVoiceMode()
                else patch({ voiceModeActive: true, voiceStageMinimized: false })
              },
            }, h(Icon, { name: 'mic', size: 13 })),
            h('button', {
              type: 'button',
              className: 'cui-sq-btn',
              style: { width: 30, height: 30 },
              'aria-label': bi('展开对话输入', 'Open Composer'),
              'data-cui-tip': bi('展开完整输入框，支持 @指定目标与快捷指令', 'Expand full composer'),
              onClick: () => setComposerExpanded(true),
            }, '↑'),
          ),
        ),
    renderPatOverlay(),
    h(CuiTooltipLayer, null),
  )
}
