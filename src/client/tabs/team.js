import { React, h } from '../react-runtime.js'
import { bi, effortMeta, statusLabel } from '../i18n.js'
import { act, loadTeamRecords, openTeamPresetSettings, refresh, refreshTeam, updateTeamFormation } from '../api.js'
import { focusObjectiveInPyramid, runtimeRefs } from '../store.js'
import { TEAM_POLL_MS } from '../constants.js'
import { AccCard } from '../components/common.js'

const EMPTY = []
const recordKinds = ['all', 'assignment', 'direct', 'report']
const noRecordTime = () => bi('时间待核对', 'Time unverified')

function roleState(status) {
  switch (status) {
    case 'running': return bi('工作中', 'Working')
    case 'idle': return bi('空闲', 'Idle')
    case 'unavailable': return bi('不可用', 'Unavailable')
    default: return bi('未启动', 'Not started')
  }
}

function recordLabel(kind) {
  switch (kind) {
    case 'assignment': return bi('指派', 'Assignment')
    case 'direct': return bi('成员直连', 'Direct message')
    case 'report': return bi('成员汇报', 'Report')
    default: return bi('全部', 'All')
  }
}

const knownRoleLabels = {
  'team-lead': '队长',
  'research-lead': '研究负责人',
  architect: '架构设计',
  'backend-dev': '后端开发',
  'frontend-dev': '前端开发',
  qa: '集成验证',
  verifier: '集成验证',
  frontend: '前端开发',
  backend: '后端开发',
  ops: '环境运维',
  other: '其他',
  'backend-architect': '后端架构师',
  'ui-designer': 'UI 前端工程师',
  reviewer: '代码审查员',
  executor: '研发执行者',
  'fullstack-advisor': '全栈技术顾问',
  methodologist: '研究设计员',
  'evidence-scout': '证据研究员',
  'research-engineer': '科研工程师',
  skeptic: '独立质疑员',
}

function roleLabel(role) {
  const name = role.name || ''
  const display = role.displayName || name
  const configured = typeof role.role === 'string' ? role.role.trim() : ''
  const dutyLabel = configured.split(/[：:]/, 1)[0].trim()
  const hasChinese = value => /[\u3400-\u9fff]/.test(value)
  if (display !== name && hasChinese(display)) return { name, chinese: display }
  const chinese = knownRoleLabels[name]
    || (hasChinese(configured) && configured.length <= 28 ? configured : '')
    || (dutyLabel !== configured && hasChinese(dutyLabel) && dutyLabel.length <= 28 ? dutyLabel : '')
  return { name, chinese: chinese && chinese !== name ? chinese : '' }
}

function statusTone(status) {
  return status === 'running' ? 'working' : status === 'idle' ? 'on' : 'off'
}

function statusPill(status, label = roleState(status)) {
  return h('span', { className: 'cui-mute-pill', 'data-state': statusTone(status) },
    h('span', { className: 'cui-mute-pill-dot', 'aria-hidden': 'true' }),
    label,
  )
}

function Button({ tone, ...props }) {
  return h('button', { type: 'button', className: 'cui-btn', 'data-tone': tone, ...props })
}

function configValue(value) {
  return value || bi('随宿主默认', 'Host default')
}

function observedValue(value) {
  return value || bi('待核对', 'Unverified')
}

function summarize(instances, key, configured) {
  if (!instances.length) return configValue(configured)
  const values = new Set(instances.map(instance => instance[key] || ''))
  return values.size > 1 ? bi('多种，见详情', 'Varies, see details') : observedValue(values.values().next().value)
}

