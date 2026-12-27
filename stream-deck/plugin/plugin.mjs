import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { readdir, readFile, open, rm, chmod } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { C, svg, nextMeeting, meetingKey, meetingEvent, agentsKey, slotKey, joinAgents, agentState, mostUrgent, nextKey, describe, tiles, tileKey, whoKey, allowKey, denyKey, repoOf, githubQuery, githubItems, githubKey, ghslotKey, messagePages, spokenText, msgtileKey, msgwhoKey, readKey, msgtalkKey, setNames, askable, answersInput, qtileKey, qwhoKey, qoptKey, qprevKey, qtalkKey, qnextKey, questionSpeech, usageOf, usageKey } from './state.mjs'

const HOLD_MS = 600, TALK_MS = 350
const runtime = process.env.XDG_RUNTIME_DIR
const deck = `${homedir()}/.local/bin/deck`
const arg = n => process.argv[process.argv.indexOf(n) + 1]
const ws = new WebSocket(`ws://127.0.0.1:${arg('-port')}`)
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m))

const run = (cmd, args, timeout = 15000) => new Promise(ok => execFile(cmd, args, { timeout, maxBuffer: 32e6 }, (err, out) => ok(err ? null : out)))
const start = (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', console.error).unref()
const notify = (title, text) => start('notify-send', ['--', title, text])
const render = source => new Promise(ok => {
  const p = execFile('rsvg-convert', ['-f', 'png'], { encoding: 'buffer' }, (err, png) => ok(err ? null : `data:image/png;base64,${png.toString('base64')}`))
  p.stdin.end(source)
})

const keys = new Map() // context -> { kind, shown }
const live = { dictate: 'idle', muted: false, recording: null, next: null, events: [], agents: [], sessions: [], github: null }
let requests = [] // what agents are asking, oldest first: permissions and questions
const approval = () => requests.find(q => !q.questions), question = () => requests.find(q => q.questions)
let reading = null // the message on the Message page: { sessionId, address, name, text, pages, page }
let speech = null // the running deck-speak
let talk = null // { context, address, label }

const draw = {
  dictate: () => live.dictate === 'recording' ? svg({ glyph: 0xf036c, label: 'Listening', color: '#ffffff', bg: '#c53b53', text: '#ffffff' })
    : live.dictate === 'transcribing' ? svg({ glyph: 0xf036c, label: 'Typing', color: C.yellow }) : svg({ glyph: 0xf036c, label: 'Dictate', color: C.red }),
  mic: () => live.muted ? svg({ glyph: 0xf036d, label: 'Muted', color: '#ffffff', bg: '#c53b53', text: '#ffffff' }) : svg({ glyph: 0xf036c, label: 'Mic on', color: C.green }),
  meeting: () => meetingKey(live.recording, live.next),
  agents: () => agentsKey(live.agents),
  slot: (key, context) => slotKey(live.agents[key.slot], Date.now(), talk?.context === context ? talk.label : null),
  next: () => nextKey(live.agents, requests),
  tile: key => { const r = approval(); return tileKey(r?.tiles ? r.tiles[key.slot] : r && key.slot === 0 ? ['Too long', 'to show', 'in full.', 'Open the', 'agent to', 'read it.'] : null) },
  who: () => whoKey(approval(), requests.filter(r => !r.questions).length - 1),
  allow: () => allowKey(approval()),
  deny: () => denyKey(approval()),
  qtile: key => qtileKey(question(), key.slot),
  qwho: () => qwhoKey(question()),
  qopt: key => qoptKey(question(), key.slot),
  qread: () => question() ? readKey(speech) : tileKey(null),
  qprev: () => qprevKey(question()),
  qtalk: (key, context) => qtalkKey(question(), talk?.context === context ? talk.label : null),
  qnext: () => qnextKey(question()),
  usage: () => usageKey(usageOf(live.usage)),
  msgtile: key => msgtileKey(reading?.pages[reading.page][key.slot]),
  msgwho: () => msgwhoKey(reading, readingAgent()),
  read: () => readKey(speech),
  msgtalk: (key, context) => msgtalkKey(talk?.context === context ? talk.label : null),
  github: () => githubKey(live.github),
  ghslot: key => ghslotKey(live.github?.[key.slot]),
}
// What a key is asking about, so a press only counts for what it showed.
const subject = kind => { const r = kind[0] === 'q' ? question() : approval(); return r && `${r.id}.${r.step}` }
async function refresh() {
  live.next = nextMeeting(live.events)
  await Promise.all([...keys].map(async ([context, key]) => {
    const source = draw[key.kind](key, context)
    const about = subject(key.kind), had = key.request
    if (source === key.shown && had === about) return
    key.shown = source; key.request = null
    const image = await render(source)
    if (key.shown !== source) return // something newer is on its way
    if (image) { if (had !== about) key.at = Date.now(); key.request = about; send({ event: 'setImage', context, payload: { image, target: 0 } }) } else key.shown = null
  }))
}

const press = {
  dictate: () => start(deck, ['dictate']),
  mic: () => start(deck, ['mic']),
  meeting: held => {
    if (held) return start(deck, ['meeting'])
    if (live.next?.link) return start('xdg-open', [live.next.link])
    start(deck, ['calendar'])
  },
  agents: (held, key) => {
    if (held || !live.agents.length) return start(deck, ['agent'])
    page(key.device, 'Agents')
  },
  slot: (held, key) => {
    const a = live.agents[key.slot]
    if (!a) return
    const i = requests.findIndex(r => r.sessionId === a.sessionId)
    if (i < 0) return a.sessionId ? showMessage(a, key.device) : focus(a.address)
    requests.unshift(...requests.splice(i, 1)); refresh(); page(key.device, pageFor(requests[0]))
  },
  next: (held, key) => {
    if (requests.length && !held) return page(key.device, pageFor(requests[0]))
    const a = mostUrgent(live.agents)
    if (!a) return start(deck, ['agent'])
    if (held || !a.sessionId) return focus(a.address)
    showMessage(a, key.device)
  },
  tile: () => {},
  msgtile: () => { if (reading) { reading.page = (reading.page + 1) % reading.pages.length; refresh() } },
  msgwho: () => { if (reading) focus(reading.address) },
  msgtalk: () => {},
  read: () => {
    if (speech) return hush()
    if (!reading?.text) return
    speak(spokenText(reading.text))
  },
  who: () => openRequest(approval()),
  allow: (held, key, seen) => {
    const r = approval()
    if (!r) return
    if (!r.tiles) return openRequest(r)
    // Only what was on the keys, in full, when the press began.
    if (seen === subject('allow')) decide(r, { behavior: 'allow' })
  },
  deny: (held, key, seen) => { const r = approval(); if (r && seen === subject('deny')) decide(r, { behavior: 'deny', message: 'Denied from the Stream Deck. Ask what to do instead.' }) },
  qtile: () => {},
  qwho: () => openRequest(question()),
  qopt: (held, key, seen) => {
    const r = question(), q = r?.questions[r.step], label = q?.options[key.slot]?.label
    if (!label || seen !== subject('qopt')) return
    if (!q.multiSelect) return answer(r, label)
    const picked = r.picks[r.step] ?? []
    r.picks[r.step] = picked.includes(label) ? picked.filter(l => l !== label) : [...picked, label]
    refresh()
  },
  qnext: (held, key, seen) => { const r = question(); if (r?.questions[r.step].multiSelect && r.picks[r.step]?.length && seen === subject('qnext')) answer(r, r.picks[r.step]) },
  qprev: () => { const r = question(); if (r?.step) { r.step--; refresh() } },
  qtalk: () => {},
  qread: () => { if (speech) return hush(); if (question()) speak(questionSpeech(question())) },
  usage: held => held ? usage(true) : start('xdg-open', ['https://claude.ai/settings/usage']),
  github: (held, key) => {
    if (held || !live.github?.length) return start('xdg-open', ['https://github.com/pulls'])
    page(key.device, 'GitHub')
  },
  ghslot: (held, key) => {
    const i = live.github?.[key.slot]
    if (!i) return
    if (held || i.kind === 'review' || !i.dir) return start('xdg-open', [i.url])
    start(deck, ['fix', i.dir, i.kind, i.repo, String(i.ref)])
  },
}

// OpenDeck only lets its own plugin switch pages directly; its command line can too.
const page = (device, profile) => start('opendeck', ['--process-message', JSON.stringify({ event: 'switchProfile', device, profile })])
const focus = address => run('hyprctl', ['dispatch', `hl.dsp.focus({ window = "address:${address}" })`])
const front = async () => { try { return JSON.parse(await run('hyprctl', ['activewindow', '-j'])).address } catch { return null } }
const sleep = ms => new Promise(ok => setTimeout(ok, ms))

// --- An agent's latest message, on the Message page ----------------------
const readingAgent = () => reading && live.agents.find(a => a.sessionId === reading.sessionId)
async function showMessage(a, device) {
  await loadMessage(a)
  page(device, 'Message')
}
async function loadMessage(a) {
  const text = await lastText(a)
  if (reading?.sessionId === a.sessionId && reading.text === text) return refresh()
  if (reading?.sessionId !== a.sessionId) hush()
  reading = { sessionId: a.sessionId, address: a.address, name: a.name, text, pages: messagePages(text ?? ''), page: 0 }
  refresh()
}
function speak(text) {
  const p = speech = spawn(`${homedir()}/.local/bin/deck-speak`, [], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] })
  p.on('error', console.error).on('close', () => { if (speech === p) { speech = null; refresh() } })
  p.stdin.on('error', () => {}).end(text); refresh()
}
function hush() { if (speech) try { process.kill(-speech.pid, 'SIGTERM') } catch {} }

