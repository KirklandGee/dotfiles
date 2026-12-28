// The macOS version of ../plugin/plugin.mjs, for the Elgato app, Rex and superwhisper.
// Every key is the same action; layout.json says what each one shows.
import { execFile, spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { readdir, readFile, open, rm, chmod, mkdir, writeFile, access } from 'node:fs/promises'
import { createServer } from 'node:net'
import { C, svg, agentsKey, slotKey, joinAgents, agentState, mostUrgent, nextKey, describe, tiles, tileKey, whoKey, allowKey, denyKey, repoOf, githubQuery, githubItems, githubKey, ghslotKey, messagePages, spokenText, msgtileKey, msgwhoKey, readKey, msgtalkKey, setNames, askable, answersInput, qtileKey, qwhoKey, qoptKey, qprevKey, qtalkKey, qnextKey, questionSpeech, usageOf, usageKey } from './state.mjs'

const HOLD_MS = 600, TALK_MS = 350
// Apps start with a bare PATH.
process.env.PATH = [`${homedir()}/.local/bin`, `${homedir()}/.local/share/mise/shims`, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? '/usr/bin:/bin'].join(':')
const runtime = `${homedir()}/.cache/deck`
const WORK = `${homedir()}/repos`
const REX = `${homedir()}/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex`
const deck = `${homedir()}/.local/bin/deck`
const arg = n => process.argv[process.argv.indexOf(n) + 1]
const ws = new WebSocket(`ws://127.0.0.1:${arg('-port')}`)
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m))