function TeamRoleCard({ role, selected, presets, onSelect, onOpen }) {
  const [expanded, setExpanded] = React.useState(false)
  const instances = role.instances || EMPTY
  const workingCount = instances.filter(instance => instance.status === 'running').length
  const idleCount = instances.filter(instance => instance.status === 'idle').length
  const activity = []
  if (workingCount) activity.push(bi(`工作${workingCount}`, `Working ${workingCount}`))
  if (idleCount) activity.push(bi(`空闲${idleCount}`, `Idle ${idleCount}`))
  const activityLabel = activity.length ? activity.join(bi('+', ' + ')) : roleState(role.status)
  const configuredModel = [role.modelProvider, role.model].filter(Boolean).join('/')
  const presetName = id => presets.find(preset => preset.id === id)?.name || id
  const configuredPreset = presetName(role.preset)
  const labels = roleLabel(role)
  const modelLabel = instances.length ? bi('模型', 'Model') : bi('待用模型', 'Configured model')
  const presetLabel = instances.length ? bi('Agent 预设', 'Agent preset') : bi('待用 Agent 预设', 'Configured Agent preset')
  const configuredSummary = h('span', { className: 'cui-team-config' },
    h('span', null, h('span', { className: 'cui-team-muted' }, modelLabel + ' '), summarize(instances, 'model', configuredModel)),
    h('span', null, h('span', { className: 'cui-team-muted' }, presetLabel + ' '), presetName(summarize(instances, 'preset', configuredPreset))),
  )
  return h('li', {
    className: 'cui-card cui-team-member', 'data-expanded': expanded ? '1' : undefined, 'data-selected': selected ? 'true' : undefined,
    onClick: onSelect,
  },
    h('div', { className: 'cui-card-head cui-team-member-head' },
      h('div', { className: 'cui-card-top' },
        h('button', {
          className: 'cui-card-title cui-team-role-name', type: 'button', 'aria-pressed': selected,
          onClick: event => { event.stopPropagation(); onSelect() },
        }, h('span', null, labels.chinese ? labels.chinese + ' / ' : ''), h('span', null, labels.name)),
        statusPill(role.status, activityLabel),
      ),
      h('div', { className: 'cui-team-member-config' },
        configuredSummary,
        h(Button, {
          'aria-expanded': expanded, onClick: event => { event.stopPropagation(); setExpanded(!expanded) },
        }, expanded ? bi('关闭详情', 'Close details') : bi('详情', 'Details')),
      ),
      instances.length ? h('div', { className: 'cui-card-meta cui-team-instances' },
        instances.map(instance => {
          const status = roleState(instance.status)
          return h(Button, {
            key: instance.sessionId || instance.name,
            disabled: !instance.sessionId || instance.status === 'unavailable',
            title: status,
            'aria-label': instance.name + ' · ' + status,
            onClick: event => { event.stopPropagation(); void onOpen(instance.sessionId) },
          }, h('span', { className: 'cui-status-dot', 'data-state': statusTone(instance.status), 'aria-hidden': 'true' }), instance.name)
        }),
      ) : null,
    ),
    expanded ? h('div', { className: 'cui-well-box cui-team-detail', onClick: event => event.stopPropagation() },
      h('dl', { className: 'cui-team-meta' },
        h('div', null, h('dt', null, bi('角色配置模型', 'Configured model')), h('dd', null, configValue(configuredModel))),
        h('div', null, h('dt', null, bi('角色配置 Agent 预设', 'Configured Agent preset')), h('dd', null, configValue(configuredPreset))),
        role.effort ? h('div', null, h('dt', null, bi('推理强度', 'Reasoning effort')), h('dd', null, effortMeta(role.effort)?.label || role.effort)) : null,
      ),
      instances.length ? h('ul', { className: 'cui-team-details-list' }, instances.map(instance =>
        h('li', { key: instance.sessionId || instance.name },
          h('strong', null, instance.name),
          h('span', null, bi(' 实际模型 ', ' Actual model ') + observedValue(instance.model)),
          h('span', null, bi(' 实际 Agent 预设 ', ' Actual Agent preset ') + observedValue(presetName(instance.preset))),
        ))) : null,
      role.prompt ? h('div', null, h('h4', null, bi('角色提示词', 'Role instructions')), h('p', { className: 'cui-team-text' }, role.prompt)) : null,
      h(Button, { onClick: () => openTeamPresetSettings() }, bi('管理团队预设', 'Manage team presets')),
    ) : null,
  )
}