// --- Permission requests: ~/.local/bin/deck-permission connects here -----
// The socket is a file only this user can open, so web pages cannot reach it.
let ids = 0
const socket = `${runtime}/deck-permission.sock`
const server = createServer(c => {
  let text = '', request = null
  c.setEncoding('utf8').on('error', () => {})
  c.on('data', d => {
    if (request) return
    text += d
    if (text.length > 4e6) return c.destroy()
    if (!text.includes('\n')) return
    let h; try { h = JSON.parse(text) } catch { return c.destroy() }
    const questions = h.tool_name === 'AskUserQuestion' ? askable(h.tool_input) : null
    if (h.tool_name === 'AskUserQuestion' && !questions) return c.end()
    request = { id: ++ids, sessionId: h.session_id, tool: String(h.tool_name), name: nameOf(h.session_id, h.cwd), step: 0, c,
      ...(questions ? { questions, input: h.tool_input, picks: [] } : { tiles: tiles(describe(h.tool_name, h.tool_input)) }) }
    requests.push(request); refresh()
  })
  // Answered in the terminal, or the agent stopped.
  c.on('close', () => request && drop(request))
})
const pageFor = r => r.questions ? 'Question' : 'Approve'
const nameOf = (id, cwd) => live.sessions.find(s => s.sessionId === id)?.name ?? String(cwd ?? 'Agent').split('/').pop()
function drop(r) {
  if (!requests.includes(r)) return
  requests = requests.filter(x => x !== r)
  refresh()
  // Leave the page once nothing is left on it.
  const open = [...keys.values()].find(k => k.kind === (r.questions ? 'qwho' : 'allow'))
  if (open && !(r.questions ? question() : approval())) page(open.device, 'Default')
}
function decide(r, decision) {
  r.c.end(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }))
  drop(r)
}
function answer(r, pick) {
  hush()
  r.picks[r.step] = pick
  if (r.step + 1 < r.questions.length) { r.step++; return refresh() }
  decide(r, { behavior: 'allow', updatedInput: answersInput(r) })
}
function openRequest(r) {
  const a = r && live.agents.find(a => a.sessionId === r.sessionId)
  if (a) focus(a.address); else if (r) notify('No window for this agent', `${r.name} is running in the background. Open it with: claude agents`)
}
// No top-level await in this file: it would delay ws.onopen past the connection
// opening, and the plugin would never register.
rm(socket, { force: true }).then(() => server.on('error', console.error).listen(socket, () => chmod(socket, 0o600)))

