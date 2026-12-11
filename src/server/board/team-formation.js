/**
 * team-formation.js
 *
 * Team formation (dynamic vs fixed roster) resolution for the Chief team tab.
 *
 * Pure configuration-side helpers that turn the persisted workspace formation
 * and team-preset store into a normalized "role roster" the dispatch boundary
 * and the team page both consume. Runtime instance binding (role -> live subagent
 * sessions) is derived separately by subagent-runtime.js (getTeamRoleInstances);
 * this module only needs the set of role names that currently have an instance so
 * the dynamic view can report "included" roles.
 *
 * The persisted read seam is intentionally tolerant:
 *   - Prefer state-schema exports getWorkspaceTeamFormation / getWorkspaceTeamPresets
 *     when the presets module provides them (frozen cross-task contract).
 *   - Otherwise fall back to reading state.config.teamFormations / state.config.teamPresets
 *     directly, so this module keeps working before/after that module lands.
 */

import {
  getTeamMembers,
} from '../core/state-schema.js'
import * as stateSchema from '../core/state-schema.js'

export const TEAM_OTHER_ROLE = 'other'
const RESERVED_ROLE = /^(lead|agent|operator|user|human|chief)$/

/** Normalize a possibly-empty string. */
function s(value) {
  return typeof value === 'string' ? value : ''
}

/** Sanitize a role name into the member-template name charset. */
export function sanitizeRoleName(raw) {
  let clean = s(raw)
    .trim()
    .split('/')
    .pop()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '')
  if (!clean || RESERVED_ROLE.test(clean) || clean.startsWith('session-')) clean = 'worker'
  if (!/^[a-z]/.test(clean)) clean = 'w-' + clean
  return clean
}

/** Split a composite model reference ("provider/model") into parts. */
function splitModelRef(ref) {
  const raw = s(ref).trim()
  if (!raw) return { modelProvider: '', model: '' }
  const slash = raw.indexOf('/')
  if (slash <= 0 || slash === raw.length - 1) return { modelProvider: '', model: raw }
  return { modelProvider: raw.slice(0, slash), model: raw.slice(slash + 1) }
}

/**
 * Normalize one roster member into the RoleView shape the UI and dispatch share.
 * Accepts the Chief member-template shape {name,role,prompt,provider,preset,effort}
 * extended with {displayName,color,modelProvider,model} (and tolerates a raw
 * imported preset entry using description/systemPrompt/modelRef aliases).
 */
export function normalizeRoleView(raw, extra = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const name = sanitizeRoleName(src.name)
  if (!name) return null
  const modelRefSplit = src.model || src.modelProvider ? {} : splitModelRef(src.modelRef || src.model)
  const displayName = s(src.displayName) || s(src.role) || name
  return {
    name,
    role: s(src.role) || s(src.description) || displayName,
    displayName,
    color: s(src.color),
    provider: src.provider === 'fork' ? 'fork' : 'spawn',
    preset: s(src.preset),
    effort: s(src.effort),
    modelProvider: s(src.modelProvider) || modelRefSplit.modelProvider || '',
    model: s(src.model) && !s(src.modelProvider) ? '' : s(src.model) || modelRefSplit.model || '',
    prompt: s(src.prompt) || s(src.systemPrompt) || '',
    other: Boolean(src.other) || name === TEAM_OTHER_ROLE,
    status: extra.status === 'active' ? 'active' : 'pending',
  }
}

/** The synthetic `other` fallback role used when a fixed preset lacks one. */
export function synthesizeOtherRole() {
  return {
    name: TEAM_OTHER_ROLE,
    role: '其他',
    displayName: '其他 / Other',
    color: '',
    provider: 'spawn',
    preset: '',
    effort: '',
    modelProvider: '',
    model: '',
    prompt: '承接不属于团队预设任何角色职责范围的任务，按任务要求完成并汇报，不套用专业角色约束。',
    other: true,
    status: 'pending',
  }
}

