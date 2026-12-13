/**
 * Team preset records, formation and the share document (dsh-agent-team-preset).
 *
 * Storage lives in Chief state as INSTANCE-GLOBAL libraries plus a PER-SESSION
 * formation (shared across every DSH workspace):
 *   config.teamPresetLibrary                 preset[]
 *   config.teamPresetCategoriesGlobal        { id, name, builtin }[]
 *   config.teamPresetSuppressedGlobal        string[]  (removed builtin seeds)
 *   config.teamPresetRevision                number    (optimistic concurrency)
 *   config.teamMemberLibrary                 member[]
 *   config.teamFormationsBySession[sessionId] { mode: 'dynamic'|'fixed', presetId }
 * Legacy per-workspace maps (config.teamPresetLibraries[scope] etc.) are merged
 * into the global set once by state-schema normalizeState and preserved as a
 * read-back snapshot (config.teamStoresLegacySnapshot); old formations move to
 * config.teamFormationsLegacy and are never auto-activated.
 *
 * The shipped seeds are generated into team-preset-builtins.js from
 * dsh-agent-team-presets 0.4.0; the runtime never reads the installed plugin.
 * Model routes, reasoning effort, categories and Agent presets stay local:
 * they are neither exported nor accepted from a share document.
 */
import { BUILTIN_TEAM_PRESETS } from './team-preset-builtins.js'

export const TEAM_PRESET_FORMAT = 'dsh-agent-team-preset'
export const TEAM_PRESET_VERSION = 2
export const MAX_TRANSFER_CHARS = 512 * 1024
export const MAX_TRANSFER_MEMBERS = 64
export const MAX_PRESETS_PER_SCOPE = 64
export const FORMATION_MODES = ['dynamic', 'fixed']
export const DEFAULT_TEAM_CATEGORY = { id: 'plugin', name: '插件内置', builtin: true }

const METADATA_LIMITS = {
  summary: 500,
  tag: 64,
  tags: 30,
  useCase: 200,
  useCases: 20,
  quickPrompt: 500,
  quickPrompts: 20,
  notes: 2000,
  officialSkills: 16,
  metadataBytes: 16 * 1024,
}

const RESERVED_MEMBER_NAMES = /^(lead|agent|operator|user|human|chief)$|^session-/

function clampText(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function cleanName(v) {
  const name = typeof v === 'string' ? v.trim() : ''
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(name)) return ''
  if (RESERVED_MEMBER_NAMES.test(name) || name.endsWith('-')) return ''
  return name
}

export function normalizePresetMember(raw) {
  const name = cleanName(raw && raw.name)
  if (!name) return null
  const effort = typeof raw.effort === 'string' ? raw.effort.trim().slice(0, 32) : ''
  return {
    name,
    role: clampText(raw.role, 4000),
    prompt: clampText(raw.prompt, 4000),
    provider: raw.provider === 'fork' ? 'fork' : 'spawn',
    preset: clampText(raw.preset, 80),
    effort,
    displayName: clampText(raw.displayName, 80) || name,
    color: clampText(raw.color, 32),
    modelProvider: clampText(raw.modelProvider, 80),
    model: clampText(raw.model, 120),
  }
}

export function normalizePresetCaptain(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const name = cleanName(src.name) || 'team-lead'
  return {
    name,
    displayName: clampText(src.displayName, 80) || name,
    description: clampText(src.description, 500),
    color: clampText(src.color, 32),
    prompt: clampText(src.prompt, 4000),
    preset: clampText(src.preset, 80),
    modelProvider: clampText(src.modelProvider, 80),
    model: clampText(src.model, 120),
  }
}

function normalizeMetadata(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const out = {}
  out.summary = clampText(src.summary, METADATA_LIMITS.summary)
  out.categoryNote = clampText(src.categoryNote, 200)
  out.tags = Array.isArray(src.tags)
    ? [...new Set(src.tags.map(t => clampText(t, METADATA_LIMITS.tag)).filter(Boolean))].slice(0, METADATA_LIMITS.tags)
    : []
  out.useCases = Array.isArray(src.useCases)
    ? src.useCases.map(u => clampText(u, METADATA_LIMITS.useCase)).filter(Boolean).slice(0, METADATA_LIMITS.useCases)
    : []
  out.quickPrompts = Array.isArray(src.quickPrompts)
    ? src.quickPrompts.map(q => clampText(q, METADATA_LIMITS.quickPrompt)).filter(Boolean).slice(0, METADATA_LIMITS.quickPrompts)
    : []
  out.notes = clampText(src.notes, METADATA_LIMITS.notes)
  if (JSON.stringify(out).length > METADATA_LIMITS.metadataBytes) {
    out.notes = out.notes.slice(0, 500)
    out.useCases = out.useCases.slice(0, 5)
    out.quickPrompts = out.quickPrompts.slice(0, 5)
  }
  return out
}