// --- Hold an agent's key to talk to it -----------------------------------
const spoken = `${runtime}/deck-talk.txt`
async function startTalk(context, a, ask) {
  if (talk || live.dictate !== 'idle') return notify('Already listening', 'Finish the current dictation first.')
  hush()
  talk = { context, address: a.address, sessionId: a.sessionId, name: a.name, label: 'Listening', ask }
  refresh()
  await rm(spoken, { force: true })
  talk.started = run('voxtype', ['record', 'start', `--file=${spoken}`])
}
async function endTalk(cancel) {
  const t = talk
  if (!t || t.ending) return
  t.ending = true
  try {
    while (!t.started) await sleep(20)
    const ok = await t.started
    if (cancel || ok === null) { run('voxtype', ['record', 'cancel']); if (ok === null) notify('Dictation did not start', 'Is voxtype running?'); return }
    t.label = 'Sending'; refresh()
    if (await run('voxtype', ['record', 'stop', '--wait', '--timeout', '40'], 45000) === null) return notify(t.name, "Didn't catch anything.")
    // One line, and never the start of a / or ! command.
    const text = (await readFile(spoken, 'utf8').catch(() => '')).replace(/[\p{C}\s]+/gu, ' ').replace(/^[^\p{L}\p{N}]+/u, '').trim()
    if (text && t.ask) {
      // The answer to the question that was up when the key went down.
      const r = question()
      if (r && t.ask === subject('qtalk')) answer(r, text); else notify(t.name, `That question is gone. You said: ${text}`)
    } else if (text) await say(t, text); else notify(t.name, "Didn't catch anything.")
  } finally { talk = null; rm(spoken, { force: true }); refresh() }
}
async function say(t, text) {
  const keep = why => { const p = spawn('wl-copy', ['--', text], { stdio: 'ignore' }); p.on('error', console.error); notify(why, `Not sent, but copied: ${text}`) }
  await agents()
  const a = live.agents.find(a => a.address === t.address && a.sessionId === t.sessionId)
  if (!a) return keep(`${t.name} has closed`)
  // Typing at a prompt could answer it.
  if (['approve', 'question'].includes(agentState(a)) || requests.some(r => r.sessionId === a.sessionId)) return keep(`${a.name} is asking you something`)
  const before = await front()
  await focus(a.address)
  for (let i = 0; i < 20 && await front() !== a.address; i++) await sleep(50)
  if (await front() !== a.address) return keep(`Couldn't reach ${a.name}`)
  await run('wtype', ['--', text])
  await sleep(200)
  if (await front() !== a.address) return notify(a.name, 'Typed but not sent, because the window changed.')
  await run('wtype', ['-k', 'Return'])
  await sleep(100)
  if (before && before !== a.address) focus(before)
}