/** Synthesize an on-demand role template for a dynamic-mode match the library lacks. */
export function synthesizeDynamicRole(rawName, requestedLabel) {
  const name = sanitizeRoleName(rawName)
  const label = s(requestedLabel).trim() || name
  return {
    name,
    role: label,
    displayName: label,
    color: '',
    provider: 'spawn',
    preset: '',
    effort: '',
    modelProvider: '',
    model: '',
    prompt: '按任务要求独立完成工作，沿用项目约定，验证结果并汇报改动与证据。',
    other: false,
    synthesized: true,
    status: 'pending',
  }
}

/** Read the persisted formation for a workspace scope (tolerant seam). */
export function getWorkspaceTeamFormation(state, scope) {
  if (typeof stateSchema.getWorkspaceTeamFormation === 'function') {
    try {
      const raw = stateSchema.getWorkspaceTeamFormation(state, scope)
      if (raw && typeof raw === 'object' && typeof raw.mode === 'string') {
        return { mode: raw.mode === 'fixed' ? 'fixed' : 'dynamic', presetId: s(raw.presetId) }
      }
    } catch {}
  }
  const map = state && state.config && state.config.teamFormations
  const entry = scope && map && typeof map === 'object' && Object.hasOwn(map, scope) ? map[scope] : null
  return {
    mode: entry && entry.mode === 'fixed' ? 'fixed' : 'dynamic',
    presetId: entry && typeof entry.presetId === 'string' ? entry.presetId : '',
  }
}

/** Read the team presets for a workspace scope (tolerant seam). */
export function getWorkspaceTeamPresets(state, scope) {
  if (typeof stateSchema.getWorkspaceTeamPresets === 'function') {
    try {
      const rows = stateSchema.getWorkspaceTeamPresets(state, scope)
      if (Array.isArray(rows)) return rows
    } catch {}
  }
  const cfg = state && state.config
  if (cfg && cfg.teamPresetLibraries && scope && Array.isArray(cfg.teamPresetLibraries[scope])) {
    return cfg.teamPresetLibraries[scope]
  }
  if (cfg && Array.isArray(cfg.teamPresets)) return cfg.teamPresets
  return []
}

/** Extract a normalized member list from one preset entry (tolerant of shape). */
function presetMembers(preset) {
  const rows = preset && Array.isArray(preset.members) ? preset.members : []
  return rows.map(row => normalizeRoleView(row)).filter(Boolean)
}

/** Dedupe role views by name, first occurrence wins. */
function dedupeByName(views) {
  const seen = new Set()
  const out = []
  for (const view of views) {
    if (!view || seen.has(view.name)) continue
    seen.add(view.name)
    out.push(view)
  }
  return out
}

/**
 * Resolve the roster for a workspace scope.
 *
 * @param {object} state normalized Chief state
 * @param {string} scope workspace scope id
 * @param {{ instancesByRole?: Record<string, unknown> }} [opts]
 *   instancesByRole: role names that currently own >=1 live subagent instance.
 * @returns {{
 *   mode: 'dynamic'|'fixed', presetId: string, preset: object|null, fixed: boolean,
 *   roleLibrary: object[], includedRoles: object[], roles: object[],
 *   byName: Map<string, object>, other: object
 * }}
 */
