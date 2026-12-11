#!/usr/bin/env node
/**
 * verify-v250-productivity-polish-gate.mjs
 *
 * Regression gate for v2.5.0 Productivity Polish:
 *   - Q1: Unified blocker queue priority, HostBlockerDock (0-intrusion when idle/muted/subagent) & ChiefBlockerBar
 *   - Q2: Quote-to-Steer task state, auto target/mode switching, ChiefComposerBar quote pill & 5-theme auto-expand
 *   - Q3: Command palette (SearchDrawer), Panel Alt shortcuts (Alt+K / Alt+/ / Alt+1..5), copy reply button & onboarding meta
 *   - Q4: 5-theme x Dark/Light CSS hygiene (T4 light selector comma-free, zero un-wrapped hardcoded indigo, 5-theme render)
 *   - Q5: Safety kernel MD5 lock (10 files), client.js bundle markers, zero banned words, ARCHITECTURE.md parity
 *   - Q6: Zero-dependency native Markdown rendering (Wiki/Docs/Memory/Diary, H1 dedupe, XSS-safe links, 4-theme renderers)
 */

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PKG = path.resolve(__dirname, '..')

function modUrl(rel) {
  return pathToFileURL(path.join(PKG, rel)).href
}

function findNode(node, pred, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return null
  if (Array.isArray(node)) {
    for (const c of node) {
      const hit = findNode(c, pred, depth)
      if (hit) return hit
    }
    return null
  }
  if (pred(node)) return node
  if (typeof node.type === 'function' && (!node.type.prototype || !node.type.prototype.isReactComponent)) {
    try {
      const rendered = node.type(node.props || {})
      const hit = findNode(rendered, pred, depth + 1)
      if (hit) return hit
    } catch {}
  }
  if (node.props && node.props.children !== undefined) {
    return findNode(node.props.children, pred, depth + 1)
  }
  return null
}

function nodeText(node, depth = 0) {
  if (node == null || depth > 40) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(n => nodeText(n, depth)).join('')
  if (typeof node === 'object') {
    if (typeof node.type === 'function' && (!node.type.prototype || !node.type.prototype.isReactComponent)) {
      try {
        return nodeText(node.type(node.props || {}), depth + 1)
      } catch {
        return ''
      }
    }
    if (node.props && node.props.children !== undefined) return nodeText(node.props.children, depth + 1)
  }
  return ''
}