function TeamFormation({ snapshot, session, generation }) {
  const formation = snapshot.formation || {}
  const [draft, setDraft] = React.useState(null)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState('')
  const presets = snapshot.teamPresets || EMPTY
  const mode = draft?.mode || formation.mode || 'dynamic'
  const presetId = draft?.presetId ?? formation.presetId ?? ''
  const fixed = mode === 'fixed'
  const canApply = snapshot.canEditMembers !== false && !pending && Boolean(session)
  const apply = async next => {
    setPending(true)
    setError('')
    try {
      const revision = formation.revision ?? snapshot.revision
      const result = await updateTeamFormation(session, { ...next, revision }, generation)
      if (result) setDraft(null)
    } catch (err) {
      if (generation === runtimeRefs.boundSessionGeneration) {
        setError(err.message || bi('编制更新失败。', 'Could not update formation.'))
      }
    } finally {
      if (generation === runtimeRefs.boundSessionGeneration) setPending(false)
    }
  }
  return h(AccCard, { title: bi('组队模式', 'Team formation'), tone: 'cyan',
    actions: h(Button, { onClick: () => openTeamPresetSettings() }, bi('管理团队预设', 'Manage team presets')),
  },
    h('div', { className: 'cui-team-mode' },
        h('div', { className: 'cui-seg', role: 'radiogroup', 'aria-label': bi('组队模式', 'Team formation') },
          h('label', { className: 'cui-seg-btn', 'data-active': fixed ? undefined : '1' },
            h('input', { name: 'cui-team-formation', type: 'radio', checked: !fixed, disabled: !canApply,
              onChange: () => {
                setDraft(null)
                if (formation.mode === 'fixed') void apply({ mode: 'dynamic', presetId: '' })
              },
            }), bi('动态编制', 'Dynamic')),
          h('label', { className: 'cui-seg-btn', 'data-active': fixed ? '1' : undefined },
            h('input', { name: 'cui-team-formation', type: 'radio', checked: fixed, disabled: !canApply,
              onChange: () => setDraft({ mode: 'fixed', presetId }),
            }), bi('固定编制', 'Fixed')),
        ),
        fixed ? h('div', { className: 'cui-team-actions cui-team-formation-preset' },
          h('label', { className: 'cui-team-field' },
            h('span', null, bi('团队预设', 'Team preset')),
            h('select', { className: 'cui-well-select', value: presetId, disabled: !canApply,
              onChange: event => setDraft({ mode: 'fixed', presetId: event.target.value }) },
            h('option', { value: '' }, bi('选择团队预设', 'Select a team preset')),
            presets.map(preset => h('option', { key: preset.id, value: preset.id }, preset.name))),
          ),
          h(Button, { tone: 'primary', disabled: !canApply || !presets.some(preset => preset.id === presetId)
            || (formation.mode === 'fixed' && formation.presetId === presetId),
          onClick: () => void apply({ mode, presetId }) }, bi('应用', 'Apply')),
        ) : null,
    ),
    error ? h('p', { className: 'cui-team-error', role: 'alert' }, error) : null,
  )
}

function TeamInstanceActions({ session, instance, onChanged }) {
  const [message, setMessage] = React.useState('')
  const [confirm, setConfirm] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [feedback, setFeedback] = React.useState('')
  const perform = async action => {
    setPending(true)
    setFeedback('')
    try {
      const result = await act({ action, session, agent: instance.name, message: message.trim() }, { sessionBound: true })
      if (!result) return
      if (action === 'team.steer') setMessage('')
      setConfirm(false)
      setFeedback(action === 'team.steer' ? bi('插话已发送。', 'Guidance sent.') : bi('已请求中断。', 'Interrupt requested.'))
      onChanged()
    } catch (error) {
      setFeedback(error.message)
    } finally {
      setPending(false)
    }
  }
  return h('form', { className: 'cui-team-actions', onSubmit: event => {
    event.preventDefault()
    if (!pending && message.trim()) void perform('team.steer')
  } },
  h('label', { className: 'cui-team-field' }, h('span', null, bi('插话', 'Steer')), h('input', {
    value: message, onChange: event => setMessage(event.target.value), disabled: pending,
  })),
  h(Button, { type: 'submit', disabled: pending || !message.trim() }, bi('发送插话', 'Send guidance')),
  instance.status === 'running' ? h(Button, {
    tone: 'danger', disabled: pending,
    onClick: () => { if (confirm) void perform('team.interrupt'); else setConfirm(true) },
  }, confirm ? bi('确认中断', 'Confirm interruption') : bi('中断', 'Interrupt')) : null,
  confirm ? h(Button, { disabled: pending, onClick: () => setConfirm(false) }, bi('取消', 'Cancel')) : null,
  feedback ? h('span', { role: 'status' }, feedback) : null)
}