export function resolveTeamRoster(state, scope, opts = {}) {
  const formation = getWorkspaceTeamFormation(state, scope)
  const presets = getWorkspaceTeamPresets(state, scope)
  const legacy = getTeamMembers(state, scope).map(row => normalizeRoleView(row)).filter(Boolean)
  const instanceRoles = opts && opts.instancesByRole && typeof opts.instancesByRole === 'object'
    ? Object.keys(opts.instancesByRole)
    : []
  const instanceSet = new Set(instanceRoles)

  const selectedPreset = formation.presetId
    ? presets.find(p => p && s(p.id) === formation.presetId) || null
    : null
  const fixed = formation.mode === 'fixed' && Boolean(selectedPreset)

  if (fixed) {
    const roster = dedupeByName(presetMembers(selectedPreset))
    if (!roster.some(view => view.name === TEAM_OTHER_ROLE)) roster.push(synthesizeOtherRole())
    const roles = roster.map(view => ({
      ...view,
      status: instanceSet.has(view.name) ? 'active' : 'pending',
    }))
    const other = roles.find(view => view.other) || synthesizeOtherRole()
    const byName = new Map(roles.map(view => [view.name, view]))
    return {
      mode: 'fixed',
      presetId: formation.presetId,
      preset: { id: s(selectedPreset.id), name: s(selectedPreset.name) },
      fixed: true,
      roleLibrary: roles.slice(),
      includedRoles: roles.filter(view => view.status === 'active'),
      roles,
      byName,
      other,
    }
  }

  // Dynamic: the role library is every preset role plus the legacy member
  // templates; "included" roles are those the workspace already admitted.
  const libraryCandidates = []
  for (const preset of presets) {
    if (!preset || preset.disabled) continue
    libraryCandidates.push(...presetMembers(preset))
  }
  libraryCandidates.push(...legacy)
  const roleLibrary = dedupeByName(libraryCandidates).map(view => ({
    ...view,
    status: instanceSet.has(view.name) ? 'active' : 'pending',
  }))
  const includedRoles = roleLibrary.filter(view => view.status === 'active')
  const byName = new Map(roleLibrary.map(view => [view.name, view]))
  return {
    mode: 'dynamic',
    presetId: formation.presetId,
    preset: null,
    fixed: false,
    roleLibrary,
    includedRoles,
    roles: includedRoles.slice(),
    byName,
    other: roleLibrary.find(view => view.other) || synthesizeOtherRole(),
  }
}

/**
 * Decide which roster role should handle a dispatch request, enforcing the
 * fixed-roster boundary and dynamic on-demand creation.
 *
 * @param {object} roster result of resolveTeamRoster
 * @param {{ requested?: string, taskSubagent?: string }} input
 * @returns {{ member: object|null, requested: string, bypassed: boolean, reason: string, synthesized: boolean }}
 */
export function selectDispatchMember(roster, input = {}) {
  const requested = s(input.requested).trim()
  const taskSubagent = s(input.taskSubagent).trim()
  const rosterNames = roster.byName

  if (roster.fixed) {
    // Original-task continuation: the task is already bound to a roster role.
    if (taskSubagent && rosterNames.has(taskSubagent)) {
      return { member: rosterNames.get(taskSubagent), requested, bypassed: false, reason: 'task-continuation', synthesized: false }
    }
    if (requested && rosterNames.has(requested)) {
      return { member: rosterNames.get(requested), requested, bypassed: false, reason: 'roster-match', synthesized: false }
    }
    // Anything outside the selected roster funnels to `other`; no agent/param
    // may widen the roster.
    const other = roster.other || synthesizeOtherRole()
    return {
      member: other,
      requested,
      bypassed: Boolean(requested) && requested !== other.name,
      reason: requested ? 'roster-miss->other' : 'no-match->other',
      synthesized: !rosterNames.has(other.name),
    }
  }

  // Dynamic: honour an explicit library match, else keep the original bound
  // role, else create an on-demand template only when the caller explicitly
  // asked for a member (memberTemplate). A bare free-form target keeps the
  // legacy native-dispatch path so old callers are unaffected.
  if (requested && rosterNames.has(requested)) {
    return { member: rosterNames.get(requested), requested, bypassed: false, reason: 'library-match', synthesized: false }
  }
  if (taskSubagent && rosterNames.has(taskSubagent)) {
    return { member: rosterNames.get(taskSubagent), requested, bypassed: false, reason: 'task-continuation', synthesized: false }
  }
  if (requested && input.allowSynthesize) {
    return {
      member: synthesizeDynamicRole(requested, requested),
      requested,
      bypassed: false,
      reason: 'dynamic-create',
      synthesized: true,
    }
  }
  return { member: null, requested, bypassed: false, reason: 'no-request', synthesized: false }
}

export const __teamFormationInternals = { presetMembers, dedupeByName, splitModelRef }
