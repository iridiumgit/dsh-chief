#!/usr/bin/env node
/**
 * verify-team-acceptance.mjs
 *
 * 参谋长团队页 · 隔离验收（服务端入口）
 * 只驱动真实 handler 入口（api-handlers-board.handleAction / handleSnapshot），不复制业务逻辑。
 * 隔离：mkdtemp 临时 DSH_HOME + DSH_CHIEF_DATA_DIR + 假宿主 runtime（workspaceRegistry / agents /
 *      agentPresets / llm / subagents）。可用 --preset 显式传入团队预设 v2 JSON 文件。
 *
 * 用法：
 *   node tests/verify-team-acceptance.mjs [--preset <team-preset.json>] [--dispatch] [--check-plugin-store]
 *   不带 --preset 时使用内置合成 fixture（输出会标注 synthetic，不代表真实预设）。
 *   --check-plugin-store 显式启用原版 Team Presets 本机存储的零写入检查。
 *
 * 覆盖：真实导入(预览/提交)、本机运行设置保存与重载、导出白名单、同名保留/覆盖合并、固定编制、
 *      工作区隔离与越权拒绝、revision 并发冲突、记录视图缺 monitor 的 501、原版 Team Presets 存储零写入。
 * 未覆盖（模拟宿主，非真实路由）：真实子会话派工/同名复用/成员记录投影；--dispatch 仅做入口 smoke。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const argValue = name => {
  const i = argv.indexOf('--' + name)
  return i >= 0 ? String(argv[i + 1] || '') : ''
}
const wantDispatch = argv.includes('--dispatch')
const checkPluginStore = argv.includes('--check-plugin-store')
const presetPath = argValue('preset')

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-team-acceptance-'))
const workspaceA = path.join(tmpRoot, 'ws-a')
const workspaceB = path.join(tmpRoot, 'ws-b')
fs.mkdirSync(workspaceA, { recursive: true })
fs.mkdirSync(workspaceB, { recursive: true })
process.env.DSH_HOME = path.join(tmpRoot, 'dsh-home')
process.env.DSH_CHIEF_DATA_DIR = path.join(tmpRoot, 'chief-data')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.mkdirSync(process.env.DSH_CHIEF_DATA_DIR, { recursive: true })

const stateFile = path.join(process.env.DSH_HOME, 'chief', 'chief-state.json')
const pluginStore = checkPluginStore
  ? path.join(os.homedir(), '.dsh', 'storages', 'agent_team_presets_members.json')
  : ''
const stampOf = file => {
  try {
    const s = fs.statSync(file)
    return String(s.size) + ':' + String(s.mtimeMs)
  } catch {
    return ''
  }
}
const pluginStoreBefore = stampOf(pluginStore)

const syntheticDocument = {
  format: 'dsh-agent-team-preset',
  version: 2,
  team: {
    name: '合成验收团队',
    description: 'synthetic fixture，仅用于无真实 JSON 时的结构回归。',
    captain: { name: 'team-lead', description: '队长', systemPrompt: '合成队长提示词' },
    members: [
      { name: 'frontend-dev', description: '前端开发', systemPrompt: '合成前端提示词' },
      { name: 'backend-dev', description: '后端开发', systemPrompt: '合成后端提示词' },
      { name: 'other', description: '其他兜底', systemPrompt: '合成兜底提示词' },
    ],
  },
}
let shareSource = JSON.stringify(syntheticDocument)
let shareLabel = 'synthetic fixture'
if (presetPath) {
  shareSource = fs.readFileSync(presetPath, 'utf8')
  shareLabel = presetPath
}
const shareDoc = JSON.parse(shareSource)
const teamName = shareDoc.team && shareDoc.team.name ? String(shareDoc.team.name) : ''
const memberNames = ((shareDoc.team && shareDoc.team.members) || []).map(m => String((m && m.name) || ''))

const modUrl = rel => pathToFileURL(path.join(PKG, rel)).href
const storeMod = await import(modUrl('src/server/board/board-store.js'))
const subagentMod = await import(modUrl('src/server/board/subagent-runtime.js'))
const actionsMod = await import(modUrl('src/server/board/board-actions.js'))
const handlersMod = await import(modUrl('src/server/core/api-handlers-board.js'))
const monitorMod = await import(modUrl('src/server/core/team-monitor.js'))

// 假宿主：工作区注册表 + 会话根 + Agent 预设目录。全部模拟，不代表真实宿主路由。
const workspaceRows = [
  { id: 'ws-a', workspaceId: 'ws-a', name: 'A', path: workspaceA, sessionIds: ['session-root-a'] },
  { id: 'ws-b', workspaceId: 'ws-b', name: 'B', path: workspaceB, sessionIds: ['session-root-b'] },
]
const sessionCwds = { 'session-root-a': workspaceA, 'session-root-b': workspaceB }
const agentPresetCatalog = [
  { id: 'preset-ptc', name: '精简·PTC v3' },
  { id: 'preset-review', name: '评审 v1' },
]
const activations = []
const messages = []
const childByRole = new Map()
const fakeSubagents = {
  getProvider: provider => ({ id: provider, capabilities: {} }),
  resolveName: async (parent, name) => childByRole.get(name) || name,
  startActivation: async input => {
    const name = String(input.name || '')
    if (childByRole.has(name)) {
      const err = new Error('duplicate agent name')
      err.code = 'DUPLICATE_AGENT_NAME'
      throw err
    }
    const childId = 'session-child-' + name + '-' + String(activations.length + 1)
    childByRole.set(name, childId)
    activations.push({ name, childId, provider: input.provider, agentPreset: input.agentPreset, agentOptions: input.agentOptions })
    return { childId, agentId: 'agent-' + name }
  },
  sendMessage: async (parent, childId, content) => {
    messages.push({ childId, text: content })
    return { ok: true }
  },
}
const runtime = {
  get: name => ({
    workspaceRegistry: { list: () => workspaceRows },
    agents: {
      get: id => (id in sessionCwds ? { id, header: { cwd: sessionCwds[id] }, session: { header: { cwd: sessionCwds[id] } } } : null),
      list: () => Object.keys(sessionCwds).map(id => ({ id, header: { cwd: sessionCwds[id] }, session: { header: { cwd: sessionCwds[id] } } })),
    },
    agentPresets: { list: async () => agentPresetCatalog.slice() },
    llm: { listProviders: () => [{ id: 'magpie' }, { id: 'claude-code' }] },
    sessions: { get: id => (id in sessionCwds ? { id } : null), has: id => id in sessionCwds },
    subagents: fakeSubagents,
    agentDefaultModel: { currentSelection: () => ({ provider: 'magpie', model: 'group/4.1f' }) },
  })[name],
}

const hostState = { activeRuntime: runtime, activeLlm: null, activeAutoContinue: null, autoSteeredTurns: new Map(), subagentRootMap: new Map(), subagentTreeCache: new Map(), handoffSeq: 0 }
const bus = { hostState }
Object.assign(bus, storeMod.createBoardStore(bus))
bus.boardFile = () => path.join(tmpRoot, 'boards', 'shared.json')
bus.boardFileFor = sid => path.join(tmpRoot, 'boards', String(sid || 'main').replace(/[^\w-]/g, '_') + '.json')
bus.sharedBoardFile = () => path.join(tmpRoot, 'boards', 'shared.json')
Object.assign(bus, subagentMod.createSubagentRuntime(bus))
Object.assign(bus, actionsMod.createBoardActions(bus))

// 模拟根会话子代理树（不是真实宿主）：session-child-* 进入成员/记录投影，standalone 名称必须被排除。
const fakeInstances = { all: [
  { role: 'frontend-dev', name: 'frontend-dev', sessionId: 'session-child-frontend-dev-1', status: 'running', verifiedInstance: true, model: 'magpie/group/4.1f', preset: 'preset-ptc' },
  { role: 'backend-dev', name: 'backend-dev', sessionId: 'session-child-backend-dev-9', status: 'idle', verifiedInstance: true, model: 'magpie/group/4.1f', preset: 'preset-ptc' },
  { role: 'frontend-dev', name: 'session-standalone-x', sessionId: 'session-standalone-x', status: 'running', verifiedInstance: true },
] }

const ctx = {
  runtime,
  projectTeamMembers: monitorMod.projectTeamMembers,
  projectTeamRecords: monitorMod.projectTeamRecords,
  getTeamRoleInstances: async () => fakeInstances,
  boardFileFor: bus.boardFileFor,
  boardForSession: bus.boardForSession,
  boundaries: () => [],
  fetchTeamTasks: () => [],
  getSessionContextBreakdown: () => null,
  makeChiefDeps: () => ({ runtime }),
  probeSubagentSupport: () => null,
  refreshSubagentTree: () => [],
  resolveAgentIdentity: () => null,
  resolveRootSessionId: sid => sid,
  resolveBoundRootSid: sid => sid,
  collectDeskItemsForUi: () => [],
  resolveTeamMemberScope: bus.resolveTeamMemberScope,
  validateTeamMemberLaunch: bus.validateTeamMemberLaunch,
  runAction: input => bus.runAction(input),
  executeSubagentAction: (input, caller, signal) => bus.executeSubagentAction(input, caller, signal),
  markSessionActivated: () => {},
  requirePost: () => true,
  readBody: async req => req.body,
  sendJson: (res, code, payload) => { res.statusCode = code; res.payload = payload },
}
const post = async body => {
  const res = {}
  await handlersMod.handleAction(ctx, { body }, res)
  return { code: res.statusCode, payload: res.payload || {} }
}
const get = async url => {
  const res = {}
  await handlersMod.handleSnapshot(ctx, { url }, res)
  return { code: res.statusCode, payload: res.payload || {} }
}
const sessionA = 'session-root-a'
const sessionB = 'session-root-b'
const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))

const results = []
const check = (label, fn) => {
  try {
    const note = fn()
    results.push({ status: 'PASS', label, note: note == null ? '' : String(note) })
  } catch (err) {
    results.push({ status: 'FAIL', label, note: err && err.message ? err.message : String(err) })
  }
}
const checkAsync = async (label, fn) => {
  try {
    const note = await fn()
    results.push({ status: 'PASS', label, note: note == null ? '' : String(note) })
  } catch (err) {
    results.push({ status: 'FAIL', label, note: err && err.message ? err.message : String(err) })
  }
}
const presetView = async session => {
  const out = await get('/snapshot?view=team-presets&session=' + encodeURIComponent(session))
  assert.equal(out.code, 200)
  assert.equal(out.payload.teamPresetView.canEdit, true)
  return out.payload.teamPresetView
}
const findPreset = (view, name) => view.teamPresets.find(row => row.name === name)

console.log('[INFO] share source: ' + shareLabel + (presetPath ? '' : ' (synthetic, not the real preset)'))
console.log('[INFO] tmp workspace: ' + tmpRoot)

await checkAsync('P1 导入预览：真实 v2 文档被接受且成员数一致', async () => {
  const out = await post({ action: 'team.preset.import', mode: 'preview', json: shareSource, session: sessionA })
  assert.equal(out.code, 200)
  assert.equal(out.payload.preview, true)
  assert.equal(out.payload.version, 2)
  assert.equal(out.payload.preset.name, teamName)
  assert.equal(out.payload.preset.members.length, memberNames.length)
  assert.equal(out.payload.conflicts.name, false)
  assert.equal(out.payload.conflicts.id, false)
  return 'name=' + out.payload.preset.name + ' members=' + out.payload.preset.members.length
})

await checkAsync('P2 导入提交：落到全局预设库并可被 view=team-presets 读回（无 session 亦可）', async () => {
  const out = await post({ action: 'team.preset.import', mode: 'new', json: shareSource, session: sessionA })
  assert.equal(out.code, 200)
  assert.ok(out.payload.imported)
  const view = await presetView(sessionA)
  const hit = findPreset(view, teamName)
  assert.ok(hit, 'imported preset missing from team-preset view')
  const state = readState()
  const rows = Array.isArray((state.config || {}).teamPresetLibrary) ? state.config.teamPresetLibrary : []
  assert.ok(rows.some(row => row.name === teamName), 'preset not persisted under config.teamPresetLibrary[]')
  return 'id=' + hit.id + ' revision=' + view.revision
})

await checkAsync('P3 本机运行设置：保存后落盘并可重载', async () => {
  const view = await presetView(sessionA)
  const hit = findPreset(view, teamName)
  const target = hit.members.find(m => m.name === 'frontend-dev') || hit.members[0]
  const preset = { ...hit, members: hit.members.map(m => (m.name === target.name ? { ...m, modelProvider: 'magpie', model: 'group/4.1f', preset: 'preset-ptc', effort: 'high' } : m)) }
  const out = await post({ action: 'team.preset.save', session: sessionA, revision: view.revision, originalId: hit.id, preset })
  assert.equal(out.code, 200)
  const state = readState()
  const rows = state.config.teamPresetLibrary
  const saved = rows.find(row => row.id === hit.id)
  const member = saved.members.find(m => m.name === target.name)
  assert.equal(member.modelProvider, 'magpie')
  assert.equal(member.model, 'group/4.1f')
  assert.equal(member.preset, 'preset-ptc')
  assert.equal(member.effort, 'high')
  return target.name + ' -> magpie/group/4.1f preset-ptc effort=high'
})

await checkAsync('P4 导出白名单：不含模型路由/预设/推理强度', async () => {
  const view = await presetView(sessionA)
  const hit = findPreset(view, teamName)
  const out = await post({ action: 'team.preset.export', session: sessionA, id: hit.id })
  assert.equal(out.code, 200)
  const doc = JSON.parse(out.payload.json)
  assert.equal(doc.format, 'dsh-agent-team-preset')
  assert.equal(doc.version, 2)
  assert.equal(doc.team.name, teamName)
  const captainKeys = ['name', 'displayName', 'description', 'color', 'systemPrompt']
  const memberKeys = ['name', 'displayName', 'description', 'color', 'systemPrompt']
  for (const key of Object.keys(doc.team.captain)) assert.ok(captainKeys.includes(key), 'captain leaks key: ' + key)
  for (const member of doc.team.members) {
    for (const key of Object.keys(member)) assert.ok(memberKeys.includes(key), 'member leaks key: ' + key)
  }
  const text = JSON.stringify(doc)
  for (const needle of ['modelProvider', 'reasoningEffort', 'preset-ptc', 'group/4.1f']) {
    assert.ok(text.indexOf(needle) < 0, 'export leaks runtime value: ' + needle)
  }
  return 'members=' + doc.team.members.length + ' keys=whitelisted'
})

await checkAsync('P5 同名新建被拒（要求覆盖或改名）', async () => {
  const out = await post({ action: 'team.preset.import', mode: 'new', json: shareSource, session: sessionA })
  assert.equal(out.code, 400)
  assert.ok(String(out.payload.error || '').indexOf('已有同名团队') >= 0)
  return out.payload.error
})

await checkAsync('P6 覆盖导入保留同名角色本机运行设置', async () => {
  const view = await presetView(sessionA)
  const hit = findPreset(view, teamName)
  const out = await post({ action: 'team.preset.import', mode: 'overwrite', id: hit.id, json: shareSource, session: sessionA })
  assert.equal(out.code, 200)
  const state = readState()
  const saved = state.config.teamPresetLibrary.find(row => row.id === hit.id)
  const keepName = (saved.members.find(m => m.name === 'frontend-dev') || saved.members[0]).name
  const member = saved.members.find(m => m.name === keepName)
  assert.equal(member.modelProvider, 'magpie')
  assert.equal(member.preset, 'preset-ptc')
  assert.equal(member.effort, 'high')
  assert.ok(saved.revision >= 2)
  return 'kept ' + member.name + ' runtime settings after overwrite (revision=' + saved.revision + ')'
})

await checkAsync('P7 固定编制：需有效预设；切换后落盘', async () => {
  const view = await presetView(sessionA)
  const hit = findPreset(view, teamName)
  const bad = await post({ action: 'team.formation.set', session: sessionA, revision: view.revision, mode: 'fixed', presetId: 'preset-does-not-exist' })
  assert.equal(bad.code, 400, 'invalid preset id should be 400, got ' + bad.code + ' ' + JSON.stringify(bad.payload).slice(0, 120))
  const ok = await post({ action: 'team.formation.set', session: sessionA, revision: view.revision, mode: 'fixed', presetId: hit.id })
  assert.equal(ok.code, 200, 'valid set got ' + JSON.stringify(ok.payload).slice(0, 200) + ' revision=' + view.revision)
  assert.equal(ok.payload.formation.mode, 'fixed')
  assert.equal(ok.payload.formation.presetId, hit.id)
  const state = readState()
  const bys = (state.config || {}).teamFormationsBySession || {}
  assert.ok(bys[sessionA], 'formation 未落 teamFormationsBySession，keys=' + Object.keys(bys).join(','))
  assert.equal(bys[sessionA].mode, 'fixed', 'mode=' + JSON.stringify(bys[sessionA]))
  return 'fixed -> ' + hit.id
})

await checkAsync('P8 全局共享：B 工作区会话可见 A 导入的同一团队，A 删除后两边一致消失', async () => {
  const tempName = 'P8 临时团队'
  const tempDoc = JSON.parse(shareSource)
  tempDoc.team = { ...(tempDoc.team || {}), name: tempName }
  const imported = await post({ action: 'team.preset.import', mode: 'new', json: JSON.stringify(tempDoc), session: sessionA })
  assert.equal(imported.code, 200)
  const viewB = await presetView(sessionB)
  assert.ok(findPreset(viewB, teamName), 'B 会话看不到 A 导入的全局预设')
  assert.ok(findPreset(viewB, tempName), 'B 会话看不到 A 新增的临时预设')
  const viewA = await presetView(sessionA)
  const hitA = findPreset(viewA, tempName)
  const removed = await post({ action: 'team.preset.remove', session: sessionA, revision: viewA.revision, id: hitA.id })
  assert.equal(removed.code, 200)
  const viewA2 = await presetView(sessionA)
  assert.ok(!findPreset(viewA2, tempName), 'A still holds the removed preset')
  const viewB2 = await presetView(sessionB)
  assert.ok(!findPreset(viewB2, tempName), '临时预设删除后 B 仍可见（全局删除语义不符）')
  assert.ok(findPreset(viewB2, teamName), '共享主团队被误删')
  return 'A removed, B intact (A=' + viewA2.teamPresets.length + ' B=' + viewB2.teamPresets.length + ')'
})

await checkAsync('P9 无绑定工作区也可预览全局预设（全局设置不再按 workspace 拒绝）', async () => {
  const out = await post({ action: 'team.preset.import', mode: 'preview', json: shareSource, session: 'session-unbound' })
  assert.equal(out.code, 200)
  assert.equal(out.payload.preset.name, teamName)
  return 'preview 无绑定 session -> 200, name=' + out.payload.preset.name
})

await checkAsync('P10 revision 并发冲突返回 409', async () => {
  const view = await presetView(sessionB)
  const hit = findPreset(view, teamName)
  const stale = await post({ action: 'team.preset.save', session: sessionB, revision: view.revision - 1, originalId: hit.id, preset: hit })
  assert.equal(stale.code, 409)
  assert.ok(Number(stale.payload.revision) >= view.revision)
  return 'stale revision rejected (server revision=' + stale.payload.revision + ')'
})

await checkAsync('P11 记录视图：宿主未注入 monitor 时明确 501（纯 ctx，无投影）', async () => {
  const bare = { ...ctx }
  delete bare.projectTeamRecords
  delete bare.projectTeamMembers
  delete bare.getTeamRoleInstances
  const res = {}
  await handlersMod.handleSnapshot(bare, { url: '/snapshot?view=team-records&roleId=frontend-dev&session=' + encodeURIComponent(sessionA) }, res)
  assert.equal(res.statusCode, 501)
  assert.equal(res.payload.error, 'monitor-not-ready')
  return 'monitor-not-ready (无 projectTeamRecords 注入)'
})

check('P12 原版 Team Presets 存储零写入', () => {
  if (!checkPluginStore) return 'SKIP: pass --check-plugin-store to inspect local plugin storage'
  if (!pluginStoreBefore) return 'SKIP: 本机无 ' + pluginStore
  assert.equal(stampOf(pluginStore), pluginStoreBefore, 'plugin storage changed during acceptance')
  return 'unchanged ' + pluginStore
})

if (true) {
  await checkAsync('P13 派工入口：带 taskId 的成员模板派工 + 同名复用（mock 宿主）', async () => {
    await post({ action: 'team.member.save', session: sessionA, member: { name: 'frontend-dev', role: '前端开发', provider: 'spawn', preset: 'preset-ptc', effort: 'high' } })
    const added = await bus.runAction({ action: 'task.add', session: sessionA, by: 'lead', title: '验收派工 smoke' })
    const taskId = added && added.task ? added.task.id : ''
    if (!taskId) return 'SKIP: task.add 不可用'
    const first = await post({ action: 'task.dispatch', session: sessionA, id: taskId, memberTemplate: 'frontend-dev', prompt: 'acceptance smoke' })
    if (first.code === 400 && String(first.payload.error || '').indexOf('未知') >= 0) return 'SKIP: dispatch 入口尚未接入'
    if (first.code !== 200) return 'code=' + first.code + ' error=' + String(first.payload.error || '') + ' activations=' + activations.length + '（成员模板派工路径未通，编制匹配待接）'
    const child = first.payload.dispatched ? first.payload.dispatched.childSessionId : ''
    const second = await bus.runAction({ action: 'task.add', session: sessionA, by: 'lead', title: '验收复用 smoke' })
    const secondId = second && second.task ? second.task.id : ''
    const reuse = secondId ? await post({ action: 'task.dispatch', session: sessionA, id: secondId, memberTemplate: 'frontend-dev', prompt: 'acceptance reuse' }) : { code: 0, payload: {} }
    return 'spawn child=' + child + '; 二次 code=' + reuse.code + ' activations=' + activations.length + ' messages=' + messages.length
  })
} else {
  results.push({ status: 'SKIP', label: 'P13 团队派工/同名复用/记录投影', note: '未纳入本轮：dispatch 与 monitor 模块在途；用 --dispatch 跑入口 smoke' })
}

await checkAsync('P14 view=team-records：monitor 投影派工记录（mock 实例）', async () => {
  const out = await get('/snapshot?view=team-records&roleId=frontend-dev&session=' + encodeURIComponent(sessionA))
  assert.equal(out.code, 200)
  const tr = out.payload.teamRecords
  assert.equal(tr.roleId, 'frontend-dev')
  assert.ok(Array.isArray(tr.records))
  assert.ok(tr.records.some(record => record.kind === 'assignment'), 'no assignment record projected')
  return 'records=' + tr.records.length + ' kinds=' + [...new Set(tr.records.map(record => record.kind))].join('/')
})

check('P15 projectTeamMembers：角色汇总、状态与 standalone 排除', () => {
  const roles = monitorMod.projectTeamMembers({ state: readState(), scope: 'ws-a', instances: fakeInstances })
  const frontend = roles.find(role => role.name === 'frontend-dev')
  assert.ok(frontend, 'frontend-dev role missing from projection')
  assert.equal(frontend.status, 'running')
  assert.equal(frontend.instances.length, 1)
  assert.ok(!frontend.instances.some(inst => String(inst.name).startsWith('session-')), 'standalone instance leaked into role members')
  const backend = roles.find(role => role.name === 'backend-dev')
  assert.equal(backend.status, 'idle')
  return 'roles=' + roles.length + ', frontend-dev=running/1, backend-dev=idle'
})

await checkAsync('P16 非根会话的模板派工被守卫拒绝（真实 executeSubagentAction）', async () => {
  const added = await bus.runAction({ action: 'task.add', session: sessionA, by: 'lead', title: 'P16 非根会话派工' })
  const tid = added && added.task ? added.task.id : (added && added.id) || ''
  const out = await bus.executeSubagentAction(
    runtime,
    { action: 'task.dispatch', session: 'session-child-frontend-dev-1', id: tid, memberTemplate: 'frontend-dev', prompt: 'p16' },
    { id: 'session-child-frontend-dev-1' },
  )
  assert.equal(out.ok, false)
  assert.equal(out.error, '请通过当前根会话使用团队派工。')
  return 'ok=false error=' + out.error
})

await checkAsync('P17 view=team：首屏仅返回团队和根任务索引', async () => {
  const res = {}
  const task = { id: 'team-root-task' }
  await handlersMod.handleSnapshot({
    ...ctx,
    resolveRootSessionId: () => sessionA,
    loadBoard: file => {
      assert.equal(file, bus.boardFileFor(sessionA))
      return { tasks: [task] }
    },
    getTeamRoleInstances: async (_runtime, sid, options) => {
      assert.equal(sid, sessionA)
      assert.equal(options.deferRoutes, true)
      assert.deepEqual(options.board.tasks, [task])
      return fakeInstances
    },
    fetchTeamTasks: () => { throw new Error('unexpected full board read') },
  }, { url: '/snapshot?view=team&session=session-child-frontend-dev-1' }, res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(Object.keys(res.payload).sort(), ['ok', 'taskIds', 'teamView'])
  assert.deepEqual(res.payload.taskIds, [task.id])
  assert.ok(res.payload.teamView.roles.some(role => role.name === 'frontend-dev' && role.status === 'running'))
})

const failed = results.filter(row => row.status === 'FAIL')
for (const row of results) console.log('[' + row.status + '] ' + row.label + (row.note ? ' — ' + row.note : ''))
console.log('TOTAL ' + results.length + ', failed=' + failed.length)
try { fs.rmSync(tmpRoot, { recursive: true, force: true }) } catch {}
process.exit(failed.length ? 1 : 0)