function normalizeOfficialSkills(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .map(s => ({
      skillId: clampText(s && s.skillId, 120),
      roleName: clampText(s && s.roleName, 64),
    }))
    .filter(s => s.skillId)
    .slice(0, METADATA_LIMITS.officialSkills)
}

export function normalizeTeamPreset(raw, { keepId = true } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const name = clampText(src.name, 80)
  if (!name) return null
  const members = (Array.isArray(src.members) ? src.members : [])
    .map(normalizePresetMember)
    .filter(Boolean)
  const deduped = [...new Map(members.map(m => [m.name, m])).values()].slice(0, MAX_TRANSFER_MEMBERS)
  const id = keepId && /^[a-z0-9][a-z0-9-]{0,63}$/i.test(String(src.id || '').trim())
    ? String(src.id).trim()
    : 'preset-' + Math.random().toString(36).slice(2, 10)
  return {
    id,
    name,
    description: clampText(src.description, 500),
    category: clampText(src.category, 64),
    metadata: normalizeMetadata(src.metadata),
    officialSkills: normalizeOfficialSkills(src.officialSkills),
    captain: normalizePresetCaptain(src.captain),
    members: deduped,
    builtin: src.builtin === true,
    revision: Number.isFinite(Number(src.revision)) ? Math.max(0, Math.trunc(Number(src.revision))) : 0,
  }
}

export function normalizePresetCategory(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const name = clampText(src.name, 64)
  if (!name) return null
  const id = /^[a-z0-9][a-z0-9-]{0,63}$/i.test(String(src.id || '').trim())
    ? String(src.id).trim()
    : 'cat-' + Math.random().toString(36).slice(2, 10)
  return { id, name, builtin: src.builtin === true }
}

export function normalizeTeamFormation(raw, presets = []) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const mode = FORMATION_MODES.includes(src.mode) ? src.mode : 'dynamic'
  const presetId = clampText(src.presetId, 64)
  if (mode === 'fixed') {
    const hit = presets.find(p => p.id === presetId)
    if (!hit) return { mode: 'dynamic', presetId: '' }
    return { mode, presetId }
  }
  return { mode: 'dynamic', presetId: '' }
}

/** Append shipped presets the scope does not hold yet; never overwrites a stored one. */
export function seedBuiltinPresets(rows, suppressed = []) {
  const list = Array.isArray(rows) ? rows.slice() : []
  const skip = new Set(Array.isArray(suppressed) ? suppressed : [])
  ;(BUILTIN_TEAM_PRESETS || []).forEach(seed => {
    if (skip.has(seed.id)) return
    if (!list.some(row => row.id === seed.id)) list.push(JSON.parse(JSON.stringify(seed)))
  })
  return list
}

export function builtinTeamPresetSeed(id) {
  const hit = (BUILTIN_TEAM_PRESETS || []).find(row => row.id === id)
  return hit ? JSON.parse(JSON.stringify(hit)) : null
}

export function findTeamPreset(rows, id) {
  return (Array.isArray(rows) ? rows : []).find(row => row.id === id) || null
}

/** Canonical share document: whitelisted fields only, never model routes or tool policy. */
export function presetToTransferDocument(preset) {
  const p = normalizeTeamPreset(preset)
  if (!p) throw new Error('团队预设数据不完整。')
  const captain = {
    name: p.captain.name,
    displayName: p.captain.displayName,
    description: p.captain.description,
    color: p.captain.color,
    systemPrompt: p.captain.prompt,
  }
  const team = {
    name: p.name,
    description: p.description,
    captain,
    members: p.members.map(m => ({
      name: m.name,
      displayName: m.displayName,
      description: m.role,
      color: m.color,
      systemPrompt: m.prompt,
    })),
  }
  if (p.category) team.category = p.category
  if (Object.keys(p.metadata).length) team.metadata = p.metadata
  const doc = { format: TEAM_PRESET_FORMAT, version: TEAM_PRESET_VERSION, team }
  if (p.officialSkills.length) doc.officialSkills = p.officialSkills
  return doc
}

