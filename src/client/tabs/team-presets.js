/**
 * src/client/tabs/team-presets.js
 *
 * "设置 → 团队预设" three-layer editor (list → 编制 → 角色/成员编辑).
 * Preserves the Team Presets flow from the approved prototype and adds local
 * model / reasoning-effort / Agent-preset configuration per member.
 *
 * Styling intentionally reuses the ORIGINAL chief settings primitives so the page
 * looks native: AccCard (cards), .dnb-cell rows (+ .dnb-row-actions), .dnb-input /
 * select.dnb-input / .dnb-area (form controls), .dnb-tts-field-grid (form grid),
 * .dnb-primary-btn / .dnb-mini-btn / .dnb-pill (buttons). No bespoke CSS block.
 */

import { React, h } from '../react-runtime.js'
import { bi } from '../i18n.js'
import { AccCard } from '../components/common.js'
import {
  loadTeamPresetView,
  fetchTeamPresetModels,
  fetchTeamPresetEfforts,
  saveTeamPreset,
  removeTeamPreset,
  exportTeamPreset,
  importPreviewTeamPreset,
  importTeamPreset,
  restoreTeamPreset,
  saveTeamCategory,
  removeTeamCategory,
} from '../api/team-presets.js'
// Reuse the server's static builtin seed (pure data, no Node deps) so the restore
// menu can list every builtin — including ones already removed/suppressed server-side.
import { BUILTIN_TEAM_PRESETS } from '../../server/core/team-preset-builtins.js'

const TP_EFFORT_FALLBACK = ['off', 'low', 'medium', 'high', 'xhigh']
const TP_BUILTIN_CATALOG = (BUILTIN_TEAM_PRESETS || []).map(p => ({ id: p.id, name: p.name }))

function teamPresetClone(value) {
  try { return JSON.parse(JSON.stringify(value)) } catch { return null }
}

function teamPresetBlank() {
  return {
    id: '',
    name: '',
    description: '',
    category: '',
    captain: { name: 'team-lead', displayName: 'team-lead', description: '', color: '', prompt: '', preset: '', modelProvider: '', model: '' },
    members: [],
    builtin: false,
    revision: 0,
  }
}

function teamPresetBlankMember() {
  return { name: '', role: '', prompt: '', provider: 'spawn', preset: '', effort: '', displayName: '', color: '', modelProvider: '', model: '' }
}