function RecordRow({ record, tasks }) {
  const date = Number.isFinite(record.at) && record.at > 0 ? new Date(record.at) : null
  const label = record.steer ? bi('插话', 'Steer') : recordLabel(record.kind)
  const liveTask = record.taskId && tasks.has(record.taskId)
  return h('li', null,
    h('div', { className: 'cui-team-actions cui-team-muted' },
      date ? h('time', { dateTime: date.toISOString() }, date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : noRecordTime(),
      h('strong', null, label), record.from ? record.from + ' → ' + record.to : record.to,
      record.automatic ? bi('自动摘要', 'Automatic summary') : null,
      record.inferredAssignment ? bi('任务归属', 'Task ownership') : null,
      record.taskStatus ? statusLabel(record.taskStatus) : null,
    ),
    h('p', { className: 'cui-team-text' }, record.summary),
    liveTask ? h(Button, { onClick: () => {
      focusObjectiveInPyramid(record.taskId, { openInspector: true })
      void refresh()
    } }, bi('查看任务', 'View task')) : null,
  )
}

function TeamRecords({ session, role, tasks }) {
  const [instanceChoice, setInstance] = React.useState('')
  const [kind, setKind] = React.useState('all')
  const [reload, setReload] = React.useState(0)
  const [result, setResult] = React.useState(null)
  const instances = role.instances || EMPTY
  const instance = instances.find(row => row.sessionId && row.sessionId === instanceChoice)
  const instanceId = instance?.sessionId || ''
  const requestKey = JSON.stringify([session, role.id, instanceId, reload])
  const loadAgain = () => setReload(value => value + 1)
  React.useEffect(() => {
    let active = true
    loadTeamRecords(session, role.id, instanceId).then(value => {
      if (active && value) setResult({ key: requestKey, records: value.records || EMPTY })
    }).catch(error => {
      if (active) setResult({ key: requestKey, error: error.message || bi('记录加载失败。', 'Could not load records.') })
    })
    return () => { active = false }
  }, [session, role.id, instanceId, requestKey])
  const current = result?.key === requestKey ? result : null
  const recordsBySession = new Map()
  for (const record of current?.records || EMPTY) {
    if (kind !== 'all' && record.kind !== kind) continue
    if (!recordsBySession.has(record.sessionId)) recordsBySession.set(record.sessionId, [])
    recordsBySession.get(record.sessionId).push(record)
  }
  return h('div', { className: 'cui-team-records-body' },
    h('div', { className: 'cui-team-actions' },
      h('label', { className: 'cui-team-field' },
        h('span', null, bi('子代理', 'Subagent')),
        h('select', { className: 'cui-well-select', value: instanceId, onChange: event => setInstance(event.target.value) },
          h('option', { value: '' }, bi('全部子代理', 'All subagents')),
          instances.filter(row => row.sessionId).map(row => h('option', { key: row.sessionId, value: row.sessionId }, row.name)),
        ),
      ),
      recordKinds.map(value => h(Button, { key: value, 'aria-pressed': kind === value, onClick: () => setKind(value) }, recordLabel(value))),
      h(Button, { onClick: loadAgain, disabled: !current }, bi('刷新记录', 'Refresh records')),
    ),
    instance && instance.status !== 'unavailable' ? h(TeamInstanceActions, {
      key: instanceId, session, instance, onChanged: () => { loadAgain(); void refreshTeam(session) },
    }) : null,
    !current ? h('p', { role: 'status' }, bi('正在加载成员记录…', 'Loading member records…')) : null,
    current?.error ? h('p', { className: 'cui-team-error', role: 'alert' }, current.error) : null,
    current?.records && !recordsBySession.size ? h('p', { className: 'cui-team-muted' }, bi('暂无符合条件的记录。', 'No matching records.')) : null,
    [...recordsBySession].map(([id, records]) => h('section', { className: 'cui-team-records', key: id },
      h('div', { className: 'cui-team-actions' }, h('h4', null, records[0].instanceName),
        statusPill(instances.find(row => row.sessionId === id)?.status || 'unavailable')),
      h('ol', { className: 'cui-team-timeline' }, records.map(record => h(RecordRow, { key: record.id, record, tasks }))),
    )),
  )
}

function TeamWorkspace({ snapshot, session, generation }) {
  const [selectedRoleId, setSelectedRoleId] = React.useState('')
  const recordsPane = React.useRef(null)
  const [openError, setOpenError] = React.useState('')
  const roles = snapshot.roles || EMPTY
  const selected = roles.find(role => role.id === selectedRoleId)
  const selectedLabel = selected && roleLabel(selected)
  const recordsTitle = bi('成员记录', 'Member records') + (selectedLabel
    ? ' · ' + [selectedLabel.chinese, selectedLabel.name].filter(Boolean).join(' / ')
    : '')
  React.useEffect(() => {
    if (!selectedRoleId) return
    const pane = recordsPane.current
    const overview = pane?.previousElementSibling
    if (overview && pane.getBoundingClientRect().top >= overview.getBoundingClientRect().bottom) {
      pane.scrollIntoView({ block: 'start', inline: 'nearest' })
    }
  }, [selectedRoleId])
  const instances = roles.flatMap(role => role.instances || EMPTY)
  const tasks = new Set(snapshot.taskIds || EMPTY)
  const openInstance = async id => {
    try {
      if (!runtimeRefs.navigation?.openSession || await runtimeRefs.navigation.openSession(id) === false) throw new Error()
      setOpenError('')
    } catch {
      setOpenError(bi('该子会话暂无法打开。', 'This subagent session could not be opened.'))
    }
  }
  return h('div', { className: 'cui-team' },
    h(TeamFormation, { snapshot, session, generation }),
    h('div', { className: 'cui-team-workspace' },
      h(AccCard, { className: 'cui-team-overview', title: bi('团队总览', 'Team overview'), tone: 'cyan' },
        h('p', { className: 'cui-team-muted' }, bi(
          roles.length + ' 个角色 · ' + instances.length + ' 个子代理 · ' + instances.filter(row => row.status === 'running').length + ' 个工作中',
          roles.length + ' roles · ' + instances.length + ' subagents · ' + instances.filter(row => row.status === 'running').length + ' working',
        )),
        roles.length ? h('ul', { className: 'cui-team-roster' }, roles.map(role => h(TeamRoleCard, {
          key: role.id, role, selected: role.id === selectedRoleId, presets: snapshot.presets || EMPTY,
          onSelect: () => setSelectedRoleId(role.id), onOpen: openInstance,
        }))) : h('p', { className: 'cui-team-muted' }, bi('参谋长分派角色后，会显示在这里。', 'Roles appear here after Chief assigns them.')),
        openError ? h('p', { className: 'cui-team-error', role: 'alert' }, openError) : null,
      ),
      h(AccCard, { className: 'cui-team-records-pane', title: recordsTitle, tone: 'cyan', cardRef: recordsPane },
        selected ? h(TeamRecords, { key: selected.id, session, role: selected, tasks })
          : h('p', { className: 'cui-team-muted' }, bi('选择成员查看记录。', 'Select a member to view records.')),
      ),
    ),
  )
}

export function TeamTab({ view }) {
  const session = view.sessionId || ''
  const generation = runtimeRefs.boundSessionGeneration
  const snapshot = view.teamSnapshot?.sessionId === session ? view.teamSnapshot : null
  React.useEffect(() => {
    if (!session) return
    let active = true
    let timer
    const poll = async () => {
      await refreshTeam(session, generation)
      if (active) timer = setTimeout(poll, TEAM_POLL_MS)
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [session, generation])
  if (snapshot) return h(TeamWorkspace, { key: generation, snapshot, session, generation })
  return h('div', { className: 'cui-team' }, h('div', { className: 'cui-team-box cui-team-row', role: 'status' },
    !session ? bi('打开主会话后可查看团队。', 'Open a main session to see its team.')
      : view.teamSnapshotError ? bi('团队数据加载失败。', 'Could not load team data.') : bi('正在加载团队…', 'Loading team…'),
    session && view.teamSnapshotError ? h(Button, { onClick: () => void refreshTeam(session, generation) }, bi('重试', 'Retry')) : null,
  ))
}
