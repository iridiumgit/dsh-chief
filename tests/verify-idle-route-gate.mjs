// Regression gate: durable route facts for idle/inactive subagent sessions.
// An idle child has no live Agent handle, so the live route is empty even though
// the host keeps authoritative records. pickDurableRouteFact must recover the
// real preset/model from durable evidence ONLY — never from request/allowed/
// default configuration — and leave unprovable fields empty (待核对).
import { pickDurableRouteFact } from '../src/server/board/subagent-runtime.js'

let failed = 0
const ok = (cond, msg) => { if (cond) { console.log('ok: ' + msg) } else { console.error('FAIL: ' + msg); failed += 1 } }
const makeSession = ({ header, events }) => ({ header, snapshotEvents: () => events })

// 1) Idle session: preset from header, model from the last assistant/message source.
{
  const s = makeSession({
    header: { agentPreset: 'flash-lean-ptc-v3' },
    events: [
      { type: 'request/header', data: { header: { config: { provider: 'magpie', model: 'group/max' } } } },
      { type: 'assistant/message', data: { message: { source: { provider: 'magpie', model: 'group/4.1f' } } } },
      { type: 'assistant/message', data: { message: { source: { provider: 'magpie', model: 'group/4.1f' } } } },
    ],
  })
  const got = pickDurableRouteFact(s, null)
  ok(got.model === 'magpie/group/4.1f', 'idle model = last assistant/message source, not request header (' + got.model + ')')
  ok(got.preset === 'flash-lean-ptc-v3', 'idle preset from header (' + got.preset + ')')
}

// 2) Current preset service (folded selection) outranks the creation-time header.
{
  const s = makeSession({ header: { agentPreset: 'creation-time' }, events: [] })
  const got = pickDurableRouteFact(s, { presetForSession: () => 'current-selection' })
  ok(got.preset === 'current-selection', 'current preset preferred over header (' + got.preset + ')')
}

// 3) Only request/header evidence -> model stays empty; request config is not actual.
{
  const s = makeSession({
    header: { agentPreset: 'p1' },
    events: [
      { type: 'request/header', data: { header: { config: { provider: 'magpie', model: 'group/max' } } } },
      { type: 'assistant/attempt', data: { stream: [] } },
    ],
  })
  const got = pickDurableRouteFact(s, null)
  ok(got.model === '', 'request header model is NOT used as actual execution model (' + got.model + ')')
  ok(got.preset === 'p1', 'preset still recovered from header (' + got.preset + ')')
}

// 4) Nothing provable -> both empty (stays 待核对, never fabricated).
{
  const got = pickDurableRouteFact(makeSession({ header: {}, events: [] }), null)
  ok(got.model === '' && got.preset === '', 'no proven source -> empty / 待核对')
}

// 5) presetForSession returns null -> fall back to header, not blank.
{
  const got = pickDurableRouteFact(makeSession({ header: { agentPreset: 'hdr' }, events: [] }), { presetForSession: () => null })
  ok(got.preset === 'hdr', 'null current preset falls back to header (' + got.preset + ')')
}

// 6) Defensive: null session must not throw.
{
  const got = pickDurableRouteFact(null, null)
  ok(got && got.model === '' && got.preset === '', 'null session safe -> empty')
}

console.log(failed === 0 ? '\nIDLE-ROUTE GATE: PASS' : ('\nIDLE-ROUTE GATE: ' + failed + ' failed'))
process.exit(failed === 0 ? 0 : 1)