function teamPresetMatches(preset, filters) {
  if (filters.scope === 'builtin' && !preset.builtin) return false
  if (filters.scope === 'custom' && preset.builtin) return false
  if (filters.category && preset.category !== filters.category) return false
  const q = String(filters.search || '').trim().toLowerCase()
  if (q) {
    const hay = [preset.name, preset.description].concat((preset.members || []).map(m => m.role || m.name)).join(' ').toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

/** Native form field: small label above a control (matches settings.js pattern). */
function TpField({ label, children }) {
  return h('div', null,
    h('div', { style: { fontSize: 11.5, fontWeight: 500, color: 'var(--dnb-text-2)', marginBottom: 5 } }, label),
    children)
}

const TP_FLEX_ROW = { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }

export function TeamPresetsSettings({ view }) {
  const session = (view && view.sessionId) || ''
  const [state, setState] = React.useState({ status: 'loading', error: '', data: null })
  const [route, setRoute] = React.useState({ name: 'list' })
  const [draft, setDraft] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const [filters, setFilters] = React.useState({ scope: 'all', category: '', search: '' })
  const [catalog, setCatalog] = React.useState({ models: [], efforts: TP_EFFORT_FALLBACK })
  const [exportState, setExportState] = React.useState(null)
  const [importState, setImportState] = React.useState(null)
  const [categoryOpen, setCategoryOpen] = React.useState(false)
  const [categoryName, setCategoryName] = React.useState('')
  const [restoreId, setRestoreId] = React.useState('')

  const reload = async () => {
    setState(s => ({ ...s, status: 'loading', error: '' }))
    try {
      const data = await loadTeamPresetView(session)
      setState({ status: 'ready', error: '', data })
      return data
    } catch (err) {
      setState({ status: 'error', error: (err && err.message) || String(err), data: null })
      return null
    }
  }

  React.useEffect(() => { void reload() }, [session])
  React.useEffect(() => {
    if (!session) return
    void fetchTeamPresetModels(session, '').then(r => {
      if (r && Array.isArray(r.models)) setCatalog(c => ({ ...c, models: r.models }))
    }).catch(() => {})
    void fetchTeamPresetEfforts(session).then(r => {
      if (r && Array.isArray(r.efforts) && r.efforts.length) setCatalog(c => ({ ...c, efforts: r.efforts }))
    }).catch(() => {})
  }, [session])

  const data = state.data
  const presets = (data && data.teamPresets) || []
  const categories = (data && data.categories) || []
  const agentPresets = (data && data.agentPresets) || []
  const providers = (data && data.providers) || []
  const revision = data ? data.revision : 0
  const canEdit = Boolean(data && data.canEdit && session)
  const presentBuiltinIds = new Set(presets.filter(p => p.builtin).map(p => p.id))

  const run = async (fn, successMsg) => {
    setBusy(true); setNotice(''); setState(s => ({ ...s, error: '' }))
    try {
      const result = await fn()
      if (successMsg) setNotice(successMsg)
      return result
    } catch (err) {
      setState(s => ({ ...s, error: (err && err.message) || String(err) }))
      return null
    } finally {
      setBusy(false)
    }
  }

  const openPreset = (preset) => {
    setDraft(teamPresetClone(preset))
    setRoute({ name: 'preset', presetId: preset.id })
    setNotice('')
  }

  const startNewTeam = () => {
    setDraft(teamPresetBlank())
    setRoute({ name: 'new' })
    setNotice('')
  }

  const duplicatePreset = (preset) => {
    const clone = teamPresetClone(preset) || teamPresetBlank()
    clone.id = ''
    clone.builtin = false
    clone.name = (preset.name || '') + bi(' 副本', ' copy')
    setDraft(clone)
    setRoute({ name: 'new' })
    setNotice('')
  }

  const cancelDraft = () => { setDraft(null); setRoute({ name: 'list' }) }

  const saveDraft = async () => {
    if (!draft) return
    const members = (draft.members || []).filter(m => String(m.name || '').trim())
    const payload = { ...draft, members }
    const originalId = route.name === 'new' ? '' : (draft.id || route.presetId || '')
    const result = await run(() => saveTeamPreset(session, payload, originalId, revision), bi('团队预设已保存。', 'Team preset saved.'))
    if (result) {
      await reload()
      setDraft(null)
      setRoute({ name: 'list' })
    }
  }

  const updateDraftField = (field, value) => setDraft(d => ({ ...d, [field]: value }))
  const patchMember = (index, fields) => setDraft(d => {
    const members = (d.members || []).slice()
    members[index] = { ...members[index], ...fields }
    return { ...d, members }
  })
  const updateMember = (index, field, value) => patchMember(index, {
    [field]: value, ...(field === 'provider' && value === 'fork' ? { preset: '' } : {}),
  })
  const addMember = () => setDraft(d => ({ ...d, members: (d.members || []).concat([teamPresetBlankMember()]) }))
  const removeMember = (index) => setDraft(d => ({ ...d, members: (d.members || []).filter((_, i) => i !== index) }))

  const doExport = (preset) => run(async () => {
    const result = await exportTeamPreset(session, preset.id)
    if (result) setExportState({ name: result.name || preset.name, json: result.json || '' })
    return result
  })

  const doDelete = (preset) => run(async () => {
    const result = await removeTeamPreset(session, preset.id, revision)
    if (result) { await reload(); setNotice(bi('已删除团队预设。', 'Preset deleted.')) }
    return result
  })

  const doRestoreSelected = () => run(async () => {
    const id = String(restoreId || '').trim()
    if (!id) return null
    const result = await restoreTeamPreset(session, id, revision)
    if (result) { await reload(); setRestoreId(''); setNotice(bi('已恢复内置预设。', 'Builtin preset restored.')) }
    return result
  })

  const startImport = (json) => run(async () => {
    const result = await importPreviewTeamPreset(session, json, '')
    if (result && result.preset) {
      setImportState({ json, preview: result.preset, version: result.version, conflicts: result.conflicts || {}, asName: '', mode: 'new' })
    }
    return result
  })

  const confirmImport = async () => {
    if (!importState) return
    const result = await run(() => importTeamPreset(session, {
      json: importState.json, mode: importState.mode, asName: importState.asName,
      id: (importState.conflicts && importState.conflicts.id) ? importState.preview.id : '', revision,
    }), bi('团队预设已导入。', 'Preset imported.'))
    if (result) { await reload(); setImportState(null); setRoute({ name: 'list' }) }
  }

  const addCategory = () => run(async () => {
    const name = String(categoryName || '').trim()
    if (!name) return null
    const result = await saveTeamCategory(session, { name }, revision)
    if (result) { setCategoryName(''); await reload() }
    return result
  })

  const dropCategory = (id) => run(async () => {
    const result = await removeTeamCategory(session, id, revision)
    if (result) await reload()
    return result
  })

  const errorLine = state.error
    ? h('div', { role: 'alert', style: { color: 'var(--dnb-coral)', fontSize: 11.5, padding: '2px 2px 4px' } }, state.error)
    : null
  const noticeLine = notice
    ? h('div', { role: 'status', className: 'dnb-text-3', style: { fontSize: 11.5, padding: '2px 2px 4px', color: 'var(--dnb-text-3)'} }, notice)
    : null

  // ---- Layer A: preset list ----
  if (route.name === 'list') {
    const visible = presets.filter(p => teamPresetMatches(p, filters))

    const toolbar = h('div', { style: { ...TP_FLEX_ROW, paddingBottom: 8 } },
      h('button', { type: 'button', className: 'dnb-primary-btn', disabled: !canEdit, onClick: startNewTeam }, bi('新建团队', 'New team')),
      h('label', { className: 'dnb-mini-btn', style: { cursor: canEdit ? 'pointer' : 'default' } },
        bi('导入预设', 'Import preset'),
        h('input', {
          type: 'file', accept: '.json,application/json', style: { display: 'none' }, disabled: !canEdit,
          onChange: event => {
            const input = event.target
            const file = input.files && input.files[0]
            if (!file) return
            const reader = new FileReader()
            reader.onload = () => { startImport(String(reader.result || '')); input.value = '' }
            reader.readAsText(file)
          },
        })),
      h('button', { type: 'button', className: 'dnb-mini-btn', disabled: !canEdit, onClick: () => setCategoryOpen(v => !v) }, bi('管理团队预设分类', 'Manage categories')),
      TP_BUILTIN_CATALOG.length
        ? h('span', { style: { ...TP_FLEX_ROW, marginLeft: 'auto' } },
            h('span', { className: 'dnb-text-3', style: { fontSize: 11.5, color: 'var(--dnb-text-3)'} }, bi('恢复内置', 'Restore builtin')),
            h('select', {
              className: 'dnb-input', style: { width: 'auto', minWidth: 150 }, value: restoreId, disabled: !canEdit || busy,
              onChange: e => setRestoreId(e.target.value),
            },
              h('option', { value: '' }, bi('选择内置团队…', 'Choose builtin…')),
              TP_BUILTIN_CATALOG.map(p => h('option', { key: p.id, value: p.id },
                presentBuiltinIds.has(p.id) ? p.name : p.name + bi('（已删除）', ' (deleted)')))),
            h('button', { type: 'button', className: 'dnb-mini-btn', disabled: !canEdit || busy || !restoreId, onClick: () => void doRestoreSelected() }, bi('恢复', 'Restore')))
        : null,
    )

    const filterBar = h('div', { className: 'dnb-tts-field-grid', style: { paddingBottom: 8 } },
      h(TpField, { label: bi('搜索', 'Search') },
        h('input', { className: 'dnb-input', type: 'search', placeholder: bi('搜索团队', 'Search teams'), value: filters.search,
          onChange: e => setFilters(f => ({ ...f, search: e.target.value })) })),
      h(TpField, { label: bi('来源', 'Source') },
        h('select', { className: 'dnb-input', value: filters.scope, onChange: e => setFilters(f => ({ ...f, scope: e.target.value })) },
          h('option', { value: 'all' }, bi('全部', 'All')),
          h('option', { value: 'builtin' }, bi('插件内置', 'Builtin')),
          h('option', { value: 'custom' }, bi('自定义', 'Custom')))),
      h(TpField, { label: bi('分类', 'Category') },
        h('select', { className: 'dnb-input', value: filters.category, onChange: e => setFilters(f => ({ ...f, category: e.target.value })) },
          h('option', { value: '' }, bi('全部分类', 'All categories')),
          categories.map(c => h('option', { key: c.id, value: c.id }, c.name)))),
    )

    const categoryPanel = categoryOpen
      ? h(AccCard, { open: true, title: bi('管理团队预设分类', 'Manage categories'), tone: 'cyan', bodyStyle: { padding: 0 } },
          h('div', null, categories.map(c =>
            h('div', { key: c.id, className: 'dnb-cell' },
              h('span', { style: { flex: 1, minWidth: 0 } }, c.name, c.builtin ? h('span', { className: 'dnb-text-3', style: { marginLeft: 6, fontSize: 11, color: 'var(--dnb-text-3)'} }, bi('内置', 'builtin')) : null),
              c.builtin ? null : h('button', { type: 'button', className: 'dnb-mini-btn', 'data-tone': 'danger', onClick: () => void dropCategory(c.id) }, bi('删除', 'Delete'))))),
          h('div', { className: 'dnb-cell', style: { gap: 6 } },
            h('input', { className: 'dnb-input', placeholder: bi('新分类名', 'New category'), value: categoryName, onChange: e => setCategoryName(e.target.value) }),
            h('button', { type: 'button', className: 'dnb-primary-btn', disabled: busy, onClick: () => void addCategory() }, bi('添加', 'Add'))),
        )
      : null

    const presetRows = visible.length
      ? visible.map(preset =>
          h('div', {
            key: preset.id, className: 'dnb-cell dnb-cell-hover', style: { cursor: 'pointer' },
            onClick: () => openPreset(preset),
          },
            h('span', { style: { flex: 1, minWidth: 0, fontWeight: 600 } }, preset.name),
            preset.builtin ? h('span', { className: 'dnb-pill' }, bi('内置', 'builtin')) : null,
            h('span', { className: 'dnb-text-3', style: { fontSize: 11.5, whiteSpace: 'nowrap', color: 'var(--dnb-text-3)'} }, (preset.members || []).length + bi(' 名成员', ' members')),
            h('span', { className: 'dnb-row-actions', onClick: e => e.stopPropagation() },
              h('button', { type: 'button', className: 'dnb-mini-btn', onClick: () => void doExport(preset) }, bi('导出', 'Export')),
              h('button', { type: 'button', className: 'dnb-mini-btn', disabled: !canEdit, onClick: () => duplicatePreset(preset) }, bi('复制', 'Copy')),
              h('button', { type: 'button', className: 'dnb-mini-btn', disabled: !canEdit, onClick: () => openPreset(preset) }, bi('编辑', 'Edit')),
              h('button', { type: 'button', className: 'dnb-mini-btn', 'data-tone': 'danger', disabled: !canEdit, onClick: () => void doDelete(preset) }, bi('删除', 'Delete'))),
          ))
      : [h('div', { key: '__empty', className: 'dnb-text-3', style: { fontSize: 11.5, padding: '10px 12px', color: 'var(--dnb-text-3)'} }, bi('没有匹配的团队预设。', 'No matching team presets.'))]

    return h('div', null,
      errorLine, noticeLine,
      h(AccCard, { open: true, title: bi('团队预设', 'Team presets'), tone: 'cyan', bodyStyle: { padding: '8px 10px 4px' } },
        toolbar,
        !canEdit && state.status === 'ready' ? h('div', { className: 'dnb-text-3', style: { fontSize: 11.5, paddingBottom: 8, color: 'var(--dnb-text-3)'} }, bi('当前会话未绑定工作区，仅可查看。', 'Read-only: no workspace bound.')) : null,
        filterBar,
        categoryPanel,
        h('div', null, presetRows),
      ),
      exportState ? h(AccCard, { open: true, title: bi('导出 ', 'Export ') + exportState.name, tone: 'violet', bodyStyle: { padding: '8px 11px 10px' } },
        h('textarea', { className: 'dnb-area', readOnly: true, rows: 10, value: exportState.json }),
        h('div', { style: { ...TP_FLEX_ROW, marginTop: 8 } },
          h('button', { type: 'button', className: 'dnb-mini-btn', onClick: () => setExportState(null) }, bi('关闭', 'Close')))) : null,
      importState ? h(AccCard, { open: true, title: bi('导入预览：', 'Import preview: ') + (importState.preview.name || ''), tone: 'violet', bodyStyle: { padding: '8px 11px 10px' } },
        h('div', { className: 'dnb-text-3', style: { fontSize: 11.5, marginBottom: 8, color: 'var(--dnb-text-3)'} },
          (importState.preview.members || []).length + bi(' 名成员 · v', ' members · v') + importState.version
          + (importState.conflicts.name ? bi(' · 同名冲突', ' · name conflict') : '')
          + (importState.conflicts.id ? bi(' · 同 ID 冲突', ' · id conflict') : '')),
        h('div', { className: 'dnb-tts-field-grid' },
          h(TpField, { label: bi('导入方式', 'Mode') },
            h('select', { className: 'dnb-input', value: importState.mode, onChange: e => setImportState(s => ({ ...s, mode: e.target.value })) },
              h('option', { value: 'new' }, bi('新建', 'Create new')),
              h('option', { value: 'overwrite' }, bi('覆盖同名', 'Overwrite')))),
          h(TpField, { label: bi('改名新建（可选）', 'Rename (optional)') },
            h('input', { className: 'dnb-input', placeholder: bi('改名新建', 'Rename'), value: importState.asName, onChange: e => setImportState(s => ({ ...s, asName: e.target.value })) }))),
        h('div', { style: { ...TP_FLEX_ROW, marginTop: 8 } },
          h('button', { type: 'button', className: 'dnb-primary-btn', disabled: busy, onClick: () => void confirmImport() }, bi('确认导入', 'Confirm import')),
          h('button', { type: 'button', className: 'dnb-mini-btn', onClick: () => setImportState(null) }, bi('取消', 'Cancel')))) : null,
    )
  }

  // ---- Layer B: 编制（团队信息 + 队长 + 成员列表） ----
  if (route.name === 'preset' || route.name === 'new') {
    if (!draft) return h('div', { className: 'dnb-text-3', style: { color: 'var(--dnb-text-3)' } }, bi('加载中…', 'Loading…'))
    const infoGrid = h('div', { className: 'dnb-tts-field-grid' },
      h(TpField, { label: bi('名称', 'Name') }, h('input', { className: 'dnb-input', value: draft.name || '', maxLength: 80, onChange: e => updateDraftField('name', e.target.value) })),
      h(TpField, { label: bi('分类', 'Category') }, h('select', { className: 'dnb-input', value: draft.category || '', onChange: e => updateDraftField('category', e.target.value) },
        h('option', { value: '' }, bi('未分类', 'Uncategorized')),
        categories.map(c => h('option', { key: c.id, value: c.id }, c.name)))),
    )
    const descField = h('div', { style: { marginTop: 8 } },
      h(TpField, { label: bi('简介', 'Description') },
        h('textarea', { className: 'dnb-area', rows: 2, value: draft.description || '', onChange: e => updateDraftField('description', e.target.value) })))

    const memberRows = (draft.members || []).length
      ? (draft.members || []).map((member, index) =>
          h('div', { key: index, className: 'dnb-cell dnb-cell-hover' },
            h('span', { style: { flex: 1, minWidth: 0, fontWeight: 600 } }, (member.displayName || member.name || bi('未命名', 'unnamed'))),
            member.role ? h('span', { className: 'dnb-text-3', style: { fontSize: 11.5, color: 'var(--dnb-text-3)'} }, member.role) : null,
            member.other || member.name === 'other' ? h('span', { className: 'dnb-pill' }, bi('兜底', 'fallback')) : null,
            h('span', { className: 'dnb-row-actions' },
              h('button', { type: 'button', className: 'dnb-mini-btn', onClick: () => setRoute({ name: 'member', presetId: draft.id, memberIndex: index }) }, bi('编辑', 'Edit')),
              h('button', { type: 'button', className: 'dnb-mini-btn', 'data-tone': 'danger', disabled: !canEdit || busy, onClick: () => removeMember(index) }, bi('移除', 'Remove')))))
      : [h('div', { key: '__empty', className: 'dnb-text-3', style: { fontSize: 11.5, padding: '10px 12px', color: 'var(--dnb-text-3)'} }, bi('还没有成员。', 'No members yet.'))]

    return h('div', null,
      h('div', { style: { ...TP_FLEX_ROW, paddingBottom: 8 } },
        h('button', { type: 'button', className: 'dnb-mini-btn', onClick: cancelDraft }, bi('‹ 返回预设列表', '‹ Back to list')),
        h('strong', { style: { fontSize: 13 } }, draft.name || bi('新建团队', 'New team'))),
      errorLine, noticeLine,
      h(AccCard, { open: true, title: bi('团队信息', 'Team info'), tone: 'cyan', bodyStyle: { padding: '8px 11px 10px' } }, infoGrid, descField),
      h(AccCard, { open: true, title: bi('队长', 'Captain'), tone: 'cyan', bodyStyle: { padding: 0 } },
        h('div', { className: 'dnb-cell' },
          h('span', { style: { flex: 1, minWidth: 0, fontWeight: 600 } }, (draft.captain && (draft.captain.displayName || draft.captain.name)) || 'team-lead'),
          h('span', { className: 'dnb-text-3', style: { fontSize: 11.5, color: 'var(--dnb-text-3)'} }, bi('沿用主会话模型与 Agent 预设', 'Uses the lead session model & preset')))),
      h(AccCard, {
        open: true, title: bi('成员', 'Members'), tone: 'cyan', bodyStyle: { padding: 0 },
        actions: h('button', { type: 'button', className: 'dnb-mini-btn', disabled: !canEdit || busy, onClick: addMember }, bi('添加成员', 'Add member')),
      }, h('div', null, memberRows)),
      h('div', { style: { ...TP_FLEX_ROW, marginTop: 10 } },
        h('button', { type: 'button', className: 'dnb-primary-btn', disabled: !canEdit || busy || !String(draft.name || '').trim(), onClick: () => void saveDraft() }, bi('保存', 'Save')),
        h('button', { type: 'button', className: 'dnb-mini-btn', onClick: cancelDraft }, bi('取消更改', 'Cancel'))),
    )
  }

  // ---- Layer C: 角色/成员编辑 ----
  if (route.name === 'member') {
    if (!draft) return h('div', { className: 'dnb-text-3', style: { color: 'var(--dnb-text-3)' } }, bi('加载中…', 'Loading…'))
    const index = route.memberIndex
    const member = (draft.members || [])[index] || teamPresetBlankMember()
    const modelKey = (provider = '', model = '') => JSON.stringify([provider, model])
    const selectedModel = modelKey(member.modelProvider, member.model)
    const providerLabels = new Map(providers.map(p => [p.id, p.label || p.id]))
    const modelOptions = new Map([[modelKey(), bi('随宿主默认', 'Host default')]])
    for (const [id, label] of providerLabels) {
      modelOptions.set(modelKey(id), label + ' · ' + bi('默认模型', 'Default model'))
    }
    for (const model of catalog.models || []) {
      const label = model.label || model.id
      modelOptions.set(modelKey(model.provider, model.id), `${providerLabels.get(model.provider) || model.provider} · ${label}`)
    }
    if (!modelOptions.has(selectedModel)) {
      modelOptions.set(selectedModel, [providerLabels.get(member.modelProvider) || member.modelProvider, member.model].filter(Boolean).join(' · '))
    }
    const presetOptions = agentPresets
    const fieldGrid = h('div', { className: 'dnb-tts-field-grid' },
      h(TpField, { label: bi('角色 ID', 'Role id') }, h('input', { className: 'dnb-input', value: member.name || '', maxLength: 32, pattern: '[a-z][a-z0-9\\x2d]{0,31}', onChange: e => updateMember(index, 'name', e.target.value) })),
      h(TpField, { label: bi('中文职责', 'Role title') }, h('input', { className: 'dnb-input', value: member.role || '', maxLength: 80, onChange: e => updateMember(index, 'role', e.target.value) })),
      h(TpField, { label: bi('展示名', 'Display name') }, h('input', { className: 'dnb-input', value: member.displayName || '', maxLength: 80, onChange: e => updateMember(index, 'displayName', e.target.value) })),
      h(TpField, { label: bi('颜色', 'Color') }, h('input', { className: 'dnb-input', value: member.color || '', placeholder: '#4c8dff', maxLength: 32, onChange: e => updateMember(index, 'color', e.target.value) })),
      h(TpField, { label: bi('启动方式', 'Launch mode') }, h('select', { className: 'dnb-input', value: member.provider || 'spawn', onChange: e => updateMember(index, 'provider', e.target.value) },
        h('option', { value: 'spawn' }, bi('新建子会话', 'Spawn')),
        h('option', { value: 'fork' }, bi('派生当前会话', 'Fork')))),
      h(TpField, { label: bi('模型', 'Model') }, h('select', { className: 'dnb-input', value: selectedModel, onChange: e => {
        const [modelProvider, model] = JSON.parse(e.target.value)
        patchMember(index, { modelProvider, model })
      } }, [...modelOptions].map(([value, label]) => h('option', { key: value, value }, label)))),
      h(TpField, { label: bi('推理强度', 'Reasoning effort') }, h('select', { className: 'dnb-input', value: member.effort || '', onChange: e => updateMember(index, 'effort', e.target.value) },
        h('option', { value: '' }, bi('默认', 'Default')),
        (catalog.efforts || TP_EFFORT_FALLBACK).map(eff => h('option', { key: eff, value: eff }, eff)))),
      h(TpField, { label: bi('Agent 预设', 'Agent preset') }, h('select', { className: 'dnb-input', value: member.preset || '', disabled: member.provider === 'fork', onChange: e => updateMember(index, 'preset', e.target.value) },
        h('option', { value: '' }, bi('默认（宿主精简预设）', 'Default (host lean preset)')),
        member.preset && !presetOptions.some(p => p.id === member.preset) ? h('option', { value: member.preset }, member.preset) : null,
        presetOptions.map(p => h('option', { key: p.id, value: p.id }, p.name || p.id)))),
    )
    const promptField = h('div', { style: { marginTop: 8 } },
      h(TpField, { label: bi('提示词', 'Prompt') },
        h('textarea', { className: 'dnb-area', rows: 4, maxLength: 4000, value: member.prompt || '', onChange: e => updateMember(index, 'prompt', e.target.value) })))

    return h('div', null,
      h('div', { style: { ...TP_FLEX_ROW, paddingBottom: 8 } },
        h('button', { type: 'button', className: 'dnb-mini-btn', onClick: () => setRoute({ name: 'preset', presetId: draft.id }) }, bi('‹ 返回团队编制', '‹ Back to team')),
        h('strong', { style: { fontSize: 13 } }, bi('编辑成员 · ', 'Edit member · ') + (member.displayName || member.name || ''))),
      errorLine, noticeLine,
      h(AccCard, { open: true, title: bi('角色配置', 'Role config'), tone: 'cyan', bodyStyle: { padding: '8px 11px 10px' } }, fieldGrid, promptField),
      h('div', { style: { ...TP_FLEX_ROW, marginTop: 10 } },
        h('button', { type: 'button', className: 'dnb-primary-btn', onClick: () => setRoute({ name: 'preset', presetId: draft.id }) }, bi('完成', 'Done'))),
    )
  }

  return h('div', { className: 'dnb-text-3', style: { color: 'var(--dnb-text-3)' } }, bi('加载中…', 'Loading…'))
}
