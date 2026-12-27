import test from 'node:test'; import assert from 'node:assert/strict'
import { agentState, mostUrgent, joinAgents, describe, tiles, TILES, repoOf, githubItems, allowKey, messagePages, spokenText, setNames, askable, answersInput, usageOf, usageKey } from './state.mjs'
setNames({ 'my-app': 'My App' })
const now = Date.parse('2026-12-25T20:00:00Z')
test('states', () => {
  assert.equal(agentState({ status: 'waiting', waitingFor: 'permission prompt' }), 'approve')
  assert.equal(agentState({ status: 'waiting', waitingFor: 'input needed' }), 'question')
  assert.equal(agentState({ status: 'idle' }), 'done'); assert.equal(agentState({ status: 'busy' }), 'working')
  assert.equal(agentState({ title: '◐ x' }), 'working'); assert.equal(agentState({ title: 'x' }), 'done')
})
test('urgent order, skipping the front window', () => {
  const q = { address: 'q', status: 'waiting', waitingFor: 'input needed', since: 5 }, d = { address: 'd', status: 'idle', since: 9 }, p = { address: 'p', status: 'waiting', waitingFor: 'permission prompt', since: 8 }
  assert.equal(mostUrgent([d, q, p]).address, 'p'); assert.equal(mostUrgent([d, q, { ...p, focused: true }]).address, 'q')
  assert.equal(mostUrgent([{ ...d, focused: true }]).address, 'd'); assert.equal(mostUrgent([{ status: 'busy' }]), null)
})
test('a backgrounded session takes its job status', () => {
  const s = [{ pid: 2, kind: 'interactive', name: 'A', status: 'idle', parkedJobId: 'j', cwd: '/h/Work', sessionId: 'old', ancestors: [2, 1] }, { pid: 3, kind: 'bg', jobId: 'j', name: 'A', status: 'busy', cwd: '/h/Work', sessionId: 'new', ancestors: [3, 2, 1] }, { pid: 4, kind: 'bg', jobId: 'z', name: 'z', status: 'idle', cwd: '/h', ancestors: [4, 2, 1] }]
  const [a] = joinAgents([{ pid: 1, address: 'x', title: 'A' }], s, '/h')
  assert.equal(a.status, 'busy'); assert.equal(a.sessionId, 'new')
})
test('describe keeps everything and shows hidden characters', () => {
  assert.equal(describe('Bash', { command: 'ls\nrm x', description: 'd', run_in_background: true }), 'ls⏎rm x⏎[run_in_background: true]')
  assert.equal(describe('Bash', { command: 'a\u202eb\u200bc\u00a0d' }), 'a□b□c␣d')
  assert.match(describe('Write', { file_path: '/a', content: 'hi' }), /Write⏎file_path: \/a⏎content: hi/)
})
test('tiles never lose a character, or refuse', () => {
  for (const t of ['git push origin main', 'x'.repeat(500), 'a  b⏎ c ' + 'word '.repeat(60)]) {
    const got = tiles(t); assert.equal(got.length, TILES); assert.equal(got.flat().join(''), t); assert.ok(got.flat().every(l => l.length <= 11))
  }
  assert.equal(tiles('x'.repeat(11 * 6 * TILES)).flat().length, 66); assert.equal(tiles('x'.repeat(11 * 6 * TILES + 1)), null)
  assert.match(allowKey({ tiles: null }), /Too long/)
})
test('github', () => {
  assert.equal(repoOf('git@github.com:a/b.git\n'), 'a/b'); assert.equal(repoOf('https://github.com/a/b'), 'a/b'); assert.equal(repoOf('git@github.com:a/b"x.git'), null)
  const pr = (n, state, updatedAt) => ({ number: n, url: 'u', updatedAt, repository: { nameWithOwner: 'a/b' }, commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] } })
  const branch = p => ({ nameWithOwner: 'a/b', url: 'u', viewerPermission: p, defaultBranchRef: { name: 'main', target: { oid: '1', committedDate: '2026-12-25T00:00:00Z', statusCheckRollup: { state: 'FAILURE' } } } })
  const items = githubItems({ mine: { nodes: [pr(1, 'FAILURE', '2026-12-24T00:00:00Z'), pr(2, 'FAILURE', '2026-11-01T00:00:00Z'), pr(3, null, '2026-12-24T00:00:00Z')] }, review: { nodes: [pr(4, null, '2026-12-20T00:00:00Z')] }, r0: branch('ADMIN'), r1: branch('READ'), r2: null }, { 'a/b': 'my-app' }, now)
  assert.deepEqual(items.map(i => [i.kind, i.ref]), [['branch', 'main'], ['pr', 1], ['review', 4]]); assert.equal(items[0].name, 'My App')
})
test('messages', () => {
  const md = '## Done\n\nIt **works**, see [the PR](https://x.y/z) and `/home/me/a/b.txt`.\n\n| A | B |\n|---|---|\n| one | two |\n\n```js\nlet x = 1\n```\n- a_b * c\n- https://github.com/a/b/pull/1'
  assert.equal(spokenText(md), 'Done.\nIt works, see the PR and b.txt.\nA, B.\none, two.\nCode left out.\na_b * c.\nlink to github.com.')
  const p = messagePages(md); assert.equal(p.length, 1); assert.equal(p[0].length, TILES); assert.ok(p[0].flat().includes('A · B')); assert.ok(p[0].flat().join(' ').includes('let x = 1'))
  const long = messagePages('word '.repeat(700)); assert.ok(long.length > 1); assert.equal(long.flat(2).join(' ').split(' ').length, 700)
  assert.equal(messagePages('').length, 1)
})
test('questions', () => {
  const q = (question, multiSelect, n = 2) => ({ question, header: 'h', multiSelect, options: Array.from({ length: n }, (_, i) => ({ label: `L${i}` })) })
  const input = { questions: [q('a?', false), q('b?', true)], metadata: 1 }
  assert.equal(askable(input), input.questions); assert.equal(askable({ questions: [q('a?', false, 5)] }), null); assert.equal(askable({}), null)
  assert.deepEqual(answersInput({ input, questions: input.questions, picks: ['L1', ['L0', 'L1']] }), { ...input, answers: { 'a?': 'L1', 'b?': 'L0, L1' } })
})
test('usage', () => {
  const at = h => new Date(now + h * 3600e3).toISOString(), rec = (p, h) => ({ limitsFetchedAt: now, limits: [{ label: 'Session (5-hour)', percent: p, resetsAt: at(h) }, { label: 'Weekly (7-day)', percent: 0.1, resetsAt: at(24) }] })
  assert.equal(usageOf(rec(0.09, 3), now).five.full, null)
  assert.equal(usageOf(rec(0.8, 3), now).five.full, now + 0.5 * 3600e3) // 80% in 2 hours
  assert.equal(usageOf(rec(0.8, -1), now).five.used, 0); assert.equal(usageOf(null), null); assert.equal(usageOf({ limits: [] }), null)
  assert.match(usageKey(usageOf(rec(0.8, 3), now), now), /full in 30m/); assert.match(usageKey(usageOf(rec(1, 3), now), now), /back in 3h/)
})

test('meeting key follows Voxtype', async () => {
  const { meetingEvent, meetingKey } = await import('./state.mjs')
  const now = 1e12
  assert.equal(meetingEvent(null, { event: 'hello', status: 'idle' }, now), null)
  let r = meetingEvent(null, { event: 'status', status: 'recording' }, now)
  r = meetingEvent(r, { event: 'levels', t_ms: 5 * 60e3 }, now)
  assert.match(meetingKey(r, null, now), />5m</)
  r = meetingEvent(r, { event: 'status', status: 'paused' }, now)
  assert.match(meetingKey(r, null, now), /Paused/)
  assert.equal(meetingEvent(r, { event: 'segment' }, now), r)
  assert.equal(meetingEvent(r, { event: 'status', status: 'idle' }, now), null)
  assert.equal(meetingEvent(null, { event: 'levels', t_ms: 100 }, now), null)
})