try {
  const storeMod = await import(modUrl('src/client/store.js'))
  const i18nMod = await import(modUrl('src/client/i18n.js'))
  const blockerMod = await import(modUrl('src/client/v3/blocker-bar.js'))
  const composerMod = await import(modUrl('src/client/tabs/chief-composer.js'))
  const commonMod = await import(modUrl('src/client/components/common.js'))
  const chiefTabMod = await import(modUrl('src/client/tabs/chief.js'))
  const tasksWidgetsMod = await import(modUrl('src/client/tabs/tasks-widgets.js'))
  const shellMod = await import(modUrl('src/client/v3/shell.js'))
  const pagesStylesMod = await import(modUrl('src/client/v3/pages-styles.js'))
  const markdownMod = await import(modUrl('src/client/v3/markdown.js'))
  const itemRenderersMod = await import(modUrl('src/client/v3/item-renderers.js'))

  i18nMod.setRuntimeUiLang('zh')

  // =========================================================================
  // Q1: Unified Blocker Queue & HostBlockerDock (0-intrusion when idle/muted)
  // =========================================================================
  assert.deepEqual(blockerMod.buildUnifiedBlockerQueue({}, {}), [], 'Q1 empty view yields empty blocker queue')
  assert.deepEqual(
    blockerMod.buildUnifiedBlockerQueue(
      { sessionId: 'sess-muted', chiefMeta: { sessionEnabled: false, runtimeGuard: { circuitBroken: true } } },
      { tasks: [{ id: 't1', status: 'blocked', title: 'Blocked while muted' }] },
    ),
    [],
    'Q1 muted session must strictly yield empty queue',
  )

  const fullQueue = blockerMod.buildUnifiedBlockerQueue(
    {
      sessionId: 'sess-q1',
      chiefMeta: {
        sessionEnabled: true,
        runtimeGuard: { circuitBroken: true, circuitReason: 'consecutive failures' },
        pendingApprovals: [{ id: 'ap-1', status: 'pending', operationLabel: 'Run build script' }],
        pendingElevation: { id: 'el-1', status: 'pending', fromMode: 'advisor', targetMode: 'strategist' },
      },
      secView: {
        suggestions: [
          { id: 'sg-1', status: 'pending', kind: 'goal_approval', title: '确认总目标完成' },
          { id: 'sg-2', status: 'pending', kind: 'bound', title: '补充边界规则' },
        ],
      },
    },
    {
      tasks: [
        { id: 't-blk-1', status: 'blocked', title: '修复测试阻塞', subagent: 'worker-a', note: 'missing fixture' },
      ],
    },
  )
  assert.deepEqual(
    fullQueue.map(x => x.kind),
    ['circuit_broken', 'approval', 'elevation', 'goal_approval', 'blocked_task', 'suggestion'],
    'Q1 blocker queue enforces strict 6-tier priority ordering',
  )

  // Idle store renders null in HostBlockerDock
  storeMod.patch({ sessionId: '', board: null, chiefMeta: { sessionEnabled: true }, secView: null })
  assert.equal(blockerMod.HostBlockerDock({ sessionId: 'sess-idle' }), null, 'Q1 HostBlockerDock returns null on unbound idle session')

  // Active session with blocker renders HostBlockerDock (supports SessionSnapshot.sessionId & legacy .id)
  storeMod.patch({
    sessionId: 'sess-q1',
    board: { tasks: [{ id: 't-blk-1', status: 'blocked', title: 'API 鉴权卡住', subagent: 'worker-a' }] },
    chiefMeta: { sessionEnabled: true, pendingApprovals: [], runtimeGuard: {} },
    secView: { suggestions: [] },
  })
  const dockEl = blockerMod.HostBlockerDock({ session: { sessionId: 'sess-q1', subagent: null } })
  assert.ok(dockEl && dockEl.props && dockEl.props['data-cui-host-blocker-dock'] === '1', 'Q1 HostBlockerDock renders on active SessionSnapshot.sessionId with blocked task')
  assert.ok(nodeText(dockEl).includes('引用纠偏'), 'Q1 HostBlockerDock includes quick Quote action on blocked task')

  // Subagent SessionSnapshot or mismatched sessionId must strictly render null
  assert.equal(blockerMod.HostBlockerDock({ session: { sessionId: 'sess-q1', subagent: { address: 'sub-1' } } }), null, 'Q1 HostBlockerDock returns null when SessionSnapshot.subagent is present')
  assert.equal(blockerMod.HostBlockerDock({ session: { sessionId: 'other-session-id', subagent: null } }), null, 'Q1 HostBlockerDock returns null on mismatched SessionSnapshot.sessionId')

  // Muted session renders null in HostBlockerDock
  storeMod.patch({ chiefMeta: { sessionEnabled: false } })
  assert.equal(blockerMod.HostBlockerDock({ session: { sessionId: 'sess-q1', subagent: null } }), null, 'Q1 HostBlockerDock returns null when sessionEnabled=false')

  // Compact ChiefBlockerBar omits low-priority info items
  const compactEmpty = blockerMod.ChiefBlockerBar({
    view: { sessionId: 'sess-q1', chiefMeta: { sessionEnabled: true }, secView: { suggestions: [{ id: 's1', status: 'pending', kind: 'bound', title: '普通建议' }] } },
    board: { tasks: [] },
    compact: true,
  })
  assert.equal(compactEmpty, null, 'Q1 compact ChiefBlockerBar hides low-priority suggestions')

  // Check action-surface regex safety in blocker-bar.js
  const blockerSrc = fs.readFileSync(path.join(PKG, 'src/client/v3/blocker-bar.js'), 'utf8')
  assert.equal(/action:\s*'([a-z][a-z.]*)'/.test(blockerSrc), false, 'Q1 blocker-bar.js must not trigger check-action-surface pattern')
  console.log('[Q1 PASS] Unified blocker queue priority & zero-intrusion HostBlockerDock verified')

  // =========================================================================
  // Q2: Quote-to-Steer Task Flow & Auto Composer Expand
  // =========================================================================
  storeMod.patch({
    sessionId: 'sess-q2',
    tab: 'tasks',
    settingsOpen: true,
    themeOpen: true,
    secTarget: 'auto',
    secMode: 'steer',
    secInput: '',
    secQuoteTask: null,
  })
  const quotedOk = storeMod.quoteTaskForSteer({
    id: 't-steer-1',
    title: '修复鉴权回归问题',
    status: 'doing',
    subagent: 'coder-1',
  })
  assert.equal(quotedOk, true, 'Q2 quoteTaskForSteer returns true')
  assert.equal(storeMod.store.secQuoteTask.id, 't-steer-1')
  assert.equal(storeMod.store.secTarget, 'coder-1', 'Q2 auto-selects task subagent')
  assert.equal(storeMod.store.secMode, 'steer', 'Q2 doing task defaults to steer mode')
  assert.equal(storeMod.store.settingsOpen, false, 'Q2 closes settings modal when quoting')

  storeMod.quoteTaskForSteer({ id: 't-todo-2', title: '补充端到端用例', status: 'todo', owner: 'qa-bot' })
  assert.equal(storeMod.store.secTarget, 'qa-bot')
  assert.equal(storeMod.store.secMode, 'followup', 'Q2 non-doing task defaults to followup mode')

  const compTree = composerMod.ChiefComposerBar({ view: storeMod.store, board: { tasks: [] } })
  const quotePill = findNode(compTree, n => n.props && n.props['data-cui-quote-pill'] === '1')
  assert.ok(quotePill, 'Q2 ChiefComposerBar renders .cui-quote-pill when secQuoteTask is set')
  const quoteTxt = nodeText(quotePill)
  assert.ok(quoteTxt.includes('补充端到端用例') && quoteTxt.includes('@qa-bot'), 'Q2 quote pill shows task title & @agent')
  assert.ok(quoteTxt.includes('改方向') && quoteTxt.includes('先暂停') && quoteTxt.includes('查卡点'), 'Q2 quote pill includes 3 quick steer chips')

  // TaskInspectorDrawer & tasks-flow & tasks context menu expose Quote-to-Steer triggers
  const inspTree = tasksWidgetsMod.TaskInspectorDrawer({
    board: { tasks: [{ id: 't-todo-2', title: '补充端到端用例', status: 'todo' }] },
    task: { id: 't-todo-2', title: '补充端到端用例', status: 'todo' },
  })
  assert.ok(findNode(inspTree, n => n.props && n.props['data-cui-quote-task'] === 't-todo-2'), 'Q2 TaskInspectorDrawer exposes quote trigger')
  const tasksFlowSrc = fs.readFileSync(path.join(PKG, 'src/client/tabs/tasks-flow.js'), 'utf8')
  const tasksSrc = fs.readFileSync(path.join(PKG, 'src/client/tabs/tasks.js'), 'utf8')
  assert.ok(tasksFlowSrc.includes('data-cui-quote-task') && tasksFlowSrc.includes('quoteTaskForSteer'), 'Q2 tasks-flow.js wires inline quote button')
  assert.ok(tasksSrc.includes('引用到输入框纠偏') && tasksSrc.includes('quoteTaskForSteer'), 'Q2 tasks.js wires context-menu quote item')

  storeMod.clearQuotedTask()
  assert.equal(storeMod.store.secQuoteTask, null, 'Q2 clearQuotedTask clears secQuoteTask')
  console.log('[Q2 PASS] Quote-to-Steer state, target routing, composer pill & task triggers verified')

  // =========================================================================
  // Q3: Command Palette, Alt Shortcuts, Copy Reply & Onboarding Meta
  // =========================================================================
  storeMod.patch({ searchOpen: true, askText: '', askHits: null })
  const cmdTreeEmpty = commonMod.SearchDrawer({ view: storeMod.store })
  const cmdPaletteNode = findNode(cmdTreeEmpty, n => n.props && n.props['data-cui-command-palette'] === '1')
  assert.ok(cmdPaletteNode, 'Q3 SearchDrawer mounts command palette')
  assert.equal(String(cmdPaletteNode.props.className || '').includes('dnb-view'), false, 'Q3 Command palette avoids dnb-view opacity fade')
  const cmdListNode = findNode(cmdPaletteNode, n => n.props && n.props['data-cui-cmd-list'] === '1')
  assert.ok(cmdListNode && !findNode(cmdListNode, n => String(n.props?.className || '').includes('cui-cmd-foot')), 'Q3 .cui-cmd-foot sits outside scrollable .cui-cmd-list')
  assert.ok(findNode(cmdTreeEmpty, n => n.props && n.props['data-cmd-id'] === 'theme-linen'), 'Q3 Command palette lists theme-linen command')
  assert.ok(findNode(cmdTreeEmpty, n => n.props && n.props['data-cmd-id'] === 'act-copy-report'), 'Q3 Command palette lists copy report command')
  assert.ok(nodeText(cmdTreeEmpty).includes('Alt+K 命令面板'), 'Q3 Command palette renders keyboard legend')

  storeMod.patch({ askText: '> 纸感' })
  const cmdTreeFiltered = commonMod.SearchDrawer({ view: storeMod.store })
  assert.ok(findNode(cmdTreeFiltered, n => n.props && n.props['data-cmd-id'] === 'theme-linen'), 'Q3 > filter matches theme-linen')
  assert.equal(findNode(cmdTreeFiltered, n => n.props && n.props['data-cmd-id'] === 'nav-peers'), null, 'Q3 > filter excludes non-matching commands')
  storeMod.patch({ searchOpen: false, askText: '' })

  const panelSrc = fs.readFileSync(path.join(PKG, 'src/client/components/Panel.js'), 'utf8')
  assert.ok(panelSrc.includes("low === 'k'") && panelSrc.includes("e.code === 'Slash'") && panelSrc.includes('/^[1-6]$/'), 'Q3 Panel.js wires Alt+K, Alt+/ and Alt+1..6 shortcuts')
  const navCommands = ['chief', 'tasks', 'team'].map(key =>
    findNode(cmdListNode, n => n.props?.['data-cmd-id'] === 'nav-' + key),
  )
  navCommands.forEach((command, index) => {
    assert.ok(command && nodeText(command).includes('Alt+' + (index + 1)), 'Q3 Palette shortcut aligns with tab order')
  })
  assert.match(panelSrc, /tabByDigit = \['chief', 'tasks', 'team',/, 'Q3 Keyboard navigation starts with Home, Tasks, Team')
  assert.ok(panelSrc.includes('clearQuotedTask()'), 'Q3 Panel.js wires Escape to clear quoted task when focused')

  const emptyChiefTree = chiefTabMod.ChiefTab({
    board: { objective: '', tasks: [], plan: [] },
    themeId: 'linen',
    view: {
      sessionId: 'sess-q3',
      uiSkin: 'editorial',
      subagents: [{ id: 'sess-q3', isLead: true, name: 'lead', status: 'inactive' }],
      chiefMeta: { permissionMode: 'advisor', runMode: 'patrol' },
      secView: {
        chat: [],
        suggestions: [],
        narrative: { isLiveZeroToken: true, byModel: '', summarizing: false, text: '' },
      },
    },
  })
  assert.ok(findNode(emptyChiefTree, n => String(n.props?.className || '').includes('cui-chief-onboarding')), 'Q3 keeps .cui-chief-onboarding even when root lead entry is in subagents')
  const onbMetaNode = findNode(emptyChiefTree, n => n.props && n.props['data-cui-onb-meta'] === '1')
  assert.ok(onbMetaNode && nodeText(onbMetaNode).includes('L0 顾问 · 默认只读'), 'Q3 renders .cui-chief-onb-meta permission badge')

  const chatChiefTree = chiefTabMod.ChiefTab({
    board: { objective: 'Build polish', tasks: [], plan: [] },
    themeId: 'slate',
    view: {
      sessionId: 'sess-q3-chat',
      uiSkin: 'classic',
      subagents: [],
      chiefMeta: { permissionMode: 'advisor' },
      secView: {
        chat: [
          { id: 'u1', role: 'user', text: '现在进展如何？', at: Date.now() - 2000 },
          { id: 'c1', role: 'chief', text: '短回复验证一键复制按钮', at: Date.now() - 1000 },
          { id: 'c2', role: 'chief', text: '第一行摘要\n第二行详细排查记录：检查了所有构建与门禁链路。', at: Date.now() },
        ],
        suggestions: [],
        narrative: { isLiveZeroToken: false, byModel: 'gpt-5', text: '进度正常' },
      },
    },
  })
  assert.ok(findNode(chatChiefTree, n => n.props && n.props['data-cui-copy-reply'] === '1'), 'Q3 ChiefTab reply cards expose copy reply button')
  console.log('[Q3 PASS] Command palette, keyboard shortcuts, onboarding meta & copy reply verified')

  // =========================================================================
  // Q4: 5-Theme x Dark/Light CSS Hygiene & Zero Residual Bare Indigo
  // =========================================================================
  const css = pagesStylesMod.CSS_CUI_PAGES
  const commentRe = /\/\*[\s\S]*?\*\//g
  let cm
  while ((cm = commentRe.exec(css)) !== null) {
    assert.equal(cm[0].includes('`'), false, 'Q4 CSS comments inside CSS_CUI_PAGES must not contain backticks')
  }
  for (const line of css.split('\n')) {
    if (/^\s*html\[data-ds-theme-source="light"\]/.test(line)) {
      assert.equal(line.includes(','), false, `Q4 light selector line must not contain comma: ${line.trim()}`)
    }
  }

  for (const strictRel of ['src/client/v3/styles/pages-voice-settings.js', 'src/client/v3/styles/tactile-themes.js', 'src/client/v3/blocker-bar.js']) {
    const raw = fs.readFileSync(path.join(PKG, strictRel), 'utf8')
    assert.equal(/#6366f1|#4f46e5|#818cf8|#4338ca|#c7d2fe|#a5b4fc|rgba?\(99,\s*102,\s*241|rgba?\(79,\s*70,\s*229/i.test(raw), false, `Q4 ${strictRel} must have zero indigo colors`)
  }
  for (const wrappedRel of ['src/client/styles/archives.js', 'src/client/styles/bubble.js', 'src/client/components/modals/pickers.js']) {
    const raw = fs.readFileSync(path.join(PKG, wrappedRel), 'utf8')
    const bareLines = raw.split(/\r?\n/).filter(l => /#6366f1|#4f46e5|#818cf8|#4338ca|#c7d2fe|#a5b4fc|rgba?\(99,\s*102,\s*241|rgba?\(79,\s*70,\s*229/i.test(l) && !l.includes('var(--cui-') && !l.includes('var(--dnb-'))
    assert.deepEqual(bareLines, [], `Q4 ${wrappedRel} must wrap any legacy indigo fallback inside var(--cui-* / --dnb-*)`)
  }
  const chiefCssSrc = fs.readFileSync(path.join(PKG, 'src/client/styles/chief.js'), 'utf8')
  const fanHubSection = chiefCssSrc.slice(chiefCssSrc.indexOf('.dnb-fan-hub:hover'), chiefCssSrc.indexOf('.dnb-fan-hub-main'))
  assert.equal(fanHubSection.includes('var(--cui-accent'), true, 'Q4 chief.js .dnb-fan-hub must use --cui-accent tokens')

  // Render CuiWorkbench across all 5 themes with active quote + blocker on tasks tab
  storeMod.patch({
    sessionId: 'sess-q4',
    tab: 'tasks',
    settingsOpen: false,
    themeOpen: false,
    secQuoteTask: { id: 't-q4', title: '全主题验证', status: 'blocked', agent: 'worker-b', intent: '', evidence: '' },
    chiefMeta: {
      sessionEnabled: true,
      pendingApprovals: [{ id: 'ap-q4', status: 'pending', operationLabel: '验证阻塞条' }],
    },
  })
  for (const tid of ['class', 'slate', 'linen', 'glass', 'prism']) {
    const wb = shellMod.CuiWorkbench({
      view: storeMod.store,
      board: { tasks: [{ id: 't-q4', title: '全主题验证', status: 'blocked', subagent: 'worker-b' }] },
      isPage: true,
      isDock: false,
      v3Theme: tid,
      composerExpanded: false,
      setComposerExpanded: () => {},
    })
    const visibleTabs = new Set()
    findNode(wb, node => {
      const tab = node.props?.['data-tab']
      if (tab && tab !== 'boundaries') visibleTabs.add(tab)
      return false
    })
    assert.deepEqual([...visibleTabs].slice(0, 3), ['chief', 'tasks', 'team'], `Q4 ${tid} renders Team after Tasks`)
    assert.ok(findNode(wb, n => n.props && n.props['data-cui-quote-pill'] === '1'), `Q4 ${tid} auto-expands composer with .cui-quote-pill`)
    assert.ok(findNode(wb, n => n.props && n.props['data-cui-blocker-bar'] === 'full'), `Q4 ${tid} renders unified .cui-blocker-bar`)
  }
  storeMod.patch({ secQuoteTask: null })
  console.log('[Q4 PASS] 5-theme CSS hygiene, semantic token fallback & full workbench render verified')

  // =========================================================================
  // Q5: 10 Safety MD5 Lock, Bundle Integrity, Zero Banned Words & Docs Sync
  // =========================================================================
  const EXPECTED_SAFETY_MD5_MAP = {
    'src/server/chief-executor.js': '3e67d1f68d7c6be42f83028934e9bdf7',
    'src/server/safety/audit-log.js': '4676b02c29dcf1d1ab8058555f487e2d',
    'src/server/safety/command-analyzer.js': 'e8756b7ef41d94ba219f762b7563f014',
    'src/server/safety/guard-walls.js': '37c4811f24e6acd4471f26ed0e1889b8',
    'src/server/safety/index.js': '3c9661bd7e281b911413493982a71cce',
    'src/server/safety/invariant-guards.js': '1f03c39765f1400e265f0fe4d1799de7',
    'src/server/safety/path-guard.js': 'b480219776335b5f9b35ebe3686fc023',
    'src/server/safety/policy-engine.js': 'bd4b4a0f41f186f25dac0622ece0e177',
    'src/server/safety/policy-plugin.js': 'f24fff12e577effa2cd99f3db38219a1',
    'src/server/safety/tool-gate.js': '04a64665a08b87ea24d0575afb5a0a3e',
  }
  for (const [rel, expected] of Object.entries(EXPECTED_SAFETY_MD5_MAP)) {
    const actual = crypto.createHash('md5').update(fs.readFileSync(path.join(PKG, rel))).digest('hex')
    assert.equal(actual, expected, `Q5 safety kernel ${rel} MD5 drifted: ${actual}`)
  }

  const clientBundle = fs.readFileSync(path.join(PKG, 'client.js'), 'utf8')
  for (const marker of [
    'conversation.input.dock',
    'dsh-chief-blocker-dock',
    'cui-quote-pill',
    'data-cui-command-palette',
    'data-cui-copy-reply',
    'cui-chief-onb-meta',
    'CuiMarkdownBody',
    'data-cui-md',
  ]) {
    assert.ok(clientBundle.includes(marker), `Q5 client.js missing required marker: ${marker}`)
  }

  const archDoc = fs.readFileSync(path.join(PKG, 'docs/ARCHITECTURE.md'), 'utf8')
  const pkgVerNow = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version
  for (const expectedText of ['74 个后端模块', '36 条', '87 模块', pkgVerNow, 'blocker-bar', 'markdown']) {
    assert.ok(archDoc.includes(expectedText), `Q5 docs/ARCHITECTURE.md missing synced fact: ${expectedText}`)
  }

  const banned = '\u505a\u68a6'
  assert.equal(archDoc.includes(banned), false, 'Q5 docs/ARCHITECTURE.md must contain zero banned words')
  assert.equal(blockerSrc.includes(banned), false, 'Q5 blocker-bar.js must contain zero banned words')
  const mdSrc = fs.readFileSync(path.join(PKG, 'src/client/v3/markdown.js'), 'utf8')
  assert.equal(mdSrc.includes('dangerouslySetInnerHTML'), false, 'Q5 markdown.js must strictly forbid dangerouslySetInnerHTML')
  assert.equal(mdSrc.includes(banned), false, 'Q5 markdown.js must contain zero banned words')

  console.log('[Q5 PASS] Safety MD5 lock, client.js markers & ARCHITECTURE.md sync verified')

  // =========================================================================
  // Q6: Zero-Dependency Native Markdown Rendering Gate
  // =========================================================================
  const collectNodes = (node, pred, acc = [], depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 45) return acc
    if (Array.isArray(node)) {
      for (const c of node) collectNodes(c, pred, acc, depth)
      return acc
    }
    if (pred(node)) acc.push(node)
    if (typeof node.type === 'function' && (!node.type.prototype || !node.type.prototype.isReactComponent)) {
      try {
        collectNodes(node.type(node.props || {}), pred, acc, depth + 1)
      } catch {}
    }
    if (node.props && node.props.children !== undefined) {
      collectNodes(node.props.children, pred, acc, depth + 1)
    }
    return acc
  }

  const sampleWikiMd = [
    '# AstrBot 云机运维入口与全栈网关拓扑',
    '',
    '本卷宗从 `~/.mnemon` 与 `~/.dsh/MEMORY.md` 抢救（参考 [文档](https://example.com/wiki) 与 [XSS](javascript:alert(1))）。',
    '',
    '## 1. SSH 入口与网关端口',
    '- `6185`: `devin-proxy` -> `8791`/`8790` ``devin-api` 走 `/opt/astrbot-stack`。',
    '- **主对话模型**: `claude-opus-4-6` ~~已废弃~~ *生效中*',
    '',
    '```bash',
    'ssh astrbot "docker exec -i astrbot python3 -"',
    '```',
    '',
    '| 服务 | 端口 | 说明 |',
    '| --- | :---: | --- |',
    '| gateway | `8787` | 反向代理 |',
    '',
    '> 禁止跳过 **健康检查**',
    '',
    '- [x] 验证通过',
  ].join('\n')

  const strippedPreview = markdownMod.cuiStripMarkdownPreview(sampleWikiMd)
  assert.equal(strippedPreview.includes('##'), false, 'Q6 cuiStripMarkdownPreview removes heading hashes')
  assert.equal(strippedPreview.includes('`'), false, 'Q6 cuiStripMarkdownPreview removes backticks')
  assert.ok(strippedPreview.includes('AstrBot'), 'Q6 cuiStripMarkdownPreview preserves readable text')

  const mdTree = markdownMod.CuiMarkdownBody({
    text: sampleWikiMd,
    dedupeTitle: 'AstrBot 云机运维入口与全栈网关拓扑',
    allowRawToggle: true,
  })
  assert.ok(mdTree && mdTree.props && mdTree.props['data-cui-md'] === '1', 'Q6 CuiMarkdownBody renders [data-cui-md="1"]')
  assert.equal(findNode(mdTree, n => String(n.props?.className || '').includes('cui-md-h1')), null, 'Q6 dedupes matching first H1 title')
  assert.ok(findNode(mdTree, n => String(n.props?.className || '').includes('cui-md-h2')), 'Q6 renders H2 heading')
  const codeNodes = collectNodes(mdTree, n => n.type === 'code' && String(n.props?.className || '').includes('cui-md-code'))
  const codeTexts = codeNodes.map(n => nodeText(n))
  assert.ok(codeTexts.includes('6185') && codeTexts.includes('devin-proxy') && codeTexts.includes('devin-api'), 'Q6 handles adjacent & malformed double-backtick code spans: ' + JSON.stringify(codeTexts))
  assert.ok(findNode(mdTree, n => String(n.props?.className || '').includes('cui-md-codeblock')), 'Q6 renders fenced codeblock')
  assert.ok(findNode(mdTree, n => String(n.props?.className || '').includes('cui-md-table')), 'Q6 renders markdown table')
  assert.ok(findNode(mdTree, n => String(n.props?.className || '').includes('cui-md-quote')), 'Q6 renders blockquote')
  assert.ok(findNode(mdTree, n => n.props && n.props['data-cui-md-raw-toggle'] === '1'), 'Q6 exposes raw source toggle when markdown syntax exists')

  const safeLinks = collectNodes(mdTree, n => n.type === 'a')
  assert.equal(safeLinks.length, 1, 'Q6 renders only http/https/mailto links and strips javascript: link')
  assert.equal(safeLinks[0].props.href, 'https://example.com/wiki', 'Q6 preserves safe https href')

  // Verify all 4 CuiDocsListRenderer theme structures render native Markdown body
  for (const themeKey of ['linen', 'glass', 'prism', 'slate']) {
    const docsTree = itemRenderersMod.CuiDocsListRenderer({
      themeId: themeKey,
      docs: [{
        id: 'wiki-q6',
        _scope: 'global',
        dossierKind: 'wiki',
        title: 'AstrBot 云机运维入口与全栈网关拓扑',
        summary: '## 1. SSH 入口',
        tags: ['AstrBot', 'SSH'],
      }],
      detailsMap: {
        'wiki-q6': { body: sampleWikiMd },
      },
      expandedId: 'global:wiki-q6',
      isBoundSession: true,
      onToggleExpand: () => {},
      onRelay: () => {},
      onToggleDesktop: () => {},
      onEdit: () => {},
      onArchive: () => {},
    })
    assert.ok(findNode(docsTree, n => n.props && n.props['data-cui-md'] === '1'), `Q6 CuiDocsListRenderer (${themeKey}) renders CuiMarkdownBody`)
  }
  console.log('[Q6 PASS] Native Markdown parser, H1 dedupe, XSS guard, code tolerance & 4-theme doc render verified')
  console.log('V250_PRODUCTIVITY_POLISH_GATE OK (checks=Q1-Q6)')
} catch (err) {
  console.error('V250_PRODUCTIVITY_POLISH_GATE FAILED:', err)
  process.exit(1)
}
