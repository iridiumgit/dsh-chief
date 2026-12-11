/**
 * src/client/api/team-presets.js
 *
 * Client helpers for the "设置 → 团队预设" subpage. All calls go through the
 * single `action` endpoint (POST) or the `snapshot?view=team-presets` read view,
 * matching the frozen server contract in api-handlers-board.js.
 */

import { call } from './transport.js'

async function teamPresetAction(session, payload) {
  return call('action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ by: 'user', ...payload, session: session || '' }),
  }, { sessionBound: true })
}

/** Load the full team-preset view for the settings page. */
export async function loadTeamPresetView(sessionId) {
  const params = new URLSearchParams({ view: 'team-presets' })
  if (sessionId) params.set('session', sessionId)
  const result = await call('snapshot?' + params.toString())
  if (!result || !result.teamPresetView) throw new Error('团队预设暂不可用。')
  return result.teamPresetView
}

export function fetchTeamPresetModels(sessionId, provider = '') {
  return teamPresetAction(sessionId, { action: 'team.catalog.models', provider })
}

export function fetchTeamPresetEfforts(sessionId) {
  return teamPresetAction(sessionId, { action: 'team.catalog.efforts' })
}

export function saveTeamPreset(sessionId, preset, originalId, revision) {
  return teamPresetAction(sessionId, {
    action: 'team.preset.save',
    preset,
    originalId: originalId || '',
    revision,
  })
}

export function removeTeamPreset(sessionId, id, revision) {
  return teamPresetAction(sessionId, { action: 'team.preset.remove', id, revision })
}

export function exportTeamPreset(sessionId, id) {
  return teamPresetAction(sessionId, { action: 'team.preset.export', id })
}

export function importPreviewTeamPreset(sessionId, json, asName) {
  return teamPresetAction(sessionId, { action: 'team.preset.import', mode: 'preview', json, asName })
}

export function importTeamPreset(sessionId, { json, mode = 'new', asName = '', id = '', revision }) {
  return teamPresetAction(sessionId, { action: 'team.preset.import', json, mode, asName, id, revision })
}

export function restoreTeamPreset(sessionId, id, revision) {
  return teamPresetAction(sessionId, { action: 'team.preset.restore', id, revision })
}

export function saveTeamCategory(sessionId, category, revision) {
  return teamPresetAction(sessionId, { action: 'team.category.save', category, revision })
}

export function removeTeamCategory(sessionId, id, revision) {
  return teamPresetAction(sessionId, { action: 'team.category.remove', id, revision })
}
