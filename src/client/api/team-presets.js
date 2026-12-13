/**
 * src/client/api/team-presets.js
 *
 * Client helpers for the "设置 → 团队预设" subpage. All calls go through the
 * single `action` endpoint (POST) or the `snapshot?view=team-presets` read view,
 * matching the frozen server contract in api-handlers-board.js.
 */

import { call } from './transport.js'

function teamPresetAction(payload) {
  return call('action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ by: 'user', ...payload }),
  }, { instanceScoped: true })
}

/** Load the full team-preset view for the settings page. */
export async function loadTeamPresetView() {
  const result = await call('snapshot?view=team-presets', undefined, { instanceScoped: true })
  if (!result || !result.teamPresetView) throw new Error('团队预设暂不可用。')
  return result.teamPresetView
}

export function fetchTeamPresetModels(provider = '') {
  return teamPresetAction({ action: 'team.catalog.models', provider })
}

export function fetchTeamPresetEfforts() {
  return teamPresetAction({ action: 'team.catalog.efforts' })
}

export function saveTeamPreset(preset, originalId, revision) {
  return teamPresetAction({
    action: 'team.preset.save',
    preset,
    originalId: originalId || '',
    revision,
  })
}

export function removeTeamPreset(id, revision) {
  return teamPresetAction({ action: 'team.preset.remove', id, revision })
}

export function exportTeamPreset(id) {
  return teamPresetAction({ action: 'team.preset.export', id })
}

export function importPreviewTeamPreset(json, asName) {
  return teamPresetAction({ action: 'team.preset.import', mode: 'preview', json, asName })
}

export function importTeamPreset({ json, mode = 'new', asName = '', id = '', revision }) {
  return teamPresetAction({ action: 'team.preset.import', json, mode, asName, id, revision })
}

export function restoreTeamPreset(id, revision) {
  return teamPresetAction({ action: 'team.preset.restore', id, revision })
}

export function saveTeamCategory(category, revision) {
  return teamPresetAction({ action: 'team.category.save', category, revision })
}

export function removeTeamCategory(id, revision) {
  return teamPresetAction({ action: 'team.category.remove', id, revision })
}