const run = (cmd, args, timeout = 15000) => new Promise(ok => execFile(cmd, args, { timeout, maxBuffer: 32e6 }, (err, out) => ok(err ? null : out)))
const start = (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', console.error).unref()
const notify = (title, text) => start(deck, ['notify', title, text])
const render = async source => {
  if (source.startsWith('/')) return readFile(source).then(b => `data:image/png;base64,${b.toString('base64')}`).catch(() => null)
  return new Promise(ok => {
    const p = execFile('rsvg-convert', ['-f', 'png'], { encoding: 'buffer' }, (err, png) => ok(err ? null : `data:image/png;base64,${png.toString('base64')}`))
    p.on('error', console.error); p.stdin.on('error', () => {})
    p.stdin.end(source.replaceAll('Liberation Sans', 'Arial').replaceAll('Liberation Mono', 'Menlo'))
  })
}

const keys = new Map() // context -> { index, device, kind, slot, shown }
const live = { muted: false, agents: [], sessions: [], github: null }
let requests = [] // what agents are asking, oldest first: permissions and questions
const approval = () => requests.find(q => !q.questions), question = () => requests.find(q => q.questions)
let reading = null // the message on the Message page: { sessionId, address, name, text, pages, page }
let speech = null // the running deck-speak
let talk = null // { context, address, label }

const blankKey = tileKey(null)
const draw = {
  blank: () => blankKey,
  go: key => key.image,
  run: key => key.image,
  dictate: () => svg({ glyph: 0xf036c, label: 'Dictate', color: C.red }),
  mic: () => live.muted ? svg({ glyph: 0xf036d, label: 'Muted', color: '#ffffff', bg: '#c53b53', text: '#ffffff' }) : svg({ glyph: 0xf036c, label: 'Mic on', color: C.green }),
  meeting: () => svg({ glyph: 0xf00ed, label: 'Calendar', color: C.yellow }),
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
  blank: () => {},
  go: (held, key) => page(key.device, key.page),
  run: (held, key) => start(deck, key.args),
  dictate: () => start(deck, ['dictate']),
  mic: async () => { await run(deck, ['mic']); mic() },
  meeting: () => start(deck, ['calendar']),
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
  usage: () => start('open', ['https://claude.ai/settings/usage']),
  github: (held, key) => {
    if (held || !live.github?.length) return start('open', ['https://github.com/pulls'])
    page(key.device, 'GitHub')
  },
  ghslot: (held, key) => {
    const i = live.github?.[key.slot]
    if (!i) return
    if (held || i.kind === 'review' || !i.dir) return start('open', [i.url])
    start(deck, ['fix', i.dir, i.kind, i.repo, String(i.ref)])
  },
}

// --- Pages ---------------------------------------------------------------
// layout.json: 15 keys a page, row by row. "run x" is `deck x`, "go x" opens page x, and
// anything else is a live key, with its slot number if it has one.
const here = `${import.meta.dirname}/` // not a URL's path, which turns spaces into %20
const pages = {}
let current = 'Default'
async function loadPages() {
  for (const [name, list] of Object.entries(JSON.parse(await readFile(`${here}layout.json`, 'utf8')))) pages[name] = list.map(k => {
    const [kind, ...args] = k.split(' ')
    if (kind === 'go') return { kind, page: args[0], image: `${here}icons/go-${args[0] === 'Ask' ? 'ask' : 'default'}.png` }
    if (kind === 'run') return { kind, args, image: `${here}icons/${args[0]}.png` }
    return press[kind] ? { kind, slot: args.length ? Number(args[0]) : undefined } : { kind: 'blank' }
  })
}
const place = key => Object.assign(key, { kind: 'blank', slot: undefined, page: undefined, args: undefined, image: undefined, request: null, shown: null }, pages[current]?.[key.index])
function page(device, name) {
  if (!pages[name]) return
  // A press that began on the old page does not count on the new one.
  down.forEach(d => clearTimeout(d.timer)); down.clear()
  if (talk) endTalk(true)
  current = name
  keys.forEach(place); refresh()
}
const focus = address => run(deck, ['focus', address])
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
mkdir(runtime, { recursive: true, mode: 0o700 }).then(() => rm(socket, { force: true })).then(() => server.on('error', console.error).listen(socket, () => chmod(socket, 0o600)))

// --- Hold an agent's key to talk to it -----------------------------------
const spoken = `${runtime}/talk.wav`
let recorder = null
async function startTalk(context, a, ask) {
  if (talk) return notify('Already listening', 'Finish the current dictation first.')
  hush()
  talk = { context, address: a.address, sessionId: a.sessionId, name: a.name, label: 'Listening', ask }
  refresh()
  await rm(spoken, { force: true })
  const p = recorder = spawn(`${homedir()}/.local/bin/deck-record`, [spoken], { stdio: 'ignore' })
  talk.done = new Promise(ok => p.on('error', () => ok(false)).on('exit', code => ok(code === 0)))
}
async function endTalk(cancel) {
  const t = talk
  if (!t || t.ending) return
  t.ending = true
  try {
    recorder?.kill('SIGTERM')
    if (!cancel) { t.label = 'Sending'; refresh() }
    const ok = await t.done
    if (cancel) return
    if (!ok) return notify('Could not record', 'Allow the microphone for Stream Deck in System Settings, Privacy & Security.')
    const heard = await run(deck, ['transcribe', spoken], 45000)
    if (heard === null) return notify(t.name, 'Could not turn that into text.')
    // One line, and never the start of a / or ! command.
    const text = heard.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[\p{C}\s]+/gu, ' ').replace(/^[^\p{L}\p{N}]+/u, '').trim()
    if (text && t.ask) {
      // The answer to the question that was up when the key went down.
      const r = question()
      if (r && t.ask === subject('qtalk')) answer(r, text); else notify(t.name, `That question is gone. You said: ${text}`)
    } else if (text) await say(t, text); else notify(t.name, "Didn't catch anything.")
  } finally { talk = null; recorder = null; rm(spoken, { force: true }); refresh() }
}
async function say(t, text) {
  const keep = why => { const p = spawn('pbcopy', { stdio: ['pipe', 'ignore', 'ignore'] }); p.on('error', console.error); p.stdin.end(text); notify(why, `Not sent, but copied: ${text}`) }
  await agents()
  const a = live.agents.find(a => a.address === t.address && a.sessionId === t.sessionId)
  if (!a) return keep(`${t.name} has closed`)
  // Typing at a prompt could answer it.
  if (['approve', 'question'].includes(agentState(a)) || requests.some(r => r.sessionId === a.sessionId)) return keep(`${a.name} is asking you something`)
  if (!a.address.startsWith('block:')) return keep(`${a.name} is not in Rex`)
  // Straight to its pane, whatever window is in front.
  if (await run(REX, ['send', '-b', a.address, '--', text]) === null) return keep(`Couldn't reach ${a.name}`)
  await sleep(200)
  if (await run(REX, ['send-key', '-b', a.address, 'enter']) === null) notify(a.name, 'Typed but not sent.')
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
ws.onopen = () => { send({ event: arg('-registerEvent'), uuid: arg('-pluginUUID') }); firstRun() }
ws.onclose = () => process.exit()
ws.onmessage = ({ data }) => {
  const { event, context, device, payload } = JSON.parse(data)
  if (!context) return
  if (event === 'willAppear') {
    const { column = 0, row = 0 } = payload?.coordinates ?? {}
    keys.set(context, place({ device, index: row * 5 + column })); refresh()
  }
  const kind = keys.get(context)?.kind
  if (!kind) return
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
    if (d?.talking) { if (talk?.context === context) endTalk() } else if (d) press[kind](Date.now() - d.at >= HOLD_MS, keys.get(context), d.seen)
  }
}

process.on('exit', () => { hush(); recorder?.kill() })
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => process.exit())

const json = (line, f) => { try { f(JSON.parse(line)) } catch {} }
// Show the bundled profile once, the first time the plugin runs.
async function firstRun() {
  const mark = `${runtime}/profile-shown`
  if (await access(mark).then(() => true, () => false)) return
  let info; try { info = JSON.parse(arg('-info')) } catch { return }
  const d = info.devices?.find(d => d.type === 0)
  if (!d) return
  send({ event: 'switchToProfile', context: arg('-pluginUUID'), device: d.id, payload: { profile: 'Live keys' } })
  await mkdir(runtime, { recursive: true, mode: 0o700 }); await writeFile(mark, '')
}