const FORBIDDEN_ROUTE_KEYS = ['model', 'provider', 'reasoningEffort', 'modelProvider', 'toolMode', 'tools']

function assertNoRouteKeys(node) {
  for (const key of FORBIDDEN_ROUTE_KEYS) {
    if (node && typeof node === 'object' && Object.hasOwn(node, key)) {
      throw new Error('分享文档不能携带模型路由或工具权限；这些设置只保留在本机。')
    }
  }
}

/** Parse a v1/v2 share document; rejects bad formats instead of silently degrading. */
export function parsePresetTransfer(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '分享内容为空。' }
  if (text.length > MAX_TRANSFER_CHARS) return { ok: false, error: '分享文件超过 512KB 上限。' }
  let doc
  try {
    doc = JSON.parse(text)
  } catch {
    return { ok: false, error: '分享内容不是有效的 JSON。' }
  }
  if (!doc || typeof doc !== 'object') return { ok: false, error: '分享内容必须是 JSON 对象。' }
  if (doc.format !== TEAM_PRESET_FORMAT) return { ok: false, error: '不是团队预设文件（format 不匹配）。' }
  if (Number(doc.version) !== 1 && Number(doc.version) !== 2) {
    return { ok: false, error: '不支持的预设版本：' + String(doc.version) }
  }
  if (Number(doc.version) === 2 && doc.team && doc.team.members && doc.team.members.length > MAX_TRANSFER_MEMBERS) {
    return { ok: false, error: '成员数量超过 64 上限。' }
  }
  const team = doc.team
  if (!team || typeof team !== 'object') return { ok: false, error: '缺少 team 段。' }
  // v2 keeps the roster under team.*; v1 documents carry the same team block.
  const captainSrc = team.captain || doc.captain
  if (!captainSrc || typeof captainSrc !== 'object') return { ok: false, error: '缺少 captain 段。' }
  try {
    assertNoRouteKeys(team)
    assertNoRouteKeys(captainSrc)
    const members = Array.isArray(team.members) ? team.members : []
    members.forEach(assertNoRouteKeys)
    const names = members.map(m => String((m && m.name) || '').trim().toLowerCase()).filter(Boolean)
    if (new Set(names).size !== names.length) return { ok: false, error: '存在重复角色。' }
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : '分享文档包含不允许的字段。' }
  }
  const raw = {
    name: team.name,
    description: team.description,
    category: team.category,
    metadata: team.metadata,
    officialSkills: doc.officialSkills,
    captain: {
      name: captainSrc.name,
      displayName: captainSrc.displayName,
      description: captainSrc.description,
      color: captainSrc.color,
      prompt: captainSrc.systemPrompt,
    },
    members: (Array.isArray(team.members) ? team.members : []).map(m => ({
      name: m.name,
      role: m.description,
      prompt: m.systemPrompt,
      displayName: m.displayName,
      color: m.color,
      provider: 'spawn',
      preset: '',
      effort: '',
    })),
  }
  const preset = normalizeTeamPreset(raw, { keepId: false })
  if (!preset) return { ok: false, error: '团队名称或成员格式不合法。' }
  const seen = new Set()
  for (const m of preset.members) {
    if (seen.has(m.name)) return { ok: false, error: '存在重复角色：' + m.name }
    seen.add(m.name)
  }
  if (preset.members.length === 0) return { ok: false, error: '至少需要一个成员角色。' }
  return { ok: true, preset, version: Number(doc.version) }
}

/** Overwriting keeps the local runtime settings of same-named roles. */
export function mergePresetPreservingRuntime(next, prev) {
  const fresh = normalizeTeamPreset(next)
  if (!fresh) return null
  const old = normalizeTeamPreset(prev)
  if (!old) return fresh
  const carry = row => ({
    provider: row.provider,
    preset: row.preset,
    effort: row.effort,
    modelProvider: row.modelProvider,
    model: row.model,
  })
  const byName = new Map(old.members.map(m => [m.name, m]))
  fresh.members = fresh.members.map(m => {
    const hit = byName.get(m.name)
    return hit ? { ...m, ...carry(hit) } : m
  })
  fresh.captain = { ...fresh.captain, ...carry(old.captain) }
  fresh.revision = old.revision + 1
  return fresh
}
