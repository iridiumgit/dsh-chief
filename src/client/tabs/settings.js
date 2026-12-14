/**
 * Settings & Configuration Tab (HandoffTab) extracted from tabs/plan.js.
 */
import { React, h } from '../react-runtime.js'
import { EXPECTED_BACKEND_BUILD, COMPACT_MODES_META } from '../constants.js'
import {
  bi,
  getUiLangPref,
  presetList,
  chiefDisplayName,
} from '../i18n.js'
import {
  store,
  patch,
  savePlacementPref,
  openThemeStudio,
  CUI_ALL_PRIMARY_NAV_KEYS,
  CUI_ALL_TOOL_NAV_KEYS,
  normalizeCustomNavIcons,
  saveCustomNavIcons,
  toggleCustomNavIcon,
  resetCustomNavIcons,
} from '../store.js'
import { clampTitle, rollChiefBrandNickname } from '../utils.js'
import {
  call,
  updateSecConfig,
  applyScenarioPreset,
  act,
  loadTargets,
  retireSubagentsApi,
  runColdCompactApi,
  cuiFormatColdCompactFeedback,
  cuiFormatRetireSubagentsFeedback,
  fetchChiefTtsStatusApi,
  probeChiefTtsApi,
  fetchRemotePagerStatusApi,
  testRemotePagerApi,
  sendRemotePagerDigestApi,
  TEAM_PRESET_SETTINGS_TAB,
} from '../api.js'
import { TeamPresetsSettings } from './team-presets.js'
import {
  fireChiefAlertNotification,
  getNotificationPermissionState,
  requestNotificationPermission,
  isTabTitleBadgeEnabled,
  setTabTitleBadgeEnabled,
} from '../notify.js'
import {
  listBrowserSpeechVoices,
  playChiefAudioBase64,
  speakChiefText,
  stopChiefSpeech,
} from '../tts.js'
import { Icon, Switch, AccCard } from '../components/common.js'
import { cuiThemeFromSkin } from '../v3/themes.js'
import { cuiSegClassForTheme } from '../v3/page-chrome.js'
import { CuiSttSettingsPanel } from '../v3/stt-settings.js'
import {
  renderCuiNicknameEditorBlock,
  renderCuiLanguageSelectorBlock,
  renderCuiPlacementSelectorBlock,
  renderCuiAdvisorSettingsBlock,
  renderCuiManagedBudgetCapBlock,
} from '../v3/settings-shared.js'

/* -------------------------------------- Settings & Configuration Tab (设置页) */

