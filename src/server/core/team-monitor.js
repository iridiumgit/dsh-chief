import { resolveTeamRoster } from '../board/team-formation.js'

const text = value => typeof value === 'string' ? value.trim() : ''
const rows = value => Array.isArray(value) ? value.filter(Boolean) : []
const ROOT_LABELS = new Set(['lead', 'chief', '主对话', '参谋长', 'operator'])
const RECENT_RECORDS = 60

function rootInstances(instances) {
  // The caller supplies the root-scoped host roster. Standalone destinations
  // use a session ID as the dispatch target, unlike named subagent instances.
  return rows(instances?.all).filter(instance =>
    instance.role && instance.name && !ROOT_LABELS.has(instance.name)
    && !instance.name.startsWith('session-'),
  )
}

export function projectTeamMembers({ state, owner, scope, instances }) {
  const ownerId = owner || scope
  const byRole = Object.create(null)
  for (const instance of rootInstances(instances)) {
    const sessionId = text(instance.sessionId)
    const verified = Boolean(sessionId && instance.verifiedInstance === true && instance.status !== 'stale')
    const status = verified && ['running', 'idle'].includes(instance.status) ? instance.status : 'unavailable'
    ;(byRole[instance.role] ||= []).push({
      name: instance.name,
      sessionId,
      status,
      model: verified ? text(instance.model) : '',
      preset: verified ? text(instance.preset) : '',
    })
  }
  const roster = resolveTeamRoster(state, ownerId, { instancesByRole: byRole })
  const roles = new Map(roster.roles.map(role => [role.name, role]))
  // Roles admitted before a formation change and legacy instances remain inspectable.
  for (const id of Object.keys(byRole)) {
    if (!roles.has(id)) roles.set(id, roster.byName.get(id) || { name: id, displayName: id })
  }
  return [...roles.values()].map(role => {
    const instances = byRole[role.name] || []
    const status = instances.some(instance => instance.status === 'running') ? 'running'
      : instances.some(instance => instance.status === 'idle') ? 'idle'
      : instances.length ? 'unavailable' : 'pending'
    return { ...role, id: role.name, instances, status }
  })
}

export function projectTeamRecords({ sessionId, roleId, instanceId = '', board, mailbox, instances }) {
  const all = rootInstances(instances)
  const members = new Map(all.filter(instance => instance.sessionId).map(instance => [instance.sessionId, instance]))
  const nameCounts = new Map()
  for (const member of all) nameCounts.set(member.name, (nameCounts.get(member.name) || 0) + 1)
  const named = new Map(all.filter(member => member.sessionId && nameCounts.get(member.name) === 1)
    .map(member => [member.name, member]))
  const included = member => member?.role === roleId && (!instanceId || member.sessionId === instanceId)
  const taskById = new Map(rows(board?.tasks).map(task => [task.id, task]))
  const records = []
  const loggedAssignments = new Set()
  const loggedReports = new Set()
  const append = (member, record, task) => {
    if (!sessionId || !included(member)) return
    records.push({
      ...record, sessionId: member.sessionId, instanceName: member.name,
      ...(task ? { taskId: task.id, taskTitle: task.title, taskStatus: task.status } : {}),
    })
  }

  rows(board?.log).forEach((event, index) => {
    const line = text(event.text)
    const key = 'log-' + event.at + '-' + index
    const dispatch = /^🚀 派发任务 #([^「]+)「(.*?)」→ 子代理 (\S+) \(/.exec(line)
    if (dispatch) {
      if (event.session && event.session !== sessionId) return
      const [, taskId, loggedTitle, name] = dispatch
      const task = taskById.get(taskId)
      const childSessionId = event.childSessionId || / · 会话 (\S+)/.exec(line.slice(dispatch[0].length))?.[1]
      const member = childSessionId ? members.get(childSessionId) : named.get(name)
      if (!included(member) || member.name !== name) return
      loggedAssignments.add(taskId + '\0' + member.sessionId)
      append(member, { id: key, at: event.at, kind: 'assignment', from: event.by, to: name, summary: loggedTitle },
        task || { id: taskId, title: loggedTitle })
      return
    }
    const steer = /^💬 向子代理 (\S+) 发送引导指令：([\s\S]+)$/.exec(line)
    if (steer) {
      if (event.session && event.session !== sessionId) return
      const [, name, summary] = steer
      append(named.get(name), { id: key, at: event.at, kind: 'direct', from: event.by, to: name, summary, steer: true })
      return
    }
    const finished = /^✅ 子代理 (\S+) 完成任务 #([^「]+)「(.*?)」/.exec(line)
    if (!finished) return
    const [, name, taskId, title] = finished
    const member = members.get(event.session)
    if (!included(member) || member.name !== name) return
    loggedReports.add(taskId + '\0' + member.sessionId)
    const task = taskById.get(taskId)
    const evidence = task?.session === member.sessionId && task.status === 'done' && task.updatedAt <= event.at
      ? text(task.evidence) : ''
    append(member, { id: key, at: event.at, kind: 'report', from: name, to: 'lead', summary: evidence || title, automatic: true },
      task || { id: taskId, title })
  })

  for (const task of taskById.values()) {
    const name = text(task.subagent || task.owner)
    const member = task.session ? members.get(task.session) : named.get(name)
    if (!included(member) || (name && name !== member.name)) continue
    const key = task.id + '\0' + member.sessionId
    if (!loggedAssignments.has(key)) {
      append(member, {
        id: 'task-' + task.id, at: task.dispatchedAt || 0, kind: 'assignment',
        from: '', to: member.name, summary: task.title, inferredAssignment: !task.dispatchedAt,
      }, task)
    }
    if (task.status === 'done' && text(task.evidence) && !loggedReports.has(key)) {
      append(member, {
        id: 'report-' + task.id, at: task.updatedAt || 0, kind: 'report',
        from: member.name, to: 'lead', summary: task.evidence, completionEvidence: true,
      }, task)
    }
  }

  for (const mail of rows(mailbox)) {
    // Legacy names are only authoritative if both sides are in this root.
    const from = mail.fromSession ? members.get(mail.fromSession)
      : mail.fromRootId === sessionId ? named.get(mail.from) : null
    const toId = mail.toSession || mail.resolvedAgentId
    const to = toId ? members.get(toId) : mail.toRootId === sessionId ? named.get(mail.to) : null
    const isReport = from && (toId === sessionId || (!toId && mail.toRootId === sessionId && ROOT_LABELS.has(mail.to)))
    if (!isReport && !(from && to)) continue
    const record = {
      id: 'mail-' + mail.id, at: mail.at, kind: isReport ? 'report' : 'direct',
      from: mail.from || from.name, to: mail.to || to?.name || 'lead', summary: [text(mail.subject), text(mail.text)].filter(Boolean).join(' · '),
    }
    append(from, record)
    if (to && to !== from) append(to, { ...record, id: record.id + '-to' })
  }

  records.sort((a, b) => (b.at || 0) - (a.at || 0))
  return { roleId, instanceId, records: records.slice(0, RECENT_RECORDS) }
}