const mic = async () => { live.muted = (await run('osascript', ['-e', 'input volume of (get volume settings)']))?.trim() === '0'; refresh() }
mic(); setInterval(mic, 5000)

// pid -> its parents, itself first
async function processes() {
  const parent = new Map(), name = new Map()
  for (const l of (await run('ps', ['-axo', 'pid=,ppid=,comm=']) ?? '').split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)
    if (m) { parent.set(+m[1], +m[2]); name.set(+m[1], m[3]) }
  }
  return pid => { const chain = []; while (pid > 1 && parent.has(pid) && chain.length < 12) { chain.push(pid); pid = parent.get(pid) } return { chain, app: chain.map(p => name.get(p)).join('\n') } }
}
async function sessions() {
  const dir = `${homedir()}/.claude/sessions`
  const files = (await readdir(dir).catch(() => [])).filter(f => /^\d+\.json$/.test(f))
  const above = await processes()
  const all = await Promise.all(files.map(async f => {
    try { const s = JSON.parse(await readFile(`${dir}/${f}`, 'utf8')); const { chain, app } = above(s.pid); return chain.length ? { ...s, ancestors: chain, app } : null } catch { return null } // ended
  }))
  return all.filter(Boolean)
}
// Which Rex pane each session is in. Asked once per session, as it takes a call per pane.
const panes = new Map() // pid -> { address, tried }
async function locate(list) {
  for (const pid of panes.keys()) if (!list.some(s => s.pid === pid)) panes.delete(pid)
  const lost = list.filter(s => /\/rex(\n|$)/.test(s.app) && !panes.get(s.pid)?.address && Date.now() - (panes.get(s.pid)?.tried ?? 0) > 10e3)
  if (!lost.length) return
  lost.forEach(s => panes.set(s.pid, { tried: Date.now() }))
  const ask = async (...args) => { try { return JSON.parse(await run(REX, args)) } catch { return null } }
  for (const { session_id } of (await ask('ls', '--json'))?.sessions ?? [])
    await Promise.all(((await ask('block', 'ls', '-s', session_id, '--json'))?.blocks ?? []).map(async b => {
      const root = (await ask('block', 'call', '-b', b.block_id, 'process'))?.child?.pid
      const s = root && lost.find(s => s.ancestors.includes(root))
      if (s) panes.set(s.pid, { address: b.block_id })
    }))
}
let looking = null
const agents = () => looking ??= (async () => {
  const open = await sessions()
  await locate(open)
  live.sessions = open
  const windows = open.filter(s => s.kind !== 'bg').map(s => ({ pid: s.pid, title: s.name ?? '', focusHistoryID: 1,
    address: panes.get(s.pid)?.address ?? (/ghostty/i.test(s.app) ? 'app:Ghostty' : /\/rex(\n|$)/.test(s.app) ? 'app:Rex' : 'app:') }))
  live.agents = joinAgents(windows, open, homedir()).map(a => a.cwd === WORK ? { ...a, project: null } : a)
  refresh()
})().catch(console.error).finally(() => { looking = null })
agents(); setInterval(async () => {
  await agents()
  // Keep the page current while it is open, but not in the middle of reading aloud.
  const a = readingAgent()
  if (a && !speech && [...keys.values()].some(k => k.kind === 'msgwho')) loadMessage(a)
}, 2000)
setInterval(refresh, 10e3) // ages

// Work repositories are shared, so only what this user wrote or was asked by name to
// review counts: a failing main branch is left out unless its last commit is theirs.
const mineOnly = q => q.replace('query{', 'query{viewer{login} ').replace(' review-requested:@me', ' user-review-requested:@me').replaceAll('committedDate', 'committedDate author{user{login}}')
const dropOthers = data => Object.fromEntries(Object.entries(data).filter(([k, r]) => !/^r\d+$/.test(k) || (r?.defaultBranchRef?.target.author?.user?.login ?? '') === data.viewer.login))
async function github() {
  const work = WORK, dirs = {}
  await Promise.all((await readdir(work, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory()).map(async d => {
    const config = await readFile(`${work}/${d.name}/.git/config`, 'utf8').catch(() => '')
    const repo = repoOf(config.match(/\[remote "origin"\][^[]*?url = (.+)/)?.[1] ?? '')
    if (repo) dirs[repo] = d.name
  }))
  // gh exits with an error when one repository is gone, but still prints the rest.
  const out = await new Promise(ok => execFile('gh', ['api', 'graphql', '-f', `query=${mineOnly(githubQuery(Object.keys(dirs)))}`], { timeout: 30000, maxBuffer: 32e6 }, (err, out) => ok(out)))
  if (out) json(out, r => { live.github = githubItems(dropOthers(r.data), dirs); refresh() })
}
github(); setInterval(github, 180e3)

// Usage has no source on this machine: a usage key opens the usage page.
readFile(new URL('names.json', import.meta.url), 'utf8').then(t => { setNames(JSON.parse(t)); refresh() }).catch(() => {})

loadPages().then(() => { keys.forEach(place); refresh() }).catch(console.error)