// The agent's latest message, from the end of its transcript.
async function lastText({ sessionId, cwd }) {
  if (!sessionId) return null
  let file
  try {
    file = await open(`${homedir()}/.claude/projects/${cwd.replace(/[^a-zA-Z0-9]/g, '-')}/${sessionId}.jsonl`)
    const { size } = await file.stat(), length = Math.min(size, 2e6)
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, size - length)
    for (const line of buffer.toString().split('\n').reverse()) {
      if (!line.includes('"assistant"')) continue
      let m; try { m = JSON.parse(line) } catch { continue }
      const text = m.type === 'assistant' && !m.isSidechain && m.message.content.findLast?.(c => c.type === 'text')?.text
      if (text) return text
    }
  } catch (e) { console.error(e.message) } finally { await file?.close() }
  return null
}

const down = new Map()
ws.onopen = () => send({ event: arg('-registerEvent'), uuid: arg('-pluginUUID') })
ws.onclose = () => process.exit()
ws.onmessage = ({ data }) => {
  const { event, action, context, device, payload } = JSON.parse(data)
  const kind = action?.split('.').pop()
  if (!press[kind]) return
  if (event === 'willAppear') { keys.set(context, { kind, device, slot: payload?.settings?.slot }); refresh() }
  if (event === 'willDisappear') { keys.delete(context); clearTimeout(down.get(context)?.timer); down.delete(context); if (talk?.context === context) endTalk(true) }
  if (event === 'keyDown') {
    const key = keys.get(context), d = { at: Date.now() }
    // A request that only just appeared does not count as seen.
    if (key?.request && Date.now() - key.at > 500) d.seen = key.request
    const a = kind === 'slot' ? live.agents[key?.slot] : kind === 'msgtalk' ? readingAgent() : kind === 'qtalk' ? question() : null
    if (a?.sessionId) d.timer = setTimeout(() => { d.talking = true; startTalk(context, a, kind === 'qtalk' ? subject('qtalk') : undefined) }, kind === 'slot' ? TALK_MS : 100)
    down.set(context, d)
  }
  if (event === 'keyUp') {
    const d = down.get(context)
    down.delete(context); clearTimeout(d?.timer)
    if (d?.talking) { if (talk?.context === context) endTalk() } else if (d) press[kind](Date.now() - d.at >= HOLD_MS, keys.get(context) ?? { device, slot: payload?.settings?.slot }, d.seen)
  }
}