export function HandoffTab({ view, themeId = '' }) {
  const resolvedTheme = themeId || cuiThemeFromSkin((view && view.uiSkin) || 'glass')
  const meta = view.chiefMeta || {}
  const ledger = (view.secView && view.secView.llmLedger) || meta.llmLedgerSummary || {}
  const byCat = ledger.byCategory || {}
  const mr = ledger.managedRun || {}

  const isSimpleMode = (view.uiExperienceMode || store.uiExperienceMode || 'simple') !== 'expert'
  const rawSettingsTab = (view && view.settingsSubTab) || 'basics'
  const allowedSettingsTabs = isSimpleMode
    ? ['basics', 'voice', 'notify', TEAM_PRESET_SETTINGS_TAB, 'safety']
    : ['basics', 'voice', 'notify', 'maintenance', TEAM_PRESET_SETTINGS_TAB, 'safety']
  const settingsTab = allowedSettingsTabs.includes(rawSettingsTab) ? rawSettingsTab : 'basics'
  const setSettingsTab = next => patch({ settingsSubTab: next })

  const [appearanceOpen, setAppearanceOpen] = React.useState(true)
  const [presetsOpen, setPresetsOpen] = React.useState(true)
  const [placementOpen, setPlacementOpen] = React.useState(false)
  const [ttsOpen, setTtsOpen] = React.useState(true)
  const [sttOpen, setSttOpen] = React.useState(false)
  const [safetyOpen, setSafetyOpen] = React.useState(true)
  const [hygieneOpen, setHygieneOpen] = React.useState(true)
  const [hygieneAdvOpen, setHygieneAdvOpen] = React.useState(false)
  const [hygieneBusy, setHygieneBusy] = React.useState('')
  const [hygieneFeedback, setHygieneFeedback] = React.useState(null)
  const [notifyOpen, setNotifyOpen] = React.useState(true)
  const [ttsDraft, setTtsDraft] = React.useState(null)
  const [ttsAdvOpen, setTtsAdvOpen] = React.useState(false)
  const [ttsProbeBusy, setTtsProbeBusy] = React.useState(false)
  const [ttsProbeMsg, setTtsProbeMsg] = React.useState('')
  const [browserVoices, setBrowserVoices] = React.useState(() => listBrowserSpeechVoices())
  const [pagerOpen, setPagerOpen] = React.useState(() => Boolean(meta.remotePager && meta.remotePager.enabled))
  const [pagerDraft, setPagerDraft] = React.useState(null)
  const [pagerBusy, setPagerBusy] = React.useState(false)
  const [pagerMsg, setPagerMsg] = React.useState('')
  const [showWebhookUrl, setShowWebhookUrl] = React.useState(true)
  const [showPagerSecret, setShowPagerSecret] = React.useState(false)
  const [showTgToken, setShowTgToken] = React.useState(false)
  const [tabBadgeOn, setTabBadgeOn] = React.useState(() => isTabTitleBadgeEnabled())
  const [ledgerOpen, setLedgerOpen] = React.useState(false)
  const [guardPrefOpen, setGuardPrefOpen] = React.useState(false)
  const [notifPerm, setNotifPerm] = React.useState(() => getNotificationPermissionState())
  const [callsDraft, setCallsDraft] = React.useState(null)
  const [confirmClearKey, setConfirmClearKey] = React.useState('')
  const savedChiefName = String(
    (view.chiefMeta && view.chiefMeta.chiefName) || '',
  ).trim()
  const [chiefNameDraft, setChiefNameDraft] = React.useState(savedChiefName)

  React.useEffect(() => {
    if (!confirmClearKey) return undefined
    const t = setTimeout(() => setConfirmClearKey(''), 3000)
    return () => clearTimeout(t)
  }, [confirmClearKey])

  React.useEffect(() => {
    setChiefNameDraft(savedChiefName)
  }, [savedChiefName])

  React.useEffect(() => {
    void loadTargets()
  }, [view.sessionId])

  React.useEffect(() => {
    if (settingsTab !== 'voice') return undefined
    void fetchChiefTtsStatusApi()
    setBrowserVoices(listBrowserSpeechVoices())
    if (typeof window !== 'undefined' && window.speechSynthesis && typeof window.speechSynthesis.addEventListener === 'function') {
      const onVoices = () => setBrowserVoices(listBrowserSpeechVoices())
      window.speechSynthesis.addEventListener('voiceschanged', onVoices)
      return () => window.speechSynthesis.removeEventListener('voiceschanged', onVoices)
    }
    return undefined
  }, [settingsTab])

  React.useEffect(() => {
    if (settingsTab === 'notify') void fetchRemotePagerStatusApi()
  }, [settingsTab])

  React.useEffect(() => {
    if (mr.tripped) setLedgerOpen(true)
  }, [mr.tripped])

  const perm = meta.permissionMode || 'advisor'
  const rm = meta.runMode || 'off'
  const activePreset = (perm === 'advisor' && rm === 'off')
    ? 'observer'
    : ((perm === 'strategist' && rm === 'patrol')
        ? 'collab'
        : ((perm === 'chief' && rm === 'managed') ? 'away' : ''))

  const presets = presetList()
  const maxCalls = Number(meta.managedBudgetMaxCalls ?? (ledger.budget && ledger.budget.maxCalls) ?? 30)
  const maxTokens = Number(meta.managedBudgetMaxTokens ?? (ledger.budget && ledger.budget.maxTokens) ?? 300000)

  const fmtTok = (n) => {
    const val = Math.max(0, Math.round(Number(n) || 0))
    if (val >= 1_000_000) return (val / 1_000_000).toFixed(2).replace(/\.00$/, '') + 'M'
    if (val >= 1_000) return (val / 1_000).toFixed(1).replace(/\.0$/, '') + 'K'
    return String(val)
  }

  const callsPct = maxCalls > 0 ? Math.min(100, Math.round(((mr.calls || 0) / maxCalls) * 100)) : 0
  const tokensPct = maxTokens > 0 ? Math.min(100, Math.round(((mr.tokens || 0) / maxTokens) * 100)) : 0
  const uiLangVal = view.uiLangPref || meta.uiLang || getUiLangPref()
  const langSummary = uiLangVal === 'en' ? 'English' : (uiLangVal === 'zh' ? '简体中文' : bi('自动', 'Auto'))
  const notifPermLabel = notifPerm === 'granted'
    ? bi('已允许通知', 'Allowed')
    : notifPerm === 'denied'
      ? bi('浏览器已屏蔽', 'Blocked')
      : notifPerm === 'default'
        ? bi('待授权', 'Prompt')
        : bi('仅面板内提醒', 'In-Panel Only')

  const commitCallsCap = () => {
    if (callsDraft === null) return
    const raw = Math.max(0, Math.round(Number(callsDraft) || 0))
    const val = raw === 0 ? 0 : Math.min(500, Math.max(3, raw))
    setCallsDraft(null)
    void updateSecConfig({ managedBudgetMaxCalls: val })
  }

  const placementPref = (view && view.placementPref) || { placement: 'both', showComposerEntry: true, showCornerTrigger: false, autoOpenRightbar: false, hideInSubagent: true, subagentOpenMode: 'tab' }
  const placementMode = placementPref.placement || 'both'
  const subOpenMode = placementPref.subagentOpenMode === 'split' ? 'split' : 'tab'
  const globalSafetyOn = meta.globalSafetyGuardEnabled !== false
  const sessionSafetyOn = meta.sessionSafetyGuardEnabled !== false
  const effectiveSafetyOn = Boolean(globalSafetyOn && sessionSafetyOn && (!meta.tacticalModes || meta.tacticalModes.safetyGuardEnabled !== false))
  const placementLabel = placementMode === 'topTab'
    ? bi('仅主页面', 'Main Tab Only')
    : (placementMode === 'sidebar' ? bi('仅右侧栏', 'Sidebar Only') : bi('右侧栏 + 主页面', 'Sidebar + Main Tab'))

  const settingsTabs = [
    { key: 'basics', icon: 'sliders', label: bi('常规', 'Basics'), tip: bi('称呼、语言、场景预设与面板布局', 'Name, language, presets & placement') },
    { key: 'voice', icon: 'mic', label: bi('语音', 'Voice'), tip: bi('语音播报与开放语音识别引擎', 'TTS playback & Open STT') },
    { key: 'notify', icon: 'mail', label: bi('通知', 'Alerts'), tip: bi('桌面提醒与手机远程传呼', 'Alerts & remote pager') },
    ...(!isSimpleMode ? [{ key: 'maintenance', icon: 'refresh', label: bi('维护', 'Upkeep'), tip: bi('上下文压缩、子代理沉淀与自动化设置', 'Context compaction, subagent retire & automation') }] : []),
    { key: TEAM_PRESET_SETTINGS_TAB, icon: 'team', label: bi('团队预设', 'Team presets'), tip: bi('预设列表、编制与角色/成员模型配置', 'Preset list, roster & member model config') },
    { key: 'safety', icon: 'shield', label: bi('安全', 'Safety'), tip: bi('安全拦截总开关、花费统计与托管上限', 'Safety guards, usage & budget cap') },
  ]

  return h(
    'div',
    {
      className: 'cui-page-wrap',
      'data-cui-page': 'settings',
      'data-cui-theme': resolvedTheme,
      style: { display: 'flex', flexDirection: 'column', gap: 9 },
    },
    h(
      'div',
      {
        role: 'tablist',
        'aria-label': bi('偏好设置分区', 'Settings Sections'),
        className: `dnb-seg ${cuiSegClassForTheme(resolvedTheme)} cui-settings-seg`,
        style: { padding: 3, '--cui-settings-cols': settingsTabs.length, '--cui-seg-cols': settingsTabs.length },
      },
      settingsTabs.map(t =>
        h('button', {
          key: t.key,
          type: 'button',
          role: 'tab',
          'aria-selected': settingsTab === t.key ? 'true' : 'false',
          className: 'dnb-seg-btn cui-seg-btn',
          'data-settings-tab': t.key,
          'data-cui-tip': t.tip,
          style: { padding: '5px 4px', fontSize: 11.5, whiteSpace: 'nowrap', minWidth: 0 },
          'data-active': settingsTab === t.key ? '1' : '0',
          onClick: () => setSettingsTab(t.key),
        },
        h(Icon, { name: t.icon, size: 12 }),
        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, t.label)),
      ),
    ),

    // ---------------- TAB 1: BASICS & LAYOUT ----------------
    settingsTab === 'basics'
      ? h(
          React.Fragment,
          null,
          h(
            AccCard,
            {
              open: appearanceOpen,
              onToggle: () => setAppearanceOpen(v => !v),
              tone: 'violet',
              icon: h(Icon, { name: 'sliders', size: 13.5, style: { color: 'var(--dnb-accent)' } }),
              title: bi('称呼与布局', 'Identity & Layout'),
              badges: h('span', { className: 'dnb-acc-badge' }, 'v' + EXPECTED_BACKEND_BUILD),
              preview: `${chiefDisplayName(view)} · ${langSummary}`,
              bodyStyle: { padding: '8px 11px 10px', display: 'flex', flexDirection: 'column', gap: 10 },
            },
      // Chief Name
      renderCuiNicknameEditorBlock({
        variant: 'panel',
        key: 'basics-nickname',
        draft: chiefNameDraft,
        savedName: savedChiefName,
        onDraftChange: setChiefNameDraft,
        onSave: () => void updateSecConfig({ chiefName: chiefNameDraft.trim() }),
        onRoll: () => {
          const rolled = rollChiefBrandNickname('', chiefNameDraft)
          setChiefNameDraft(rolled)
          void updateSecConfig({ chiefName: rolled })
        },
        onReset: () => {
          setChiefNameDraft('')
          void updateSecConfig({ chiefName: '' })
        },
      }),
      // Dedicated Theme Studio entry
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            paddingTop: 6,
            borderTop: '1px solid var(--dnb-border)',
          },
        },
        h('span', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', lineHeight: 1.45 } },
          bi('预览并切换界面主题。',
            'Preview and switch themes.')),
        h('button', {
          type: 'button',
          className: 'dnb-pill',
          style: { height: 26, padding: '0 10px', fontSize: 11 },
          onClick: () => openThemeStudio(),
        }, bi('预览主题', 'Preview themes')),
      ),
      // Interface Language
      renderCuiLanguageSelectorBlock({
        variant: 'panel',
        key: 'basics-lang',
        uiLangVal,
        onSelect: k => void updateSecConfig({ uiLang: k }),
      }),
    ),

    // 2. Scenario Presets (Default Expanded)
    h(
      AccCard,
      {
        open: presetsOpen,
        onToggle: () => setPresetsOpen(v => !v),
        tone: 'cyan',
        title: bi('常用场景预设', 'Scenario Presets'),
        badges: h('span', { className: 'dnb-acc-badge', 'data-tone': activePreset ? 'accent' : undefined },
          activePreset
            ? (presets.find(p => p.id === activePreset)?.title || activePreset)
            : bi('自定义', 'Custom')),
        preview: presets.map(p => p.title).join(' / '),
        bodyStyle: { padding: 0 },
      },
      h(
        'div',
        { className: 'dnb-preset-grid' },
        presets.map(p => {
          const isCur = activePreset === p.id
          return h(
            'button',
            {
              key: p.id,
              type: 'button',
              className: 'dnb-preset-card',
              'data-active': isCur ? '1' : '0',
              title: p.desc,
              onClick: () => void applyScenarioPreset(p.id),
            },
            h('div', { className: 'dnb-preset-title' }, h('span', null, p.icon), h('span', null, p.title)),
            h('span', { className: 'dnb-preset-tag' }, p.tag),
            h('div', { className: 'dnb-preset-desc' }, p.desc),
          )
        }),
      ),
    ),

    // 3. Panel Placement Mode & Session Opt-In (Collapsed by default)
    h(
      AccCard,
      {
        open: placementOpen,
        onToggle: () => setPlacementOpen(v => !v),
        tone: 'indigo',
        icon: h(Icon, { name: 'sidebarRight', size: 13.5, style: { color: 'var(--dnb-accent)' } }),
        title: bi('面板显示位置与会话开关', 'Placement & Session Opt-In'),
        badges: h('span', { className: 'dnb-acc-badge', 'data-tone': 'accent' }, placementLabel),
        preview: bi(
          `${meta.sessionEnabled !== false ? '本对话已启用' : '本对话未启用'} · 新会话${meta.defaultAutoEnableSessions ? '自动开' : '默认关'}`,
          `${meta.sessionEnabled !== false ? 'Session ON' : 'Session OFF'} · New chats ${meta.defaultAutoEnableSessions ? 'Auto' : 'Manual'}`,
        ),
        bodyStyle: { padding: '8px 11px 10px' },
      },
      renderCuiPlacementSelectorBlock({
        variant: 'panel',
        key: 'basics-placement',
        placementMode,
        onSelect: (k, label) => {
          savePlacementPref({ placement: k })
          patch({ notice: bi('已切换显示位置：', 'Updated placement: ') + label })
        },
      }),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px' } },
        h('span', { style: { fontSize: 12 } }, bi('输入框旁保留助手快捷按钮', 'Keep shortcut button next to composer')),
        h(Switch, {
          checked: placementPref.showComposerEntry !== false,
          onChange: on => savePlacementPref({ showComposerEntry: on }),
        }),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px' } },
        h('span', { style: { fontSize: 12 } }, bi('右下角保留浮动快捷按钮', 'Keep floating corner button')),
        h(Switch, {
          checked: placementPref.showCornerTrigger === true,
          onChange: on => savePlacementPref({ showCornerTrigger: on }),
        }),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px' } },
        h('span', { style: { fontSize: 12 } }, bi('子代理窗口隐藏助手页面', 'Hide Chief view in subagent sessions')),
        h(Switch, {
          checked: placementPref.hideInSubagent !== false,
          onChange: on => savePlacementPref({ hideInSubagent: on }),
        }),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px', gap: 8 } },
        h('span', { style: { fontSize: 12 } }, bi('子代理对话打开方式', 'Open subagent chat in')),
        h(
          'div',
          { className: 'dnb-seg', style: { padding: 2, flexShrink: 0 } },
          [
            { key: 'tab', label: bi('现有栏加页签', 'Sidebar Tab') },
            { key: 'split', label: bi('新开分屏', 'New Split Pane') },
          ].map(opt =>
            h('button', {
              key: opt.key,
              type: 'button',
              className: 'dnb-seg-btn',
              style: { padding: '3px 8px', fontSize: 11 },
              'data-active': subOpenMode === opt.key ? '1' : '0',
              onClick: () => {
                savePlacementPref({ subagentOpenMode: opt.key })
                patch({ notice: bi('已切换子代理打开方式：', 'Subagent open mode: ') + opt.label })
              },
            }, opt.label),
          ),
        ),
      ),
      view && view.sessionId
        ? h(
            'div',
            { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px', gap: 8 } },
            h('div', { style: { minWidth: 0 } },
              h('div', { style: { fontSize: 12 } }, bi('本会话启用助手', 'Enable Chief for this session')),
              h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                bi('关闭后本会话恢复普通聊天窗口，不提示也不自动拦截', 'When off, this chat runs clean with no prompts or safety blocking')),
            ),
            h(Switch, {
              checked: meta.sessionEnabled !== false,
              onChange: on => void updateSecConfig({ sessionEnabled: on }),
            }),
          )
        : null,
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '7px 2px', gap: 8 } },
        h('div', { style: { minWidth: 0 } },
          h('div', { style: { fontSize: 12 } }, bi('新会话默认自动启用助手', 'Auto-enable Chief in new sessions')),
          h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
            bi('默认关闭，仅在启用或使用过助手的会话生效', 'Off by default: applies only to enabled sessions')),
        ),
        h(Switch, {
          checked: Boolean(meta.defaultAutoEnableSessions),
          onChange: on => void updateSecConfig({ defaultAutoEnableSessions: on }),
        }),
      ),
      h(
        'div',
        { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', lineHeight: 1.45, marginTop: 4 } },
        bi('修改后立即同步顶部入口与侧栏，无需重启。', 'Updates top tab and sidebar immediately.'),
      ),
      (() => {
        const customNavCfg = normalizeCustomNavIcons(
          view && view.customNavIcons !== undefined ? view.customNavIcons : store.customNavIcons,
        )
        const isCustomNav = Boolean(customNavCfg)
        const isExpert = (view && view.uiExperienceMode ? view.uiExperienceMode : store.uiExperienceMode) === 'expert'
        const fallbackDiy = {
          primary: isExpert ? [...CUI_ALL_PRIMARY_NAV_KEYS] : ['chief', 'tasks', 'missions'],
          tools: isExpert ? [...CUI_ALL_TOOL_NAV_KEYS] : ['settings'],
        }
        const pinnedPrimary = new Set(customNavCfg ? customNavCfg.primary : fallbackDiy.primary)
        const pinnedTools = new Set(customNavCfg ? customNavCfg.tools : fallbackDiy.tools)
        const primaryOpts = [
          { key: 'chief', zh: '主页', en: 'Home', locked: true },
          { key: 'tasks', zh: '任务', en: 'Tasks' },
          { key: 'missions', zh: '任务线', en: 'Task Lines' },
          { key: 'team', zh: '团队', en: 'Team' },
          { key: 'peers', zh: '协同', en: 'Peers' },
          { key: 'archive', zh: '资料', en: 'Docs' },
          { key: 'extmem', zh: '记忆', en: 'Memory' },
        ]
        const toolOpts = [
          { key: 'boundaries', zh: '安全边界', en: 'Guards' },
          { key: 'extensions', zh: 'DIY 工坊', en: 'DIY Hub' },
          { key: 'portability', zh: '备份迁移', en: 'Backup' },
          { key: 'theme', zh: '主题预览', en: 'Theme' },
          { key: 'settings', zh: '偏好设置', en: 'Settings' },
        ]
        return h(
          'div',
          { className: 'cui-settings-nav-diy', 'data-cui-settings-nav-diy': '1' },
          h(
            'div',
            { className: 'cui-settings-nav-diy-hd' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dnb-text)' } }, bi('自定义边栏', 'Customize Sidebar Icons')),
              h('span', { className: 'dnb-acc-badge', 'data-tone': isCustomNav ? 'accent' : undefined },
                isCustomNav ? bi('已自定义', 'Custom') : bi('自动跟随视图', 'Auto')),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 4 } },
              h('button', {
                type: 'button',
                className: 'dnb-mini-btn',
                onClick: () => saveCustomNavIcons({
                  primary: [...CUI_ALL_PRIMARY_NAV_KEYS],
                  tools: [...CUI_ALL_TOOL_NAV_KEYS],
                }, { noticeText: '✦ 已将全部功能图标放到边栏' }),
              }, bi('全部放入', 'Pin All')),
              isCustomNav
                ? h('button', {
                    type: 'button',
                    className: 'dnb-mini-btn',
                    onClick: () => resetCustomNavIcons(),
                  }, bi('恢复默认', 'Reset'))
                : null,
            ),
          ),
          h('div', { className: 'cui-settings-nav-diy-sub' }, bi('主导航图标', 'Primary Nav')),
          h(
            'div',
            { className: 'cui-settings-nav-chips' },
            primaryOpts.map(opt => {
              const pinned = pinnedPrimary.has(opt.key)
              const label = bi(opt.zh, opt.en)
              return h('button', {
                key: opt.key,
                type: 'button',
                className: 'cui-nav-pin-btn',
                disabled: Boolean(opt.locked),
                'data-cui-settings-pin': opt.key,
                'data-pinned': pinned ? '1' : '0',
                onClick: () => toggleCustomNavIcon('primary', opt.key, fallbackDiy, label),
              }, opt.locked ? `${label} · ${bi('常驻', 'Lock')}` : `${pinned ? '✓' : '+'} ${label}`)
            }),
          ),
          h('div', { className: 'cui-settings-nav-diy-sub' }, bi('底部工具图标（或顶栏工具）', 'Tool Icons')),
          h(
            'div',
            { className: 'cui-settings-nav-chips' },
            toolOpts.map(opt => {
              const pinned = pinnedTools.has(opt.key)
              const label = bi(opt.zh, opt.en)
              return h('button', {
                key: opt.key,
                type: 'button',
                className: 'cui-nav-pin-btn',
                'data-cui-settings-pin': opt.key,
                'data-pinned': pinned ? '1' : '0',
                onClick: () => toggleCustomNavIcon('tools', opt.key, fallbackDiy, label),
              }, `${pinned ? '✓' : '+'} ${label}`)
            }),
          ),
          h(
            'div',
            { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', lineHeight: 1.4, marginTop: 2 } },
            bi('提示：点边栏左下角（或顶栏右侧）⊞ 图标，还可按住拖动调整图标排列顺序。', 'Tip: Open the ⊞ drawer on the sidebar or top nav to reorder icons as well.'),
          ),
        )
      })(),
    ),
        )
      : null,

    // ---------------- TAB 2: VOICE & TTS ----------------
    settingsTab === 'voice'
      ? (() => {
          const savedTts = (meta.tts && typeof meta.tts === 'object') ? meta.tts : {}
          const effTts = ttsDraft ? { ...savedTts, ...ttsDraft } : savedTts
          const ttsProv = effTts.provider || 'deepseek'
          const ttsVoice = effTts.voiceId || (ttsProv === 'deepseek' ? 'stella' : 'alloy')
          const customDsBase = String(effTts.baseUrl || '').trim()
          const customDsNonOfficial = Boolean(
            customDsBase && !/^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(customDsBase),
          )
          const ttsStatusInfo = view.ttsStatusInfo || null
          const hostDs = (ttsStatusInfo && ttsStatusInfo.hostDeepSeek) || null
          const ttsRt = (ttsStatusInfo && ttsStatusInfo.runtime) || {}
          const lastDsErr = ttsRt.lastProvider === 'deepseek' ? String(ttsRt.lastError || '').trim() : ''
          const lastDsAuthFail = /401|403|鉴权/i.test(lastDsErr)
          const dsVerifiedOk = ttsRt.lastProvider === 'deepseek' && !ttsRt.lastError && Number(ttsRt.synthesisCount) > 0
          const ttsPlayer = view.ttsPlayer || {}
          const setTtsField = (fields) => {
            setTtsDraft(prev => ({ ...savedTts, ...(prev || {}), ...fields }))
          }
          const buildSavePayload = (extraPatch = null) => {
            const merged = { ...savedTts, ...(ttsDraft || {}), ...(extraPatch || {}) }
            delete merged.hasApiKey
            return merged
          }
          const saveTtsNow = async (extraPatch = null) => {
            const payload = buildSavePayload(extraPatch)
            const res = await updateSecConfig({ tts: payload })
            if (res && res.ok !== false) {
              setTtsDraft(null)
              void fetchChiefTtsStatusApi()
            }
            return res
          }
          const runTtsProbe = async () => {
            setTtsProbeBusy(true)
            setTtsProbeMsg('')
            const sample = bi('你好，我是你的助手。语音播报链路已就绪，重要情况我会第一时间向你汇报。', 'Hello, this is DSH Chief. Voice playback is ready.')
            try {
              const payload = buildSavePayload()
              if (payload.provider === 'browser') {
                const res = await speakChiefText(sample, {
                  itemId: 'probe:settings',
                  label: bi('语音试听', 'Voice Test'),
                  style: 'full',
                  overrideConfig: payload,
                })
                setTtsProbeMsg(res && res.ok
                  ? bi('✅ 正在使用本机系统语音试听…', '✅ Speaking via browser voice…')
                  : `⚠️ ${(res && res.error) || bi('系统语音暂不可用', 'Browser voice unavailable')}`)
                return
              }
              const res = await probeChiefTtsApi({ config: payload, text: sample })
              if (res && res.ok && res.audioBase64) {
                setTtsProbeMsg(`✅ ${bi('试听成功', 'Ready')} · ${res.latencyMs || 0}ms · ${((Number(res.bytes) || 0) / 1024).toFixed(1)}KB`)
                await playChiefAudioBase64(res.audioBase64, res.mimeType || 'audio/wav', {
                  itemId: 'probe:settings',
                  label: bi('语音试听', 'Voice Test'),
                  provider: res.provider || payload.provider,
                  speed: payload.speed || 1.0,
                  volume: payload.volume ?? 0.9,
                })
              } else {
                setTtsProbeMsg(`⚠️ ${(res && res.error) || bi('试听失败', 'Probe failed')}`)
              }
            } finally {
              void fetchChiefTtsStatusApi()
              setTtsProbeBusy(false)
            }
          }
          const provBadge = ttsProv === 'deepseek'
            ? `DeepSeek · ${ttsVoice}`
            : (ttsProv === 'openai-compat' ? `OpenAI · ${ttsVoice}` : bi('本机系统语音', 'System Voice'))

          const sttMeta = (meta.stt && typeof meta.stt === 'object') ? meta.stt : {}
          const sttProv = sttMeta.provider || 'auto'
          const sttProvLabels = {
            auto: bi('自动兜底', 'Auto Fallback'),
            'dsh-local': bi('DSH 本机', 'DSH Local'),
            deepseek: 'DeepSeek',
            'openai-compatible': bi('OpenAI 兼容', 'OpenAI Compat'),
            'local-http': bi('本地 HTTP', 'Local HTTP'),
            extension: bi('扩展插件', 'Extension'),
            browser: bi('浏览器', 'Browser'),
          }
          const sttLang = String(sttMeta.language || 'zh-CN').trim() || 'zh-CN'

          return h(
            React.Fragment,
            null,
            h(
              AccCard,
              {
                open: ttsOpen,
                onToggle: () => setTtsOpen(v => !v),
                tone: 'indigo',
                icon: h(Icon, { name: 'volume', size: 13.5, style: { color: 'var(--dnb-accent)' } }),
                title: bi('语音播报（TTS 与免提连聊）', 'Voice Output (TTS & Auto-VAD)'),
                badges: h('span', { className: 'dnb-acc-badge', 'data-tone': effTts.enabled ? 'accent' : undefined }, provBadge),
              preview: effTts.enabled
                ? [
                    effTts.autoSpeakAlerts ? bi('重要提醒开口说', 'Spoken alerts') : '',
                    effTts.autoSpeakReplies ? bi('新回复自动播', 'Auto replies') : '',
                  ].filter(Boolean).join(' · ') || bi('点击单条可朗读', 'Click reply to speak')
                : bi('按需点读可用，自动播报未开', 'Manual click ready · Auto off'),
              bodyStyle: { padding: '9px 11px 11px', display: 'flex', flexDirection: 'column', gap: 9 },
            },
            // Engine selector
            h(
              'div',
              null,
              h('div', { style: { fontSize: 11.5, fontWeight: 500, color: 'var(--dnb-text-2)', marginBottom: 5 } },
                bi('发音引擎', 'Speech Engine')),
              h(
                'div',
                { className: 'dnb-seg', style: { padding: 2 } },
                [
                  { key: 'deepseek', label: bi('DeepSeek 官方', 'DeepSeek API') },
                  { key: 'openai-compat', label: bi('OpenAI 兼容', 'OpenAI Compat') },
                  { key: 'browser', label: bi('本机系统语音', 'System Voice') },
                ].map(opt =>
                  h('button', {
                    key: opt.key,
                    type: 'button',
                    className: 'dnb-seg-btn',
                    style: { padding: '4px 7px', fontSize: 11 },
                    'data-active': ttsProv === opt.key ? '1' : '0',
                    onClick: () => setTtsField({
                      provider: opt.key,
                      voiceId: opt.key === 'deepseek' ? 'stella' : (opt.key === 'openai-compat' ? 'alloy' : effTts.voiceId),
                      format: opt.key === 'deepseek' ? 'wav' : (opt.key === 'openai-compat' ? 'mp3' : effTts.format),
                      ...(opt.key === 'deepseek' && ttsProv !== 'deepseek' ? { baseUrl: '' } : {}),
                      ...(opt.key === 'openai-compat' && ttsProv !== 'openai-compat' && savedTts.provider === 'openai-compat' && savedTts.baseUrl
                        ? { baseUrl: savedTts.baseUrl }
                        : {}),
                    }),
                  }, opt.label),
                ),
              ),
            ),

            // DeepSeek panel
            ttsProv === 'deepseek'
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
                  hostDs
                    ? (() => {
                        let dsTone = 'amber'
                        let dsText = bi(`⚠️ 未检测到 DSH 官方登录或 ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'}：可在 DSH 登录账号、填密钥或改用本机系统语音`,
                          `⚠️ No DSH login or ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'} found: sign in, enter a key, or use System Voice`)
                        if (savedTts.hasApiKey) {
                          dsTone = lastDsErr ? 'amber' : 'green'
                          dsText = lastDsErr
                            ? bi(`⚠️ 自定义密钥上次试听异常：${lastDsErr}`, `⚠️ Custom key probe failed: ${lastDsErr}`)
                            : bi('✅ 已就绪：使用自定义密钥', '✅ Ready: Custom key saved')
                        } else if (customDsNonOfficial) {
                          dsTone = 'amber'
                          dsText = bi(
                            `⚠️ 当前设置了自定义代理地址（${customDsBase}），将跳过 DSH 官方登录态直连；若需使用官方免密播报请清空下方自定义地址。${lastDsErr ? ` 上次试听异常：${lastDsErr}` : ''}`,
                            `⚠️ Custom Base URL (${customDsBase}) bypasses DSH official account auth; clear it below for direct official TTS.${lastDsErr ? ` Last probe: ${lastDsErr}` : ''}`,
                          )
                        } else if (hostDs.authMode === 'dsh-account') {
                          dsTone = lastDsErr ? 'amber' : 'green'
                          dsText = lastDsErr
                            ? bi(`⚠️ 已识别 DSH 官方登录凭据，但上次试听异常：${lastDsErr}`,
                                `⚠️ DSH official account detected, but probe failed: ${lastDsErr}`)
                            : bi('✅ 已自动复用 DSH 官方登录凭据（语音合成与语音转写均可直连，免填 Key）',
                                '✅ Ready: Reusing signed-in DSH official account credentials')
                        } else if (hostDs.configured) {
                          if (lastDsErr) {
                            dsTone = 'amber'
                            dsText = bi(`⚠️ 检测到宿主 ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'}，但上次试听异常：${lastDsErr}`,
                              `⚠️ Host ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'} detected, but probe failed: ${lastDsErr}`)
                          } else if (dsVerifiedOk) {
                            dsTone = 'green'
                            dsText = bi(`✅ 已验证宿主 ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'} 可用`,
                              `✅ Verified host ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'}`)
                          } else {
                            dsTone = undefined
                            dsText = bi(`ℹ️ 已检测到宿主 ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'}（尚未验证，点下方「🔊 试听测试」验证）`,
                              `ℹ️ Host ${hostDs.apiKeyEnv || 'DEEPSEEK_API_KEY'} detected (click Test Voice below to verify)`)
                          }
                        }
                        return h('div', {
                          className: 'dnb-tts-status-pill',
                          ...(dsTone ? { 'data-tone': dsTone } : {}),
                        }, dsText)
                      })()
                    : null,
                  (ttsStatusInfo && ttsStatusInfo.stt)
                    ? h('div', {
                        className: 'dnb-tts-status-pill',
                        'data-tone': (ttsStatusInfo.stt.local && ttsStatusInfo.stt.local.ready)
                          ? 'green'
                          : (ttsStatusInfo.stt.deepseekAsr && !lastDsAuthFail ? undefined : 'amber'),
                      },
                        ttsStatusInfo.stt.local && ttsStatusInfo.stt.local.ready
                          ? bi(`🎙️ 语音输入已就绪：优先使用 DSH 本地离线识别（${ttsStatusInfo.stt.local.providerId || 'SenseVoice'}）`,
                               `🎙️ Voice Input Ready: Local DSH STT (${ttsStatusInfo.stt.local.providerId || 'SenseVoice'})`)
                          : (ttsStatusInfo.stt.deepseekAsr
                              ? bi('🎙️ 语音输入将使用 DeepSeek 云端转写（受上方 DeepSeek 凭据有效性影响）', '🎙️ Voice Input: DeepSeek Cloud ASR')
                              : bi('🎙️ 本地语音模型未准备且无 DeepSeek 凭据，将使用浏览器语音识别', '🎙️ Falling back to browser speech recognition')))
                    : null,
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' } },
                h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('声线选择', 'Voice')),
                h(
                  'div',
                  { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
                  [
                    { id: 'stella', label: bi('Stella · 女声', 'Stella · Female') },
                    { id: 'tide', label: bi('Tide · 男声', 'Tide · Male') },
                  ].map(v =>
                    h('button', {
                      key: v.id,
                      type: 'button',
                      className: 'dnb-mini-btn',
                      'data-tone': ttsVoice === v.id ? 'accent' : undefined,
                      onClick: () => setTtsField({ voiceId: v.id }),
                    }, v.label),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0', borderBottom: 'none' } },
                h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } },
                  bi('自动过滤 Markdown 符号（避免念出星号反引号）', 'Filter Markdown symbols automatically')),
                h(Switch, {
                  checked: effTts.filterMarkdown !== false,
                  onChange: on => setTtsField({ filterMarkdown: on }),
                }),
              ),
              h('button', {
                type: 'button',
                className: 'dnb-mini-btn',
                style: { alignSelf: 'flex-start' },
                onClick: () => setTtsAdvOpen(v => !v),
              }, ttsAdvOpen
                ? bi('▾ 收起自定义密钥 / 代理地址', '▾ Hide custom key & base URL')
                : (customDsBase
                    ? bi(`▸ 自定义密钥或代理地址（已填：${customDsBase}）`, `▸ Custom API Key / Base URL (set: ${customDsBase})`)
                    : bi('▸ 自定义密钥或代理地址（可选）', '▸ Custom API Key / Base URL (optional)'))),
              ttsAdvOpen
                ? h(
                    'div',
                    { className: 'dnb-tts-field-grid' },
                    h('div', { style: { display: 'flex', gap: 4 } },
                      h('input', {
                        className: 'dnb-input',
                        style: { height: 32, padding: '4px 10px', fontSize: 12, flex: 1 },
                        placeholder: bi('Base URL（默认 api.deepseek.com）', 'Base URL (default api.deepseek.com)'),
                        value: effTts.baseUrl || '',
                        onChange: e => setTtsField({ baseUrl: e.target.value }),
                      }),
                      customDsBase
                        ? h('button', {
                            type: 'button',
                            className: 'dnb-mini-btn',
                            onClick: () => setTtsField({ baseUrl: '' }),
                          }, bi('恢复官方默认', 'Reset default'))
                        : null,
                    ),
                    h('div', { style: { display: 'flex', gap: 4 } },
                      h('input', {
                        type: 'password',
                        className: 'dnb-input',
                        style: { height: 32, padding: '4px 10px', fontSize: 12, flex: 1 },
                        placeholder: savedTts.hasApiKey ? bi('已加密保存（留空不改）', 'Saved (leave blank to keep)') : bi('专用 API Key（可选）', 'Dedicated API Key (optional)'),
                        value: effTts.apiKey || '',
                        onChange: e => setTtsField({ apiKey: e.target.value, clearApiKey: false }),
                      }),
                      savedTts.hasApiKey
                        ? h('button', {
                            type: 'button',
                            className: 'dnb-mini-btn',
                            style: confirmClearKey === 'tts1' ? { color: 'var(--dnb-coral, #f28b88)' } : undefined,
                            'data-cui-tip': confirmClearKey === 'tts1' ? bi('再次点击永久清空语音 API Key', 'Click again to permanently clear API Key') : bi('清空已加密保存的语音 API Key', 'Clear saved TTS API Key'),
                            onClick: () => {
                              if (confirmClearKey !== 'tts1') { setConfirmClearKey('tts1'); return }
                              setConfirmClearKey('')
                              void saveTtsNow({ apiKey: '', clearApiKey: true })
                            },
                          }, confirmClearKey === 'tts1' ? bi('确认清空?', 'Confirm?') : bi('清除', 'Clear'))
                        : null,
                    ),
                  )
                : null,
            )
          : null,

        // OpenAI-compatible panel
        ttsProv === 'openai-compat'
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
              h(
                'div',
                { style: { display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { style: { fontSize: 11, color: 'var(--dnb-text-3)' } }, bi('一键预设：', 'Presets:')),
                h('button', {
                  type: 'button',
                  className: 'dnb-mini-btn',
                  onClick: () => setTtsField({ baseUrl: 'http://127.0.0.1:8880/v1', model: 'kokoro', voiceId: 'zf_xiaobei', format: 'mp3' }),
                }, bi('本地 Kokoro / Edge-TTS', 'Local Kokoro / Edge-TTS')),
                h('button', {
                  type: 'button',
                  className: 'dnb-mini-btn',
                  onClick: () => setTtsField({ baseUrl: 'https://api.openai.com/v1', model: 'tts-1', voiceId: 'alloy', format: 'mp3' }),
                }, 'OpenAI TTS'),
              ),
              h(
                'div',
                { className: 'dnb-tts-field-grid' },
                h('input', {
                  className: 'dnb-input',
                  style: { height: 32, padding: '4px 10px', fontSize: 12 },
                  placeholder: 'Base URL (http://127.0.0.1:8880/v1)',
                  value: effTts.baseUrl || '',
                  onChange: e => setTtsField({ baseUrl: e.target.value }),
                }),
                h('input', {
                  className: 'dnb-input',
                  style: { height: 32, padding: '4px 10px', fontSize: 12 },
                  placeholder: bi('模型（如 tts-1 / kokoro）', 'Model (e.g. tts-1)'),
                  value: effTts.model || 'tts-1',
                  onChange: e => setTtsField({ model: e.target.value }),
                }),
                h('input', {
                  className: 'dnb-input',
                  style: { height: 32, padding: '4px 10px', fontSize: 12 },
                  placeholder: bi('音色（如 alloy / nova）', 'Voice (e.g. alloy)'),
                  value: effTts.voiceId || 'alloy',
                  onChange: e => setTtsField({ voiceId: e.target.value }),
                }),
                h('select', {
                  className: 'dnb-input',
                  style: { height: 32, padding: '0 26px 0 10px', fontSize: 12 },
                  value: ['mp3', 'wav', 'opus'].includes(effTts.format) ? effTts.format : 'mp3',
                  onChange: e => setTtsField({ format: e.target.value }),
                },
                  h('option', { value: 'mp3' }, 'mp3'),
                  h('option', { value: 'wav' }, 'wav'),
                  h('option', { value: 'opus' }, 'opus'),
                ),
                h('input', {
                  className: 'dnb-input',
                  style: { height: 32, padding: '4px 10px', fontSize: 12 },
                  placeholder: bi('环境变量名（如 OPENAI_API_KEY）', 'Env var (e.g. OPENAI_API_KEY)'),
                  value: effTts.apiKeyEnv || '',
                  onChange: e => setTtsField({ apiKeyEnv: e.target.value }),
                }),
                h('div', { style: { display: 'flex', gap: 4 } },
                  h('input', {
                    type: 'password',
                    className: 'dnb-input',
                    style: { height: 32, padding: '4px 10px', fontSize: 12, flex: 1 },
                    placeholder: savedTts.hasApiKey ? bi('已加密保存（留空不改）', 'Saved (leave blank to keep)') : bi('API Key（本地免填）', 'API Key (optional locally)'),
                    value: effTts.apiKey || '',
                    onChange: e => setTtsField({ apiKey: e.target.value, clearApiKey: false }),
                  }),
                  savedTts.hasApiKey
                    ? h('button', {
                        type: 'button',
                        className: 'dnb-mini-btn',
                        style: confirmClearKey === 'tts2' ? { color: 'var(--dnb-coral, #f28b88)' } : undefined,
                        'data-cui-tip': confirmClearKey === 'tts2' ? bi('再次点击永久清空语音 API Key', 'Click again to permanently clear API Key') : bi('清空已加密保存的语音 API Key', 'Clear saved TTS API Key'),
                        onClick: () => {
                          if (confirmClearKey !== 'tts2') { setConfirmClearKey('tts2'); return }
                          setConfirmClearKey('')
                          void saveTtsNow({ apiKey: '', clearApiKey: true })
                        },
                      }, confirmClearKey === 'tts2' ? bi('确认清空?', 'Confirm?') : bi('清除', 'Clear'))
                    : null,
                ),
              ),
            )
          : null,

        // Browser system speech panel
        ttsProv === 'browser'
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              h('div', { style: { fontSize: 11, color: 'var(--dnb-text-3)' } },
                bi('使用系统自带语音合成，完全本地离线、零额外 API 花费。', 'Uses OS built-in speech synthesis: completely offline with zero API cost.')),
              h('select', {
                className: 'dnb-input',
                style: { height: 32, padding: '0 26px 0 10px', fontSize: 12 },
                value: effTts.browserVoice || '',
                onChange: e => setTtsField({ browserVoice: e.target.value }),
              },
                h('option', { value: '' }, bi('自动按中/英文匹配系统声线', 'Auto-match system voice by language')),
                browserVoices.map(v =>
                  h('option', { key: v.name, value: v.name }, `${v.name}${v.lang ? ` (${v.lang})` : ''}`)),
              ),
            )
          : null,

        // Speed, volume, and auto-speak switches
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--dnb-border)' } },
          h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('语速', 'Speed')),
          h(
            'div',
            { style: { display: 'flex', gap: 4 } },
            [0.85, 1.0, 1.15, 1.3].map(sp =>
              h('button', {
                key: sp,
                type: 'button',
                className: 'dnb-mini-btn',
                'data-tone': Math.abs((Number(effTts.speed) || 1.0) - sp) < 0.03 ? 'accent' : undefined,
                onClick: () => setTtsField({ speed: sp }),
              }, `${sp}x`),
            ),
          ),
          h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
            h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('音量', 'Vol')),
            h('input', {
              type: 'range',
              min: 0.1,
              max: 1.0,
              step: 0.05,
              value: effTts.volume ?? 0.9,
              style: { width: 72 },
              onChange: e => setTtsField({ volume: Number(e.target.value) }),
            }),
            h('span', { style: { fontSize: 11, color: 'var(--dnb-text-3)', minWidth: 30 } }, `${Math.round((effTts.volume ?? 0.9) * 100)}%`),
          ),
        ),

        h(
          'div',
          { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0' } },
          h('div', { style: { minWidth: 0 } },
            h('div', { style: { fontSize: 12 } }, bi('开启自动语音播报总开关', 'Enable automatic voice announcements')),
            h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)' } },
              bi('单条消息旁的 🔊 按钮随时可用；打开此项后才会在后台自动出声', 'Manual 🔊 buttons always work; turn this on for automatic speech'))),
          h(Switch, {
            checked: Boolean(effTts.enabled),
            onChange: on => void saveTtsNow({ enabled: on }),
          }),
        ),
        effTts.enabled
          ? h(
              React.Fragment,
              null,
              h(
                'div',
                { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0' } },
                h('span', { style: { fontSize: 12 } }, bi('重要节点自动口语播报（审批/拦截/停机）', 'Speak key alerts automatically')),
                h(Switch, {
                  checked: Boolean(effTts.autoSpeakAlerts),
                  onChange: on => void saveTtsNow({ autoSpeakAlerts: on }),
                }),
              ),
              h(
                'div',
                { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0' } },
                h('span', { style: { fontSize: 12 } }, bi('助手新回复自动播报', 'Auto-speak new Chief replies')),
                h(Switch, {
                  checked: Boolean(effTts.autoSpeakReplies),
                  onChange: on => void saveTtsNow({ autoSpeakReplies: on }),
                }),
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 } },
                h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('自动播报口语风格', 'Auto speech style')),
                h(
                  'div',
                  { className: 'dnb-seg', style: { padding: 2 } },
                  [
                    { key: 'brief', label: bi('简洁口语简报', 'Brief Summary') },
                    { key: 'full', label: bi('完整朗读', 'Full Text') },
                  ].map(opt =>
                    h('button', {
                      key: opt.key,
                      type: 'button',
                      className: 'dnb-seg-btn',
                      style: { padding: '3px 8px', fontSize: 11 },
                      'data-active': (effTts.speechStyle || 'brief') === opt.key ? '1' : '0',
                      onClick: () => void saveTtsNow({ speechStyle: opt.key }),
                    }, opt.label),
                  ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0', borderBottom: 'none' } },
          h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('云端不可用时自动降级本机系统语音', 'Fallback to system voice if cloud fails')),
          h(Switch, {
            checked: effTts.fallbackToBrowser !== false,
            onChange: on => void saveTtsNow({ fallbackToBrowser: on }),
          }),
        ),
        h(
          'div',
          { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0', borderBottom: 'none' } },
          h('div', null,
            h('div', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('语音模式默认开启免提连续聊（VAD 自动收发）', 'Hands-free auto-VAD in Voice Mode')),
            h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)' } }, bi('说完停顿自动发送，播报完自动续听，开口即聊。', 'Auto-sends after pause and resumes listening after reply.')),
          ),
          h(Switch, {
            checked: Boolean(effTts.handsFreeVad),
            onChange: on => void saveTtsNow({ handsFreeVad: on }),
          }),
        ),
        effTts.handsFreeVad
          ? h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 11, color: 'var(--dnb-text-3)' } }, bi('说话停顿判定时长', 'Pause detection delay')),
              h(
                'div',
                { className: 'dnb-seg', style: { padding: 2 } },
                [
                  { ms: 900, label: '0.9s' },
                  { ms: 1300, label: '1.3s' },
                  { ms: 2000, label: '2.0s' },
                ].map(opt =>
                  h('button', {
                    key: opt.ms,
                    type: 'button',
                    className: 'dnb-seg-btn',
                    style: { padding: '2px 8px', fontSize: 10.5 },
                    'data-active': (Number(effTts.vadSilenceMs) || 1300) === opt.ms ? '1' : '0',
                    onClick: () => void saveTtsNow({ vadSilenceMs: opt.ms }),
                  }, opt.label),
                ),
              ),
            )
          : null,

        // Action row
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 4 } },
          h('button', {
            type: 'button',
            className: 'dnb-pill dnb-primary',
            style: { height: 27, padding: '0 11px', fontSize: 11.5 },
            onClick: () => void saveTtsNow(),
          }, bi('保存语音配置', 'Save Voice Settings')),
          h('button', {
            type: 'button',
            className: 'dnb-pill',
            style: { height: 27, padding: '0 10px', fontSize: 11.5 },
            disabled: ttsProbeBusy,
            onClick: () => void runTtsProbe(),
          }, ttsProbeBusy ? bi('合成中…', 'Testing…') : bi('试听测试', 'Test Voice')),
          (ttsPlayer.status === 'playing' || ttsPlayer.status === 'loading')
            ? h('button', {
                type: 'button',
                className: 'dnb-pill',
                style: { height: 27, padding: '0 10px', fontSize: 11.5 },
                onClick: () => stopChiefSpeech(),
              }, bi('⏹ 停止', '⏹ Stop'))
            : null,
          ttsProbeMsg
            ? h('span', {
                style: {
                  fontSize: 11,
                  color: ttsProbeMsg.startsWith('✅') ? 'var(--dnb-sage)' : 'var(--dnb-amber)',
                  lineHeight: 1.35,
                },
              }, ttsProbeMsg)
            : null,
        ),
            ),
            h(
              AccCard,
              {
                open: sttOpen,
                onToggle: () => setSttOpen(v => !v),
                tone: 'sky',
                icon: h(Icon, { name: 'mic', size: 13.5, style: { color: 'var(--dnb-accent)' } }),
                title: bi('语音识别引擎（Open STT）', 'Speech Input (Open STT)'),
                badges: h('span', { className: 'dnb-acc-badge', 'data-tone': sttProv === 'auto' ? undefined : 'accent' },
                  sttProvLabels[sttProv] || sttProv),
                preview: `${sttLang}${sttMeta.wakeSeparateEngine ? ` · ${bi('独立唤醒引擎开', 'Separate Wake On')}` : ''}`,
                bodyStyle: { padding: '9px 11px 11px' },
              },
              h(CuiSttSettingsPanel, { view, compactHeader: true }),
            ),
          )
        })()
      : null,

    // ---------------- TAB 3: ALERTS & REMOTE PAGER ----------------
    settingsTab === 'notify'
      ? h(
          React.Fragment,
          null,
          h(
            AccCard,
            {
              open: notifyOpen,
              onToggle: () => setNotifyOpen(v => !v),
              tone: 'amber',
              title: bi('离开电脑时的提醒、声音与标题角标', 'Desktop Alerts, Sound & Tab Badge'),
              badges: h('span', { className: 'dnb-acc-badge', 'data-tone': notifPerm === 'granted' ? 'green' : undefined }, notifPermLabel),
              preview: meta.notifyEnabled !== false ? bi('重要节点会通知你', 'Alerts on') : bi('通知已关', 'Alerts off'),
              bodyStyle: { padding: 0 },
            },
            h(
              'div',
              { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: 12.5 } }, bi('重要节点弹出电脑桌面通知', 'Desktop alerts at key moments')),
                h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                  bi('审批、规则拦截、重连或超限时推送通知', 'On approvals, rule blocks, retries, or caps')),
              ),
              h(Switch, {
                checked: meta.notifyEnabled !== false,
                onChange: async on => {
                  if (on && getNotificationPermissionState() === 'default') {
                    const p = await requestNotificationPermission()
                    setNotifPerm(p)
                  }
                  void updateSecConfig({ notifyEnabled: on })
                },
              }),
            ),
            h(
              'div',
              { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
              h('span', { style: { fontSize: 12.5 } }, bi('响一下轻提示音（默认关闭）', 'Play a soft sound (off by default)')),
              h(Switch, {
                checked: Boolean(meta.notifySound),
                onChange: on => {
                  if (on) {
                    fireChiefAlertNotification({ kind: 'auto_continue_rescue', level: 'info', body: bi('提示音已打开', 'Sound on') }, { sound: true })
                  }
                  void updateSecConfig({ notifySound: on })
                },
              }),
            ),
            h(
              'div',
              { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: 12.5 } }, bi('切走页面时闪烁网页标题角标（🔔 需要你）', 'Flash browser tab badge when away (🔔)')),
                h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                  bi('不在当前标签页时闪烁浏览器标题提示', 'Flashes tab title while page is hidden')),
              ),
              h(Switch, {
                checked: tabBadgeOn,
                onChange: on => {
                  setTabBadgeOn(setTabTitleBadgeEnabled(on))
                },
              }),
            ),
            h(
              'div',
              { style: { padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 } },
              h('button', {
                type: 'button',
                className: 'dnb-pill',
                style: { height: 26, padding: '0 10px', fontSize: 11.5 },
                onClick: async () => {
                  if (notifPerm === 'default') {
                    const p = await requestNotificationPermission()
                    setNotifPerm(p)
                  }
                  const res = fireChiefAlertNotification(
                    {
                      id: 'test-' + Date.now(),
                      kind: 'managed_auto_sleep',
                      level: 'success',
                      body: bi('提醒与网页标题角标工作正常（看顶部标签标题）。', 'Alerts and tab badge verified.'),
                    },
                    { sound: true, flashTitle: tabBadgeOn },
                  )
                  patch({ notice: res.toast })
                },
              }, bi('测试桌面提醒与标题角标', 'Test Alert & Tab Badge')),
            ),
          ),

          // Mobile Remote Pager (Feishu / DingTalk / WeCom / Telegram / Discord / Webhook)
          (() => {
            const savedPager = (meta.remotePager && typeof meta.remotePager === 'object') ? meta.remotePager : {}
            const effPager = pagerDraft ? { ...savedPager, ...pagerDraft } : savedPager
            const effEvents = (effPager.events && typeof effPager.events === 'object') ? effPager.events : {}
            const ch = effPager.channel || 'feishu'
            const pagerInfo = view.pagerStatusInfo || null
            const pagerRt = (pagerInfo && pagerInfo.runtime) || {}
            const chLabels = {
              feishu: bi('飞书', 'Feishu'),
              dingtalk: bi('钉钉', 'DingTalk'),
              wecom: bi('企业微信', 'WeCom'),
              telegram: 'Telegram',
              discord: 'Discord',
              webhook: bi('通用 Webhook', 'Webhook'),
            }
            const setPagerField = (fields) => {
              setPagerDraft(prev => ({ ...savedPager, ...(prev || {}), ...fields }))
            }
            const setPagerEventField = (evKey, val) => {
              setPagerField({
                events: {
                  approvalRequired: effEvents.approvalRequired !== false,
                  wallBlocked: effEvents.wallBlocked !== false,
                  hazardHalt: effEvents.hazardHalt !== false,
                  taskDone: effEvents.taskDone !== false,
                  budgetBreak: effEvents.budgetBreak !== false,
                  [evKey]: Boolean(val),
                },
              })
            }
            const buildPagerSavePayload = (extraPatch = null) => {
              const merged = { ...savedPager, ...(pagerDraft || {}), ...(extraPatch || {}) }
              delete merged.hasWebhookUrl
              delete merged.webhookHostHint
              delete merged.hasSecret
              delete merged.hasTelegramBotToken
              return merged
            }
            const savePagerNow = async (extraPatch = null) => {
              const payload = buildPagerSavePayload(extraPatch)
              const res = await updateSecConfig({ remotePager: payload })
              if (res && res.ok !== false) {
                setPagerDraft(null)
                void fetchRemotePagerStatusApi()
              }
              return res
            }
            const runPagerTest = async () => {
              setPagerBusy(true)
              setPagerMsg('')
              try {
                const payload = buildPagerSavePayload()
                const res = await testRemotePagerApi({ config: payload })
                setPagerMsg(res && res.ok
                  ? `✅ ${bi('测试消息已送达手机', 'Delivered')} · ${res.latencyMs || 0}ms`
                  : `⚠️ ${(res && res.error) || bi('发送失败', 'Failed')}`)
              } finally {
                setPagerBusy(false)
              }
            }
            const pushDigestNow = async () => {
              setPagerBusy(true)
              setPagerMsg('')
              try {
                const narText = (view.narrative && view.narrative.text) || ''
                const payload = buildPagerSavePayload()
                const res = await sendRemotePagerDigestApi({
                  config: payload,
                  title: bi('桌面工作台当前进展速报', 'Current Task Progress'),
                  body: narText ? clampTitle(narText, 240) : bi('助手工作台一切正常运行中。', 'DSH Chief workspace running smoothly.'),
                })
                setPagerMsg(res && res.ok
                  ? `✅ ${bi('已推送当前进展到手机', 'Digest sent')} · ${res.latencyMs || 0}ms`
                  : `⚠️ ${(res && res.error) || bi('推送失败', 'Failed')}`)
              } finally {
                setPagerBusy(false)
              }
            }

            return h(
              AccCard,
              {
                open: pagerOpen,
                onToggle: () => setPagerOpen(v => !v),
                tone: 'teal',
                icon: h(Icon, { name: 'globe', size: 13.5, style: { color: 'var(--dnb-sage)' } }),
                title: bi('手机远程传呼（离家挂机推送）', 'Mobile Remote Pager'),
                badges: h('span', { className: 'dnb-acc-badge', 'data-tone': effPager.enabled ? 'green' : undefined },
                  effPager.enabled ? `${chLabels[ch] || ch} · ON` : bi('未开启', 'Off')),
                preview: effPager.enabled
                  ? `${chLabels[ch] || ch}${savedPager.webhookHostHint ? ` · ${savedPager.webhookHostHint}` : ''}${pagerRt.sentCount ? ` · ${bi(`已发 ${pagerRt.sentCount} 次`, `${pagerRt.sentCount} sent`)}` : ''}`
                  : bi('挂机撞墙、需要你审批或收工休眠时，秒推通知到手机', 'Push alerts to Feishu, DingTalk, WeCom, Telegram or Discord'),
                bodyStyle: { padding: '9px 11px 11px', display: 'flex', flexDirection: 'column', gap: 9 },
              },
              h(
                'div',
                { className: 'dnb-cell', style: { justifyContent: 'space-between', padding: '4px 0', borderBottom: 'none' } },
                h('span', { style: { fontSize: 11.5, fontWeight: 500, color: 'var(--dnb-text-2)' } },
                  bi('开启自动传呼推送到手机', 'Enable automatic mobile alerts')),
                h(Switch, {
                  checked: Boolean(effPager.enabled),
                  onChange: on => void savePagerNow({ enabled: on }),
                }),
              ),
              h(
                'div',
                null,
                h('div', { style: { fontSize: 11.5, fontWeight: 500, color: 'var(--dnb-text-2)', marginBottom: 5 } },
                  bi('接收通道', 'Channel')),
                h(
                  'div',
                  { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
                  ['feishu', 'dingtalk', 'wecom', 'telegram', 'discord', 'webhook'].map(k =>
                    h('button', {
                      key: k,
                      type: 'button',
                      className: 'dnb-mini-btn',
                      'data-tone': ch === k ? 'accent' : undefined,
                      onClick: () => setPagerField({ channel: k }),
                    }, chLabels[k]),
                  ),
                ),
              ),
              ch === 'telegram'
                ? h(
                    'div',
                    { className: 'dnb-tts-field-grid' },
                    h('div', { style: { display: 'flex', gap: 4 } },
                      h('input', {
                        type: showTgToken ? 'text' : 'password',
                        className: 'dnb-input',
                        style: { height: 27, fontSize: 11.5, flex: 1 },
                        placeholder: savedPager.hasTelegramBotToken ? bi('Bot Token 已加密保存（留空不改）', 'Token saved (blank to keep)') : 'Telegram Bot Token',
                        value: effPager.telegramBotToken || '',
                        onChange: e => setPagerField({ telegramBotToken: e.target.value, clearTelegramBotToken: false }),
                      }),
                      h('button', {
                        type: 'button',
                        className: 'dnb-mini-btn',
                        title: showTgToken ? bi('隐藏 Token', 'Hide') : bi('显示 Token', 'Show'),
                        onClick: () => setShowTgToken(v => !v),
                      }, showTgToken ? bi('隐藏', 'Hide') : bi('显示', 'Show')),
                      savedPager.hasTelegramBotToken
                        ? h('button', {
                            type: 'button',
                            className: 'dnb-mini-btn',
                            style: confirmClearKey === 'tg' ? { color: 'var(--dnb-coral, #f28b88)' } : undefined,
                            'data-cui-tip': confirmClearKey === 'tg' ? bi('再次点击清空 Telegram Bot Token', 'Click again to clear Bot Token') : bi('清空已加密保存的 Telegram Bot Token', 'Clear saved Bot Token'),
                            onClick: () => {
                              if (confirmClearKey !== 'tg') { setConfirmClearKey('tg'); return }
                              setConfirmClearKey('')
                              void savePagerNow({ telegramBotToken: '', clearTelegramBotToken: true })
                            },
                          }, confirmClearKey === 'tg' ? bi('确认清空?', 'Confirm?') : bi('清除', 'Clear'))
                        : null,
                    ),
                    h('input', {
                      className: 'dnb-input',
                      style: { height: 27, fontSize: 11.5 },
                      placeholder: bi('Chat ID（如 123456789）', 'Telegram Chat ID'),
                      value: effPager.telegramChatId || '',
                      onChange: e => setPagerField({ telegramChatId: e.target.value }),
                    }),
                  )
                : h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                    h('div', { style: { display: 'flex', gap: 4 } },
                      h('input', {
                        type: showWebhookUrl ? 'text' : 'password',
                        className: 'dnb-input',
                        style: { height: 27, fontSize: 11.5, flex: 1 },
                        placeholder: savedPager.hasWebhookUrl
                          ? bi(`推送地址已加密保存（${savedPager.webhookHostHint || '已配置'}，留空不改）`, `Webhook saved (${savedPager.webhookHostHint || 'configured'})`)
                          : bi('粘贴群机器人推送地址 (https://...)', 'Paste Webhook URL (https://...)'),
                        value: effPager.webhookUrl || '',
                        onChange: e => setPagerField({ webhookUrl: e.target.value, clearWebhookUrl: false }),
                      }),
                      h('button', {
                        type: 'button',
                        className: 'dnb-mini-btn',
                        title: showWebhookUrl ? bi('隐藏链接', 'Mask URL') : bi('显示链接', 'Show URL'),
                        onClick: () => setShowWebhookUrl(v => !v),
                      }, showWebhookUrl ? bi('隐藏', 'Hide') : bi('显示', 'Show')),
                      savedPager.hasWebhookUrl
                        ? h('button', {
                            type: 'button',
                            className: 'dnb-mini-btn',
                            style: confirmClearKey === 'webhook' ? { color: 'var(--dnb-coral, #f28b88)' } : undefined,
                            'data-cui-tip': confirmClearKey === 'webhook' ? bi('再次点击清空推送地址', 'Click again to clear Webhook URL') : bi('清空已加密保存的推送地址', 'Clear saved Webhook URL'),
                            onClick: () => {
                              if (confirmClearKey !== 'webhook') { setConfirmClearKey('webhook'); return }
                              setConfirmClearKey('')
                              void savePagerNow({ webhookUrl: '', clearWebhookUrl: true })
                            },
                          }, confirmClearKey === 'webhook' ? bi('确认清空?', 'Confirm?') : bi('清除', 'Clear'))
                        : null,
                    ),
                    (ch === 'feishu' || ch === 'dingtalk' || ch === 'webhook')
                      ? h('div', { style: { display: 'flex', gap: 4 } },
                          h('input', {
                            type: showPagerSecret ? 'text' : 'password',
                            className: 'dnb-input',
                            style: { height: 27, fontSize: 11.5, flex: 1 },
                            placeholder: savedPager.hasSecret
                              ? bi('安全密钥已加密保存（留空不改）', 'Secret saved (blank to keep)')
                              : bi('安全签名密钥（选填，用于校验消息来源）', 'Optional signing Secret'),
                            value: effPager.secret || '',
                            onChange: e => setPagerField({ secret: e.target.value, clearSecret: false }),
                          }),
                          h('button', {
                            type: 'button',
                            className: 'dnb-mini-btn',
                            title: showPagerSecret ? bi('隐藏密钥', 'Hide') : bi('显示密钥', 'Show'),
                            onClick: () => setShowPagerSecret(v => !v),
                          }, showPagerSecret ? bi('隐藏', 'Hide') : bi('显示', 'Show')),
                          savedPager.hasSecret
                            ? h('button', {
                                type: 'button',
                                className: 'dnb-mini-btn',
                                style: confirmClearKey === 'secret' ? { color: 'var(--dnb-coral, #f28b88)' } : undefined,
                                'data-cui-tip': confirmClearKey === 'secret' ? bi('再次点击清空安全签名密钥', 'Click again to clear signing Secret') : bi('清空已加密保存的安全签名密钥', 'Clear saved Secret'),
                                onClick: () => {
                                  if (confirmClearKey !== 'secret') { setConfirmClearKey('secret'); return }
                                  setConfirmClearKey('')
                                  void savePagerNow({ secret: '', clearSecret: true })
                                },
                              }, confirmClearKey === 'secret' ? bi('确认清空?', 'Confirm?') : bi('清除', 'Clear'))
                            : null,
                        )
                      : null,
                  ),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                h('div', { style: { fontSize: 11, fontWeight: 500, color: 'var(--dnb-text-2)' } },
                  bi('触发传呼的重要节点', 'Alert Triggers')),
                h(
                  'div',
                  { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
                  [
                    { key: 'approvalRequired', label: bi('需要你审批/提权', 'Approvals') },
                    { key: 'wallBlocked', label: bi('安全墙拦停', 'Guard Wall') },
                    { key: 'hazardHalt', label: bi('高危急停', 'Hazard Halt') },
                    { key: 'taskDone', label: bi('托管休眠/完成', 'Task Done') },
                    { key: 'budgetBreak', label: bi('预算熔断', 'Budget Cap') },
                  ].map(ev =>
                    h('button', {
                      key: ev.key,
                      type: 'button',
                      className: 'dnb-mini-btn',
                      'data-tone': effEvents[ev.key] !== false ? 'accent' : undefined,
                      onClick: () => setPagerEventField(ev.key, effEvents[ev.key] === false),
                    }, ev.label),
                  ),
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 2 } },
                h('button', {
                  type: 'button',
                  className: 'dnb-pill dnb-primary',
                  style: { height: 27, padding: '0 11px', fontSize: 11.5 },
                  onClick: () => void savePagerNow(),
                }, bi('保存传呼配置', 'Save Pager Config')),
                h('button', {
                  type: 'button',
                  className: 'dnb-pill',
                  style: { height: 27, padding: '0 10px', fontSize: 11.5 },
                  disabled: pagerBusy,
                  onClick: () => void runPagerTest(),
                }, pagerBusy ? bi('发送中…', 'Testing…') : bi('发测试消息到手机', 'Send Test')),
                h('button', {
                  type: 'button',
                  className: 'dnb-pill',
                  style: { height: 27, padding: '0 10px', fontSize: 11.5 },
                  disabled: pagerBusy,
                  onClick: () => void pushDigestNow(),
                }, bi('推当前进展', 'Push Digest')),
                pagerMsg
                  ? h('span', {
                      style: {
                        fontSize: 11,
                        color: pagerMsg.startsWith('✅') ? 'var(--dnb-sage)' : 'var(--dnb-amber)',
                        lineHeight: 1.35,
                      },
                    }, pagerMsg)
                  : null,
              ),
            )
          })(),
        )
      : null,

    // ---------------- TAB 4: SAFETY & LEDGER ----------------
    settingsTab === 'safety'
      ? h(
          React.Fragment,
          null,
          h(
            AccCard,
            {
              open: safetyOpen,
              onToggle: () => setSafetyOpen(v => !v),
              tone: 'rose',
              icon: h(Icon, { name: effectiveSafetyOn ? 'shieldCheck' : 'shieldOff', size: 13.5, style: { color: effectiveSafetyOn ? 'var(--dnb-sage)' : 'var(--dnb-coral)' } }),
              title: bi('安全拦截（自动防误操作）', 'Safety Block (Auto Protection)'),
              badges: h(
                'span',
                {
                  className: 'dnb-acc-badge',
                  'data-tone': effectiveSafetyOn ? 'green' : (!globalSafetyOn ? 'red' : 'amber'),
                },
                effectiveSafetyOn
                  ? bi('保护开启', 'Active')
                  : (!globalSafetyOn ? bi('全局已关', 'Global Off') : bi('本对话关 · 全局开', 'Chat Off · Global On')),
              ),
              preview: effectiveSafetyOn
                ? bi('默认开启，防删文件、越界与读密钥', 'Active by default')
                : (!globalSafetyOn ? bi('全部对话已关闭', 'Disabled for all chats') : bi('仅当前对话已关，全局总开关仍开启', 'Disabled for this chat only; global switch is ON')),
              bodyStyle: { padding: 0 },
            },
            view && view.sessionId
              ? h(
                  'div',
                  { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8 } },
                  h('div', { style: { minWidth: 0 } },
                    h('div', { style: { fontSize: 12 } }, bi('当前对话开启安全拦截（默认开）', 'Enable Safety Block in this chat')),
                    h('div', { style: { fontSize: 10.5, color: globalSafetyOn ? 'var(--dnb-text-3)' : 'var(--dnb-coral)', marginTop: 1 } },
                      globalSafetyOn
                        ? bi('自动拦住删文件、改项目外文件、读密钥等危险操作', 'Automatically blocks dangerous deletes, out-of-project edits, and secret reads')
                        : bi('已被下方全部对话总开关关闭，请先打开总开关', 'Overridden by the global switch below; turn it on first')),
                  ),
                  h(Switch, {
                    checked: globalSafetyOn && sessionSafetyOn,
                    disabled: !globalSafetyOn,
                    onChange: on => {
                      if (!globalSafetyOn) return
                      if (on) {
                        void updateSecConfig({ tacticalModes: { safetyGuardEnabled: true } })
                      } else {
                        patch({
                          safetyGuardModalOpen: true,
                          safetyGuardModalScope: 'session',
                          safetyGuardAgreed: false,
                          safetyGuardPauseWalls: Array.isArray(view && view.guardWalls) && view.guardWalls.some(w => w && w.activeNow),
                        })
                      }
                    },
                  }),
                )
              : null,
            renderCuiAdvisorSettingsBlock({
              variant: 'panel',
              key: 'safety-advisor',
              meta,
              modelsCatalog: view.secModelsCatalog,
              onSave: payload => updateSecConfig(payload),
            }),
            h(
              'div',
              { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8 } },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: 12 } }, bi('全部对话安全拦截总开关（默认开）', 'Safety Block for all chats (master switch)')),
                h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                  bi('关闭后停用内置安全拦截（自定义拦截规则仍独立生效）', 'Disables built-in blocking globally (custom rules stay active)')),
              ),
              h(Switch, {
                checked: globalSafetyOn,
                onChange: on => {
                  if (on) {
                    void updateSecConfig({ globalSafetyGuardEnabled: true })
                  } else {
                    patch({
                      safetyGuardModalOpen: true,
                      safetyGuardModalScope: 'global',
                      safetyGuardAgreed: false,
                      safetyGuardPauseWalls: Array.isArray(view && view.guardWalls) && view.guardWalls.some(w => w && w.activeNow),
                    })
                  }
                },
              }),
            ),
          ),

    // 2. Chief LLM Ledger & Hard Budget Circuit Breaker (Default Collapsed unless Tripped)
    h(
      AccCard,
      {
        open: ledgerOpen || Boolean(mr.tripped),
        onToggle: () => setLedgerOpen(v => !v),
        tone: 'violet',
        title: bi('助手花费统计与托管上限', 'Chief Usage & Budget Cap'),
        badges: mr.tripped
          ? h('span', { className: 'dnb-acc-badge', 'data-tone': 'red' }, bi('已到上限停下', 'Cap Reached'))
          : h('span', { className: 'dnb-acc-badge' }, `${ledger.totalCalls || 0}${bi('次', '')} · ${fmtTok(ledger.totalTokens || 0)}`),
        preview: `${bi('本轮托管', 'Managed run')} ${mr.calls || 0}/${maxCalls || '∞'}`,
        actions: h('button', {
          type: 'button',
          className: 'dnb-pill',
          style: { height: 21, padding: '0 7px', fontSize: 10.5 },
          title: bi('清零本轮托管的次数和 Token，恢复可用', 'Reset call and token counts for this run'),
          onClick: e => {
            e.stopPropagation()
            void updateSecConfig({ resetManagedBudget: true })
          },
        }, bi('清零计数', 'Reset')),
        bodyStyle: { padding: '8px 11px 10px' },
      },
      mr.tripped
        ? h(
            'div',
            {
              style: {
                padding: '7px 10px',
                marginBottom: 8,
                borderRadius: 10,
                border: '1px solid var(--dnb-border)',
                borderLeft: '2.5px solid var(--dnb-coral)',
                background: 'var(--dnb-coral-soft)',
                color: 'var(--dnb-coral)',
                fontSize: 11,
                lineHeight: 1.45,
              },
            },
            mr.trippedReason || bi('本轮托管已到上限，自动切回「关停」。你手动提问不受影响。', 'Budget limit reached; switched to "Off". Manual questions still work.'),
          )
        : null,
      h(
        'div',
        { className: 'dnb-ledger-grid' },
        [
          { key: 'chat', label: bi('你问助手', 'Q&A'), item: byCat.chat || {} },
          { key: 'review', label: bi('巡检 / 盯着做', 'Patrol'), item: byCat.review || {} },
          { key: 'dream', label: bi('梦境漫游 / 整理档案', 'Dream Roam'), item: byCat.dream || {} },
          { key: 'other', label: bi('其他', 'Other'), item: byCat.other || {} },
        ].map(cat =>
          h(
            'div',
            { key: cat.key, className: 'dnb-ledger-chip' },
            h('span', { className: 'dnb-ledger-chip-label' }, cat.label),
            h('span', { className: 'dnb-ledger-chip-val' }, `${cat.item.calls || 0}${bi('次', 'x')} · ${fmtTok(cat.item.tokens || 0)}`),
          ),
        ),
      ),
      h(
        'div',
        { className: 'dnb-budget-row' },
        h('div', { className: 'dnb-budget-meta' },
          h('span', null, bi('本轮托管已调用次数', 'Calls used this run')),
          h('span', null, `${mr.calls || 0} / ${maxCalls > 0 ? maxCalls : '∞'}`),
        ),
        h('div', { className: 'dnb-budget-bar' },
          h('div', {
            className: 'dnb-budget-fill',
            'data-warn': callsPct >= 80 && !mr.tripped ? '1' : '0',
            'data-tripped': mr.tripped ? '1' : '0',
            style: { width: `${maxCalls > 0 ? callsPct : 0}%` },
          }),
        ),
      ),
      h(
        'div',
        { className: 'dnb-budget-row' },
        h('div', { className: 'dnb-budget-meta' },
          h('span', null, bi('本轮托管已用 Token', 'Tokens used this run')),
          h('span', null, `${fmtTok(mr.tokens || 0)} / ${maxTokens > 0 ? fmtTok(maxTokens) : '∞'}`),
        ),
        h('div', { className: 'dnb-budget-bar' },
          h('div', {
            className: 'dnb-budget-fill',
            'data-warn': tokensPct >= 80 && !mr.tripped ? '1' : '0',
            'data-tripped': mr.tripped ? '1' : '0',
            style: { width: `${maxTokens > 0 ? tokensPct : 0}%` },
          }),
        ),
      ),
      renderCuiManagedBudgetCapBlock({
        variant: 'panel',
        key: 'safety-budget-caps',
        maxCalls,
        maxTokens,
        callsDraft,
        onCallsDraftChange: setCallsDraft,
        onCommitCalls: commitCallsCap,
        onSelectMaxTokens: val => void updateSecConfig({ managedBudgetMaxTokens: val }),
      }),
    ),
        )
      : null,

    // ---------------- TAB 4: MAINTENANCE & AUTOMATION ----------------
    settingsTab === 'maintenance'
      ? h(
          React.Fragment,
          null,
          (() => {
            const tact = meta.tacticalModes || {}
            const activePolicy = tact.autoCompact
              ? (tact.smartCompact ? 'smart' : 'threshold')
              : 'off'
            const coldOn = tact.coldResumeEnabled !== false
            const coldAuto = Boolean(tact.coldResumeAutoSilent)
            const ttlMin = Number(tact.coldCacheTtlMin) || 60
            const minTok = Number(tact.coldResumeMinTokens) || 60000
            const retireOn = tact.subagentAutoRetireEnabled !== false
            const retireMin = Number(tact.subagentRetireAfterMin) || 10
            const smartMeta = COMPACT_MODES_META.smart
            const thresholdMeta = COMPACT_MODES_META.threshold
            const coldMeta = COMPACT_MODES_META.cold
            const sessionId = (view && view.sessionId) || ''
            const activeLabelZh = activePolicy === 'smart'
              ? '✦ 智选压缩'
              : activePolicy === 'threshold'
                ? '📏 定额压缩'
                : '活跃压缩关'
            const setActivePolicy = (modeKey) => {
              if (modeKey === 'smart') {
                void updateSecConfig({ tacticalModes: { autoCompact: true, smartCompact: true } })
              } else if (modeKey === 'threshold') {
                void updateSecConfig({ tacticalModes: { autoCompact: true, smartCompact: false } })
              } else {
                void updateSecConfig({ tacticalModes: { autoCompact: false, smartCompact: false } })
              }
            }
            const reportHygieneAction = (tone, text, canForceColdCompact = false) => {
              const cleanText = String(text || '').trim()
              setHygieneFeedback({
                tone: tone || 'ok',
                text: cleanText,
                canForceColdCompact: Boolean(canForceColdCompact),
              })
              if (cleanText) patch({ notice: cleanText })
            }
            const runColdNow = async (forceFlag = false) => {
              setHygieneBusy(forceFlag ? 'cold-compact-force' : 'cold-compact')
              try {
                const res = await runColdCompactApi({
                  sessionId,
                  force: Boolean(forceFlag),
                  trigger: forceFlag ? 'settings_force_btn' : 'settings_btn',
                })
                const fb = cuiFormatColdCompactFeedback(res)
                reportHygieneAction(fb.tone, fb.text, fb.canForce)
              } finally {
                setHygieneBusy('')
              }
            }
            return h(
              AccCard,
              {
                open: hygieneOpen,
                onToggle: () => setHygieneOpen(v => !v),
                tone: 'slate',
                'data-cui-hygiene-card': '1',
                icon: h(Icon, { name: 'archive', size: 13.5, style: { color: 'var(--dnb-text-2)' } }),
                title: bi('上下文与长程维护', 'Context & Long-Session Maintenance'),
                badges: h('span', { className: 'dnb-acc-badge', 'data-tone': (activePolicy !== 'off' || coldOn) ? 'green' : 'muted' },
                  (activePolicy !== 'off' || coldOn) ? bi('已开启', 'Active') : bi('已关闭', 'Off')),
                preview: bi(`${activeLabelZh} · 冷对话提醒${coldOn ? ` ≥${ttlMin}m` : '关'} · 子代理${retireOn ? ` ≥${retireMin}m 沉淀` : '关'}`, `${activeLabelZh} · Cold ${coldOn ? `>=${ttlMin}m` : 'Off'} · Subagents ${retireOn ? `>=${retireMin}m` : 'Off'}`),
                bodyStyle: { padding: 0 },
              },
              h('div', {
                className: 'dnb-cell',
                style: { justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              },
                h('div', { style: { minWidth: 0, flex: '1 1 200px' } },
                  h('div', { style: { fontSize: 12 } }, bi('活跃期自动压缩', 'Active Auto Compaction')),
                  h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                    activePolicy === 'smart'
                      ? bi('阶段收口自动存档压缩并收纳冷子代理（L2/L3）', 'Auto-archives, compacts & retires cold subagents on wrap-up')
                      : activePolicy === 'threshold'
                        ? bi('达到比例或 Token 上限自动存档压缩', 'Auto-compacts at fixed % or token cap')
                        : bi('活跃期不自动压缩', 'Active auto-compaction disabled'))),
                h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap', flexShrink: 0 } },
                  h('button', {
                    type: 'button',
                    className: 'dnb-mini-btn',
                    'data-cui-settings-smart-compact': '1',
                    'data-tone': activePolicy === 'smart' ? 'accent' : undefined,
                    'data-cui-tip-title': bi(smartMeta.tipTitleZh, smartMeta.tipTitleEn),
                    'data-cui-tip-meta': bi(smartMeta.tipMetaZh, smartMeta.tipMetaEn),
                    'data-cui-tip': bi(smartMeta.tipZh, smartMeta.tipEn),
                    onClick: () => setActivePolicy('smart'),
                  }, bi('✦ 智选', '✦ Smart')),
                  h('button', {
                    type: 'button',
                    className: 'dnb-mini-btn',
                    'data-cui-settings-threshold-compact': '1',
                    'data-tone': activePolicy === 'threshold' ? 'accent' : undefined,
                    'data-cui-tip-title': bi(thresholdMeta.tipTitleZh, thresholdMeta.tipTitleEn),
                    'data-cui-tip-meta': bi(thresholdMeta.tipMetaZh, thresholdMeta.tipMetaEn),
                    'data-cui-tip': bi(thresholdMeta.tipZh, thresholdMeta.tipEn),
                    onClick: () => setActivePolicy('threshold'),
                  }, bi('📏 定额', '📏 Quota')),
                  h('button', {
                    type: 'button',
                    className: 'dnb-mini-btn',
                    'data-cui-settings-compact-off': '1',
                    'data-tone': activePolicy === 'off' ? 'accent' : undefined,
                    onClick: () => setActivePolicy('off'),
                  }, bi('关闭', 'Off')),
                )),
              h('div', {
                className: 'dnb-cell',
                style: { justifyContent: 'space-between', gap: 8 },
                'data-cui-settings-cold-compact': '1',
              },
                h('div', { style: { minWidth: 0 } },
                  h('div', { style: { fontSize: 12 } }, bi('隔夜冷对话提醒', 'Overnight Cold Chat Reminder')),
                  h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                    bi('仅在老对话变冷且占比较高时轻提醒（不打扰热缓存）', 'Reminds only when idle chat grows cold and large'))),
                h(Switch, { checked: coldOn, onChange: on => void updateSecConfig({ tacticalModes: { coldResumeEnabled: on } }) })),
              h('div', { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8 } },
                h('div', { style: { minWidth: 0 } },
                  h('div', { style: { fontSize: 12 } }, bi('冷掉子代理自动沉淀', 'Auto-Archive Cold Subagents')),
                  h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } }, bi('完工结论写入档案并从主队列收纳（不改原生日志）', 'Saves completed summaries & folds queue without touching JSONL'))),
                h(Switch, { checked: retireOn, onChange: on => void updateSecConfig({ tacticalModes: { subagentAutoRetireEnabled: on } }) })),
              h('div', { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8 } },
                h('button', {
                  type: 'button',
                  className: 'dnb-mini-btn',
                  'data-cui-hygiene-adv-toggle': '1',
                  style: { width: '100%', justifyContent: 'space-between', padding: '5px 9px' },
                  onClick: () => setHygieneAdvOpen(v => !v),
                },
                  h('span', null, bi(
                    `${hygieneAdvOpen ? '▾' : '▸'} 调整阈值与立即执行（闲置 ${ttlMin}m · ${Math.round(minTok / 1000)}K · 子代理 ${retireMin}m）`,
                    `${hygieneAdvOpen ? '▾' : '▸'} Thresholds & Run Now (TTL ${ttlMin}m · ${Math.round(minTok / 1000)}K · Retire ${retireMin}m)`,
                  )),
                  h('span', { style: { fontSize: 10.5, opacity: 0.72 } }, hygieneAdvOpen ? bi('收起', 'Hide') : bi('展开', 'Expand')),
                )),
              hygieneAdvOpen
                ? h(
                    React.Fragment,
                    null,
                    coldOn
                      ? h(
                          React.Fragment,
                          null,
                          h('div', { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                            h('span', { style: { fontSize: 12 } }, bi('闲置时长 (分) / 门槛 (Tokens)', 'Idle TTL (min) / Min Tokens')),
                            h('div', { style: { display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' } },
                              [15, 30, 60, 120].map(m =>
                                h('button', {
                                  key: m,
                                  type: 'button',
                                  className: 'dnb-mini-btn',
                                  'data-tone': ttlMin === m ? 'accent' : undefined,
                                  onClick: () => void updateSecConfig({ tacticalModes: { coldCacheTtlMin: m } }),
                                }, m >= 60 ? `${m / 60}h` : `${m}m`),
                              ),
                              h('input', {
                                key: 'ttl-' + ttlMin,
                                type: 'number',
                                min: 5,
                                max: 720,
                                className: 'dnb-input',
                                style: { width: 64, height: 24, fontSize: 11.5 },
                                defaultValue: ttlMin,
                                'data-cui-tip': bi('闲置多久后视为旧对话（分钟）', 'Idle minutes before flagging cold'),
                                onBlur: e => {
                                  const v = Math.min(720, Math.max(5, Math.round(Number(e.target.value) || 60)))
                                  if (v !== ttlMin) void updateSecConfig({ tacticalModes: { coldCacheTtlMin: v } })
                                },
                              }),
                              h('span', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)' } }, bi('分', 'm')),
                              h('input', {
                                key: 'tok-' + minTok,
                                type: 'number',
                                min: 5000,
                                max: 200000,
                                step: 5000,
                                className: 'dnb-input',
                                style: { width: 84, height: 24, fontSize: 11.5 },
                                defaultValue: minTok,
                                'data-cui-tip': bi('对话超过多少 Token 才提醒整理', 'Min tokens before suggesting compaction'),
                                onBlur: e => {
                                  const v = Math.min(200000, Math.max(5000, Math.round(Number(e.target.value) || 60000)))
                                  if (v !== minTok) void updateSecConfig({ tacticalModes: { coldResumeMinTokens: v } })
                                },
                              }),
                              h('span', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)' } }, 'T'))),
                          h('div', {
                            className: 'dnb-cell',
                            style: { justifyContent: 'space-between', gap: 8 },
                            'data-cui-settings-cold-auto-trim': '1',
                            'data-cui-tip-title': bi('到点自动压缩（仅 L3 生效）', 'Auto-Compact on Idle (L3 Only)'),
                            'data-cui-tip-meta': bi('仅 L3 自动 · 默认关', 'L3 Guarded · Default Off'),
                            'data-cui-tip': bi('仅 L3 参谋长模式 + 本开关开启时才会到点静默压缩；L0–L2 一律仅提醒。', 'Auto-compacts ONLY in L3 Chief mode when enabled; L0–L2 always suggest only.'),
                          },
                            h('div', { style: { minWidth: 0 } },
                              h('div', { style: { fontSize: 12 } }, bi('到点自动压缩（仅 L3 生效，默认关）', 'Auto-Compact on Idle (L3 Only, Default Off)')),
                              h('div', { style: { fontSize: 10.5, color: 'var(--dnb-text-3)', marginTop: 1 } },
                                bi('L0–L2 仅轻提醒，不静默修改冷对话', 'L0–L2 always remind only'))),
                            h(Switch, { checked: coldAuto, onChange: on => void updateSecConfig({ tacticalModes: { coldResumeAutoSilent: on } }) })),
                        )
                      : null,
                    h('div', { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8 } },
                      h('span', { style: { fontSize: 12 } }, bi('子代理完工后自动收纳等待（分钟）', 'Retire Delay After Completion (min)')),
                      h('input', {
                        key: 'ret-' + retireMin,
                        type: 'number',
                        min: 1,
                        max: 1440,
                        className: 'dnb-input',
                        style: { width: 72, height: 24, fontSize: 11.5 },
                        defaultValue: retireMin,
                        'data-cui-tip': bi('子代理完工后闲置多少分钟自动归档收起', 'Idle minutes before auto-archiving completed subagents'),
                        onBlur: e => {
                          const v = Math.min(1440, Math.max(1, Math.round(Number(e.target.value) || 10)))
                          if (v !== retireMin) void updateSecConfig({ tacticalModes: { subagentRetireAfterMin: v } })
                        },
                      })),
                    h('div', { className: 'dnb-cell', style: { justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                      h('span', { style: { fontSize: 11.5, color: 'var(--dnb-text-2)' } }, bi('立即执行本对话维护', 'Run Maintenance Now')),
                      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                        h('button', {
                          type: 'button',
                          className: 'dnb-mini-btn',
                          'data-cui-action-retire-subagents': '1',
                          'data-cui-tip-title': bi('📦 沉淀已完成子代理', '📦 Archive Completed Subagents'),
                          'data-cui-tip': bi('提炼完工子代理结论写入本局档案并收纳，不改原生日志。', 'Distills completed subagents into Cabinet without touching host JSONL.'),
                          disabled: Boolean(hygieneBusy),
                          onClick: async () => {
                            setHygieneBusy('retire')
                            try {
                              const res = await retireSubagentsApi({ sessionId })
                              const fb = cuiFormatRetireSubagentsFeedback(res)
                              reportHygieneAction(fb.tone, fb.text)
                            } finally { setHygieneBusy('') }
                          },
                        }, hygieneBusy === 'retire' ? bi('沉淀中…', 'Archiving…') : bi('📦 沉淀子代理', '📦 Archive Subagents')),
                        h('button', {
                          type: 'button',
                          className: 'dnb-mini-btn',
                          'data-cui-action-cold-compact': '1',
                          'data-cui-tip-title': bi(coldMeta.tipTitleZh, coldMeta.tipTitleEn),
                          'data-cui-tip-meta': bi(coldMeta.tipMetaZh, coldMeta.tipMetaEn),
                          'data-cui-tip': bi(coldMeta.tipZh, coldMeta.tipEn),
                          disabled: Boolean(hygieneBusy),
                          onClick: () => void runColdNow(false),
                        }, (hygieneBusy === 'cold-compact' || hygieneBusy === 'cold-compact-force')
                          ? bi('压缩中…', 'Compacting…')
                          : bi(coldMeta.labelZh, coldMeta.labelEn)),
                      )),
                    hygieneFeedback && hygieneFeedback.text
                      ? h(
                          'div',
                          {
                            className: 'cui-port-hygiene-feedback',
                            'data-cui-hygiene-feedback': '1',
                            'data-tone': hygieneFeedback.tone || 'ok',
                          },
                          h('span', { className: 'cui-port-hygiene-feedback-text' }, hygieneFeedback.text),
                          h(
                            'div',
                            { className: 'cui-port-hygiene-feedback-actions' },
                            hygieneFeedback.canForceColdCompact
                              ? h('button', {
                                  type: 'button',
                                  className: 'dnb-mini-btn',
                                  'data-tone': 'accent',
                                  'data-cui-action-cold-compact-force': '1',
                                  disabled: Boolean(hygieneBusy),
                                  onClick: () => void runColdNow(true),
                                }, hygieneBusy === 'cold-compact-force' ? bi('强压中…', 'Compacting…') : bi('仍要立即强压', 'Force Now'))
                              : null,
                            h('button', {
                              type: 'button',
                              className: 'cui-port-toast-close',
                              'aria-label': bi('关闭操作反馈', 'Dismiss feedback'),
                              onClick: () => setHygieneFeedback(null),
                            }, h(Icon, { name: 'x', size: 11.5 })),
                          ),
                        )
                      : null,
                  )
                : null,
            )
          })(),

    // 2. Automation Guard Preferences (Default Collapsed)
    h(
      AccCard,
      {
        open: guardPrefOpen,
        onToggle: () => setGuardPrefOpen(v => !v),
        tone: 'emerald',
        title: bi('自动化设置', 'Automation Settings'),
        showPullHint: false,
        preview: [
          view.autoInject ? bi('自动附带摘要', 'Auto-summary on') : bi('摘要手动附带', 'Auto-summary off'),
          view.guardIdle ? bi('防卡住提醒开', 'Idle guard on') : bi('防卡住提醒关', 'Idle guard off'),
        ].join(' · '),
        bodyStyle: { padding: 0 },
      },
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
        h('span', { style: { fontSize: 12.5 } }, bi('每轮对话自动带上进度摘要', 'Attach progress summary every turn')),
        h(Switch, {
          checked: !!view.autoInject,
          onChange: on => {
            patch({ autoInject: on })
            void act({ action: 'settings.set', autoInject: on })
          },
        }),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
        h('span', { style: { fontSize: 12.5 } }, bi('AI 卡住或偷懒时自动提醒', 'Remind AI if stuck or idle')),
        h(Switch, {
          checked: !!view.guardIdle,
          onChange: on => {
            patch({ guardIdle: on })
            void act({ action: 'settings.set', guardIdle: on })
          },
        }),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
        h('span', { style: { fontSize: 12.5 } }, bi('一个窗口最多提醒几次', 'Max reminders per window')),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          h('button', {
            className: 'dnb-pill',
            style: { width: 24, height: 24, padding: 0 },
            onClick: () => {
              const next = Math.max(0, Number(view.guardMaxPerSession || 0) - 1)
              patch({ guardMaxPerSession: next })
              void act({ action: 'settings.set', guardMaxPerSession: next })
            },
          }, '−'),
          h('span', { style: { minWidth: 18, textAlign: 'center', fontWeight: 500 } }, String(view.guardMaxPerSession)),
          h('button', {
            className: 'dnb-pill',
            style: { width: 24, height: 24, padding: 0 },
            onClick: () => {
              const next = Math.min(20, Number(view.guardMaxPerSession || 0) + 1)
              patch({ guardMaxPerSession: next })
              void act({ action: 'settings.set', guardMaxPerSession: next })
            },
          }, '+'),
        ),
      ),
      h(
        'div',
        { className: 'dnb-cell', style: { justifyContent: 'space-between' } },
        h('span', { style: { fontSize: 12.5 } }, bi('回复太短就提醒的字数门槛', 'Min reply length before reminder')),
        h('input', {
          type: 'number',
          className: 'dnb-input',
          style: { width: 72, height: 26, textAlign: 'right', padding: '0 8px', borderRadius: 8 },
          min: 0,
          max: 10000,
          value: String(view.guardShortAnswer),
          onChange: e => {
            const next = Math.max(0, Math.min(10000, Math.round(Number(e.target.value) || 0)))
            patch({ guardShortAnswer: next })
            void act({ action: 'settings.set', guardShortAnswer: next })
          },
        }),
      ),
    ),
        )
      : null,
    // ---------------- TAB 6: TEAM PRESETS ----------------
    settingsTab === TEAM_PRESET_SETTINGS_TAB
      ? h(TeamPresetsSettings)
      : null,
  )
}

/* -------------------------------------------------------- Boundaries Tab */