// Follow a command's output, restarting it if it stops.
const children = new Set()
function follow(cmd, args, onLine) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] })
  children.add(p)
  createInterface({ input: p.stdout }).on('line', onLine)
  const again = () => { if (children.delete(p)) setTimeout(follow, 5000, cmd, args, onLine) }
  p.on('error', again).on('exit', again)
}
process.on('exit', () => { hush(); children.forEach(p => p.kill()) })
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => process.exit())

const json = (line, f) => { try { f(JSON.parse(line)) } catch {} }
follow('voxtype', ['status', '--follow', '--format', 'json'], l => json(l, s => { live.dictate = s.alt ?? s.class ?? 'idle'; refresh() }))
// Voxtype reports its meetings on a socket: a hello with the current status, then changes and sound levels.
function meetings() {
  const c = connect(`${runtime}/voxtype/meeting.sock`)
  createInterface({ input: c }).on('error', () => {}).on('line', l => json(l, e => {
    const was = live.recording
    live.recording = meetingEvent(was, e)
    if (!was !== !live.recording || was?.paused !== live.recording?.paused) refresh()
  }))
  c.on('error', () => {}).on('close', () => { live.recording = null; refresh(); setTimeout(meetings, 5000) })
}
meetings()

let micTimer
const mic = async () => { live.muted = /MUTED/.test(await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SOURCE@']) ?? ''); refresh() }
follow('pactl', ['subscribe'], l => { if (/source|server/.test(l)) { clearTimeout(micTimer); micTimer = setTimeout(mic, 80) } })
mic()

const day = d => new Date(d - new Date(d).getTimezoneOffset() * 60e3).toISOString().slice(0, 10)
async function calendar() {
  const out = await run('caldir', ['--json', 'events', '--from', day(Date.now()), '--to', day(Date.now() + 864e5)])
  if (out) json(out, e => { live.events = e; refresh() })
}
async function ancestors(pid) {
  const chain = []
  while (pid > 1 && chain.length < 12) {
    chain.push(pid)
    pid = Number((await readFile(`/proc/${pid}/status`, 'utf8')).match(/^PPid:\s*(\d+)/m)[1])
  }
  return chain
}
async function sessions() {
  const dir = `${homedir()}/.claude/sessions`
  const files = (await readdir(dir).catch(() => [])).filter(f => /^\d+\.json$/.test(f))
  const all = await Promise.all(files.map(async f => {
    try { const s = JSON.parse(await readFile(`${dir}/${f}`, 'utf8')); return { ...s, ancestors: await ancestors(s.pid) } } catch { return null } // ended
  }))
  return all.filter(Boolean)
}
async function agents() {
  const [out, open] = await Promise.all([run('hyprctl', ['clients', '-j']), sessions()])
  live.sessions = open
  if (out) json(out, c => { live.agents = joinAgents(c.filter(w => w.class === 'org.omarchy.agent'), open, homedir()); refresh() })
}
calendar(); setInterval(calendar, 120e3)
agents(); setInterval(async () => {
  await agents()
  // Keep the page current while it is open, but not in the middle of reading aloud.
  const a = readingAgent()
  if (a && !speech && [...keys.values()].some(k => k.kind === 'msgwho')) loadMessage(a)
}, 2000)
setInterval(refresh, 10e3) // countdowns

async function github() {
  const work = `${homedir()}/Work`, dirs = {}
  await Promise.all((await readdir(work, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory()).map(async d => {
    const config = await readFile(`${work}/${d.name}/.git/config`, 'utf8').catch(() => '')
    const repo = repoOf(config.match(/\[remote "origin"\][^[]*?url = (.+)/)?.[1] ?? '')
    if (repo) dirs[repo] = d.name
  }))
  // gh exits with an error when one repository is unreadable, so a bad reply just keeps the last state.
  const out = await run('gh', ['api', 'graphql', '-f', `query=${githubQuery(Object.keys(dirs))}`], 30000)
  if (out) json(out, r => { live.github = githubItems(r.data, dirs); refresh() })
}
github(); setInterval(github, 180e3)

// Omarchy keeps the record; ask it to refresh every few minutes.
async function usage(force) {
  await run('omarchy-agent-usage-update', [...(force ? ['--force'] : []), 'claude'], 30000)
  live.usage = await readFile(`${homedir()}/.local/state/omarchy/agents/usage/claude.json`, 'utf8').then(JSON.parse).catch(() => live.usage)
  refresh()
}
usage(); setInterval(usage, 180e3)
readFile(new URL('names.json', import.meta.url), 'utf8').then(t => { setNames(JSON.parse(t)); refresh() }).catch(() => {})
