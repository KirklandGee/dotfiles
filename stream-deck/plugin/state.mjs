// Pure logic, kept apart from plugin.mjs so it can be tested.
export const C = { bg: '#1a1b26', text: '#c0caf5', dim: '#565f89', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68', blue: '#7aa2f7', magenta: '#bb9af7' }

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export function svg({ glyph, big, label, color = C.blue, bg = C.bg, text = C.text }) {
  const middle = big
    ? `<text x="72" y="80" font-family="Liberation Sans" font-weight="bold" font-size="${String(big).length > 4 ? 38 : 52}" text-anchor="middle" fill="${color}">${esc(big)}</text>`
    : `<text x="72" y="84" font-family="JetBrainsMono Nerd Font" font-size="76" text-anchor="middle" fill="${color}">&#x${glyph.toString(16)};</text>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="${bg}"/>${middle}<text x="72" y="126" font-family="Liberation Sans" font-weight="bold" font-size="24" text-anchor="middle" fill="${text}">${esc(label)}</text></svg>`
}

const prop = (e, n) => e.x_properties?.find(p => p.name === n)?.value
export function nextMeeting(events, now = Date.now()) {
  return events
    .filter(e => !e.all_day && e.status !== 'cancelled' && e.rsvp !== 'declined' && e.availability !== 'free')
    .filter(e => !['outOfOffice', 'focusTime', 'workingLocation'].includes(prop(e, 'X-GOOGLE-EVENT-TYPE')))
    .map(e => ({ title: e.title || 'Meeting', start: Date.parse(e.start), end: Date.parse(e.end), link: joinLink(e) }))
    // Within 12 hours, and dropped once it is over or 15 minutes in.
    .filter(e => e.end > now && e.start > now - 15 * 60e3 && e.start < now + 12 * 3600e3)
    .sort((a, b) => a.start - b.start)[0] ?? null
}
export function joinLink(e) {
  const text = [prop(e, 'X-GOOGLE-CONFERENCE'), e.url, e.location, e.description].filter(Boolean).join('\n')
  return text.match(/https:\/\/(?:[\w-]+\.)*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com)\/[^\s"<>]+/)?.[0].replaceAll('&amp;', '&') ?? null
}
export const short = s => { const w = s.replace(/[^\p{L}\p{N} &-]/gu, ' ').trim(); return w.length <= 10 ? w : (w.split(/\s+/)[0] || 'Meeting').slice(0, 10) }
export function until(ms) { const m = Math.ceil(ms / 60e3); return m <= 0 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` }

// What is being recorded after one of Voxtype's meeting events. Sound levels carry the time recorded so far.
export function meetingEvent(recording, e, now = Date.now()) {
  if (e.event === 'levels') return recording && Number.isFinite(e.t_ms) ? { ...recording, started: now - e.t_ms } : recording
  if (e.event !== 'hello' && e.event !== 'status') return recording
  if (e.status !== 'recording' && e.status !== 'paused') return null
  return { started: recording?.started ?? now, paused: e.status === 'paused' }
}
export function meetingKey(recording, next, now = Date.now()) {
  if (recording?.paused) return svg({ glyph: 0xf03e4, label: 'Paused', color: C.yellow })
  if (recording) return svg({ big: `${Math.max(0, Math.floor((now - recording.started) / 60e3))}m`, label: 'REC', color: '#ffffff', bg: '#c53b53', text: '#ffffff' })
  if (!next) return svg({ glyph: 0xf00ed, label: 'No calls', color: C.dim })
  const soon = next.start - now <= 5 * 60e3
  return svg({ big: until(next.start - now), label: short(next.title), color: soon ? C.bg : C.yellow, bg: soon ? C.yellow : C.bg, text: soon ? C.bg : C.text })
}
// Claude shows a spinner in its window title while it works.
export const busy = title => /^\s*[◐◓◑◒\u2801-\u28ff]/u.test(title)
// Why an agent is waiting: approve, question, done, or working.
export function agentState(a) {
  if (!a.status) return busy(a.title) ? 'working' : 'done'
  if (a.status === 'busy') return 'working'
  if (a.status === 'waiting') return a.waitingFor === 'permission prompt' ? 'approve' : 'question'
  return 'done'
}
export const LOOK = {
  approve: { label: 'Approve?', bg: '#c53b53', text: '#ffffff' },
  question: { label: 'Question', bg: '#ff9e64', text: '#1a1b26' },
  done: { label: 'Finished', bg: '#9ece6a', text: '#1a1b26' },
  working: { label: 'Working', bg: '#3b4261', text: '#c0caf5' },
}
const RANK = ['approve', 'question', 'done']
export function agentsKey(list) {
  if (!list.length) return svg({ glyph: 0xf06a9, label: 'New agent', color: C.dim })
  const states = list.map(agentState), top = RANK.find(r => states.includes(r))
  if (!top) return svg({ big: String(list.length), label: 'working', color: C.magenta })
  const n = states.filter(s => s === top).length
  return svg({ big: String(list.length), label: `${n} ${{ approve: 'approve', question: 'asking', done: 'finished' }[top]}`, color: LOOK[top].bg })
}
// The agent to look at next. Blocked ones first, longest wait first; then the
// latest to finish. The window already in front is skipped if there is another.
export function mostUrgent(list) {
  const order = list.filter(a => agentState(a) !== 'working').sort((a, b) => {
    const x = agentState(a), y = agentState(b)
    return RANK.indexOf(x) - RANK.indexOf(y) || (x === 'done' ? (b.since ?? 0) - (a.since ?? 0) : (a.since ?? 0) - (b.since ?? 0))
  })
  return order.find(a => !a.focused) ?? order[0] ?? null
}
const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#000"/></svg>'
const card = (bar, name, foot, look) => {
  const lines = wrap(name, 23, 132, foot ? 3 : 4)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" font-family="Liberation Sans" font-weight="bold" text-anchor="middle"><rect width="144" height="144" fill="${C.bg}"/><rect width="144" height="32" fill="${look.bg}"/><text x="72" y="23" font-size="19" fill="${look.text}">${esc(bar)}</text>${lines.map((l, i) => `<text x="72" y="${58 + i * 25}" font-size="23" fill="#ffffff">${esc(l)}</text>`).join('')}${foot ? `<text x="72" y="137" font-size="18" fill="${C.blue}">${esc(wrap(foot, 18, 136, 1)[0])}</text>` : ''}</svg>`
}
export function nextKey(list, requests) {
  const q = requests[0]
  if (q?.questions) return card(requests.length > 1 ? `${requests.length} waiting` : 'Question', q.name, q.questions[q.step].header, LOOK.question)
  if (requests.length) return card(requests.length > 1 ? `${requests.length} to approve` : 'Approve?', requests[0].name, requests[0].tool, LOOK.approve)
  const a = mostUrgent(list)
  if (!a) return svg({ glyph: 0xf012c, label: list.length ? 'All busy' : 'No agents', color: C.dim })
  const look = LOOK[agentState(a)]
  return card(look.label, a.name, a.project, look)
}

// --- Permission requests -------------------------------------------------
// Everything the tool was given, with characters that could hide something
// made visible. Allow relies on this being complete; only Bash's own description
// and timeout are left out, as they do not change what runs.
export function describe(tool, input) {
  const { command, description, timeout, ...rest } = input ?? {}
  const show = v => typeof v === 'string' ? v : JSON.stringify(v)
  const parts = tool === 'Bash' && typeof command === 'string'
    ? [command, ...Object.entries(rest).map(([k, v]) => `[${k}: ${show(v)}]`)]
    : [tool, ...Object.entries(input ?? {}).map(([k, v]) => `${k}: ${show(v)}`)]
  return parts.join('\n').replace(/\r?\n/g, '⏎').replace(/\t/g, '⇥').replace(/[\p{C}\p{M}]/gu, '□').replace(/[^\S ]/gu, '␣')
}
export const TILES = 11
const COLS = 11, ROWS = 6
// Text over the tiles in reading order; null when it does not all fit.
export function tiles(text) {
  const cell = c => c.codePointAt(0) < 0x250 || '⏎⇥□␣'.includes(c) ? 1 : 2
  const lines = []; let line = '', used = 0
  const flush = () => { lines.push(line); line = ''; used = 0 }
  for (const word of text.match(/ +|⏎|[^ ⏎]+/g) ?? []) {
    const size = [...word].reduce((n, c) => n + cell(c), 0)
    if (used && used + size > COLS && size <= COLS) flush()
    for (const c of word) { if (used + cell(c) > COLS) flush(); line += c; used += cell(c) }
    if (word === '⏎') flush()
  }
  if (line) flush()
  if (lines.length > TILES * ROWS) return null
  return Array.from({ length: TILES }, (_, i) => lines.slice(i * ROWS, (i + 1) * ROWS))
}
export function tileKey(lines) {
  if (!lines?.length) return blank
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" font-family="Liberation Mono" font-weight="bold" font-size="20"><rect width="144" height="144" fill="${C.bg}"/>${lines.map((l, i) => `<text xml:space="preserve" x="6" y="${22 + i * 23}" fill="#ffffff">${esc(l)}</text>`).join('')}</svg>`
}
export const whoKey = (r, more) => r ? card(more ? `+${more} more` : r.tool.replace(/^mcp__/, ''), r.name, 'Open it', LOOK.approve) : blank
export const allowKey = r => !r ? blank : r.tiles ? svg({ glyph: 0xf012c, label: 'Allow', color: '#ffffff', bg: '#41803a', text: '#ffffff' }) : svg({ glyph: 0xf03cc, label: 'Too long', color: C.bg, bg: C.yellow, text: C.bg })
export const denyKey = r => r ? svg({ glyph: 0xf0156, label: 'Deny', color: '#ffffff', bg: '#c53b53', text: '#ffffff' }) : blank

// --- Questions with options ----------------------------------------------
// The questions if the deck can show them all, else null (answer in the terminal).
export function askable(input) {
  const list = input?.questions
  const ok = Array.isArray(list) && list.length && list.every(q => typeof q?.question === 'string' && Array.isArray(q.options) && q.options.length && q.options.length <= 4 && q.options.every(o => typeof o?.label === 'string'))
  return ok ? list : null
}
export const answersInput = r => ({ ...r.input, answers: Object.fromEntries(r.questions.map((q, i) => [q.question, [r.picks[i]].flat().join(', ')])) })
export const qtileKey = (r, slot) => msgtileKey(r && wrap(r.questions[r.step].question, 20, 134, 24).slice(slot * 6, slot * 6 + 6))
export const qwhoKey = r => r ? card(r.questions.length > 1 ? `${r.step + 1} of ${r.questions.length}` : 'Question', r.name, 'Open it', LOOK.question) : blank
export function qoptKey(r, slot) {
  const q = r?.questions[r.step], o = q?.options[slot]
  if (!o) return blank
  const on = [r.picks[r.step] ?? []].flat().includes(o.label), label = wrap(o.label, 21, 134, 3), y = 32 + label.length * 24
  const about = o.description ? wrap(o.description, 15, 134, Math.floor((140 - y) / 17)) : []
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" font-family="Liberation Sans" text-anchor="middle"><rect width="144" height="144" fill="${on ? '#41803a' : '#24283b'}"/><rect width="144" height="6" fill="${LOOK.question.bg}"/>${label.map((l, i) => `<text x="72" y="${30 + i * 24}" font-size="21" font-weight="bold" fill="#ffffff">${esc(l)}</text>`).join('')}${about.map((l, i) => `<text x="72" y="${y + 8 + i * 17}" font-size="15" fill="${C.text}">${esc(l)}</text>`).join('')}</svg>`
}
export const qprevKey = r => r?.step ? svg({ glyph: 0xf004d, label: 'Previous', color: C.blue }) : blank
export const qtalkKey = (r, label) => !r ? blank : label ? msgtalkKey(label) : svg({ glyph: 0xf036c, label: 'Hold: other', color: C.magenta })
export const qnextKey = r => !r?.questions[r.step].multiSelect ? blank : r.picks[r.step]?.length ? svg({ glyph: 0xf012c, label: r.step + 1 < r.questions.length ? 'Next' : 'Send', color: '#ffffff', bg: '#41803a', text: '#ffffff' }) : svg({ glyph: 0xf012c, label: 'Pick any', color: C.dim })
export const questionSpeech = r => { const q = r.questions[r.step]; return [q.question, ...q.options.map((o, i) => `Option ${i + 1}: ${o.label}.`)].join('\n') }

// --- Claude usage ----------------------------------------------------------
// From Omarchy's record. A window that has reset since then counts as empty.
export function usageOf(record, now = Date.now()) {
  const find = (re, length) => {
    const l = record?.limits?.find(l => re.test(l.label))
    if (!l || typeof l.percent !== 'number') return null
    const reset = Date.parse(l.resetsAt)
    if (reset <= now) return { used: 0, reset: null, full: null }
    // At the pace so far, when does it run out? Too early to say in the first tenth.
    const gone = length - (reset - now), full = l.percent > 0 && gone > length / 10 ? now + (1 - l.percent) * gone / l.percent : null
    return { used: l.percent, reset, full: full && full < reset ? full : null }
  }
  const five = find(/5-hour/, 5 * 3600e3), week = find(/7-day/, 7 * 864e5)
  return five || week ? { five, week, old: now - (record.limitsFetchedAt ?? 0) > 30 * 60e3 } : null
}
const span = ms => ms < 864e5 ? until(ms) : `${Math.round(ms / 864e5)}d`
export function usageKey(u, now = Date.now()) {
  if (!u) return svg({ glyph: 0xf029a, label: 'Usage ?', color: C.dim })
  const row = (w, name, y) => {
    if (!w) return ''
    const color = u.old ? C.dim : w.used >= 0.9 ? C.red : w.used >= 0.7 || w.full ? C.yellow : C.green
    return `<text x="8" y="${y}" font-size="19" fill="${C.text}">${name}</text><text x="136" y="${y}" font-size="21" text-anchor="end" fill="${color}">${Math.round(w.used * 100)}%</text><rect x="8" y="${y + 8}" width="128" height="12" rx="6" fill="#3b4261"/><rect x="8" y="${y + 8}" width="${Math.max(w.used > 0 ? 8 : 0, Math.min(1, w.used) * 128)}" height="12" rx="6" fill="${color}"/>`
  }
  const w = [u.five, u.week].filter(Boolean), out = w.find(x => x.used >= 1), pace = w.filter(x => x.full).sort((a, b) => a.full - b.full)[0]
  const foot = u.old ? 'out of date' : out ? `back in ${span(out.reset - now)}` : pace ? `full in ${span(pace.full - now)}` : u.five?.reset ? `resets ${span(u.five.reset - now)}` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" font-family="Liberation Sans" font-weight="bold"><rect width="144" height="144" fill="${C.bg}"/>${row(u.five, '5 hours', 26)}${row(u.week, 'Week', 74)}<text x="72" y="131" font-size="19" text-anchor="middle" fill="${pace || out ? C.yellow : C.text}">${foot}</text></svg>`
}

// --- Reading an agent's latest message -----------------------------------
const plain = md => md.replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, '').replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/\*\*|__|(?<!\w)\*(?=\S)|(?<=\S)\*(?!\w)/g, '')
export function messagePages(md) {
  const lines = plain(md).replace(/^```.*$/gm, '').replace(/`/g, '').split('\n').map(l => l.trim().replace(/^[-*] /, '• ').replace(/^\||\|$/g, '').replace(/\s*\|\s*/g, ' · ').trim()).filter(Boolean).flatMap(l => wrap(l, 20, 134, Infinity))
  const pages = []
  for (let i = 0; i < lines.length; i += TILES * 6) pages.push(Array.from({ length: TILES }, (_, t) => lines.slice(i + t * 6, i + (t + 1) * 6)).map(t => t.filter(Boolean)))
  return pages.length ? pages : [Array.from({ length: TILES }, (_, i) => i ? [] : ['No message', 'yet'])]
}
// What to say out loud: no code blocks, links by name, paths by file name.
export function spokenText(md) {
  return plain(md.replace(/```[\s\S]*?(```|$)/g, '\nCode left out.\n'))
    .replace(/https?:\/\/([^\s/)>]+)\S*/g, 'link to $1').replace(/(?:~|\.{1,2})?(?:\/[\w.@~-]+){2,}\/?/g, p => p.replace(/\/$/, '').split('/').pop())
    .replace(/[`>#]/g, '').replace(/[\p{Extended_Pictographic}\u{fe0f}]/gu, '')
    .split('\n').map(l => l.trim().replace(/^[-*•] /, '').replace(/^\||\|$/g, '').replace(/\s*\|\s*/g, ', ').trim()).filter(l => /[\p{L}\p{N}]/u.test(l)).map(l => /[.!?:;,]$/.test(l) ? l : l + '.').join('\n')
}
export function msgtileKey(lines) {
  if (!lines?.length) return blank
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" font-family="Liberation Sans" font-weight="bold" font-size="20"><rect width="144" height="144" fill="${C.bg}"/>${lines.map((l, i) => `<text x="5" y="${22 + i * 23}" fill="#ffffff">${esc(l)}</text>`).join('')}</svg>`
}
export function msgwhoKey(r, a) {
  if (!r) return blank
  return card(a ? LOOK[agentState(a)].label : 'Closed', a?.name ?? r.name, r.pages.length > 1 ? `Page ${r.page + 1} of ${r.pages.length}` : 'Open it', a ? LOOK[agentState(a)] : LOOK.working)
}
export const readKey = on => on ? svg({ glyph: 0xf04db, label: 'Stop', color: '#ffffff', bg: '#c53b53', text: '#ffffff' }) : svg({ glyph: 0xf057e, label: 'Read it', color: C.blue })
export const msgtalkKey = label => label ? svg({ glyph: 0xf036c, label, color: '#ffffff', bg: '#c53b53', text: '#ffffff' }) : svg({ glyph: 0xf036c, label: 'Hold: talk', color: C.magenta })

// --- GitHub --------------------------------------------------------------
const NAME = /^[\w.-]+\/[\w.-]+$/
export const repoOf = url => { const r = url.trim().match(/^(?:git@github\.com:|https:\/\/github\.com\/)(.+?)(?:\.git)?$/)?.[1]; return r && NAME.test(r) ? r : null }
export function githubQuery(repos) {
  const pr = 'number url updatedAt repository{nameWithOwner}'
  return `query{review:search(query:"is:pr is:open archived:false review-requested:@me",type:ISSUE,first:20){nodes{...on PullRequest{${pr} author{login}}}} mine:search(query:"is:pr is:open archived:false author:@me sort:updated-desc",type:ISSUE,first:30){nodes{...on PullRequest{${pr} commits(last:1){nodes{commit{statusCheckRollup{state}}}}}}} ${repos.map((r, i) => { const [o, n] = r.split('/'); return `r${i}:repository(owner:${JSON.stringify(o)},name:${JSON.stringify(n)}){nameWithOwner url viewerPermission defaultBranchRef{name target{...on Commit{oid committedDate statusCheckRollup{state}}}}}` }).join(' ')}}`
}
const failed = s => s === 'FAILURE' || s === 'ERROR'
// Old, abandoned work is left out so the key is not red forever.
export function githubItems(data, dirs, now = Date.now()) {
  const within = (d, days) => now - Date.parse(d) < days * 864e5
  const label = r => NAMES[dirs[r]] ?? r.split('/')[1]
  const items = []
  for (const [k, r] of Object.entries(data)) {
    const ref = /^r\d+$/.test(k) && r?.defaultBranchRef
    if (!ref || !['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission)) continue
    if (failed(ref.target.statusCheckRollup?.state) && within(ref.target.committedDate, 14)) items.push({ kind: 'branch', repo: r.nameWithOwner, ref: ref.name, url: `${r.url}/commit/${ref.target.oid}`, name: label(r.nameWithOwner), dir: dirs[r.nameWithOwner] })
  }
  for (const p of data.mine?.nodes ?? []) if (failed(p.commits?.nodes[0]?.commit.statusCheckRollup?.state) && within(p.updatedAt, 14)) items.push({ kind: 'pr', repo: p.repository.nameWithOwner, ref: p.number, url: p.url, name: label(p.repository.nameWithOwner), dir: dirs[p.repository.nameWithOwner] })
  for (const p of data.review?.nodes ?? []) if (within(p.updatedAt, 30)) items.push({ kind: 'review', repo: p.repository.nameWithOwner, ref: p.number, url: p.url, name: label(p.repository.nameWithOwner), by: p.author?.login })
  return items
}
export function githubKey(items) {
  if (!items) return svg({ glyph: 0xf02a4, label: 'GitHub ?', color: C.dim })
  const red = items.filter(i => i.kind !== 'review').length, review = items.length - red
  if (red) return svg({ big: String(red), label: 'failing', color: '#ffffff', bg: '#c53b53', text: '#ffffff' })
  if (review) return svg({ big: String(review), label: 'to review', color: C.yellow })
  return svg({ glyph: 0xf02a4, label: 'All good', color: C.green })
}
export function ghslotKey(i) {
  if (!i) return blank
  if (i.kind === 'review') return card('Review', i.name, `#${i.ref} ${i.by ?? ''}`, { bg: C.yellow, text: C.bg })
  return card(i.dir ? 'Failed · fix' : 'Failed', i.name, i.kind === 'pr' ? `#${i.ref}` : String(i.ref), LOOK.approve)
}

// Rough width of bold Liberation Sans, in ems.
const width = s => [...s].reduce((w, c) => w + (/[iljtfrI.,'’:;!| -]/.test(c) ? 0.34 : /[mwMW]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.72 : 0.58), 0)
export function wrap(text, size, max, rows) {
  const fits = s => width(s) * size <= max
  const lines = ['']
  for (let word of text.trim().split(/\s+/)) {
    const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
    if (fits(joined)) { lines[lines.length - 1] = joined; continue }
    if (!fits(word)) { while (!fits(word + '…')) word = word.slice(0, -1); word += '…' }
    if (lines.at(-1)) lines.push(word); else lines[0] = word
  }
  if (lines.length <= rows) return lines
  let last = lines[rows - 1]
  last = last.replace(/…$/, '')
  while (!fits(last + '…')) last = last.slice(0, -1)
  return [...lines.slice(0, rows - 1), last + '…']
}
const age = ms => { const m = Math.floor(ms / 60e3); return m < 1 ? '' : m < 60 ? ` ${m}m` : m < 1440 ? ` ${Math.floor(m / 60)}h` : ` ${Math.floor(m / 1440)}d` }
export function slotKey(a, now = Date.now(), talking = null) {
  if (!a) return blank
  if (talking) return svg({ glyph: 0xf036c, label: talking, color: '#ffffff', bg: '#c53b53', text: '#ffffff' })
  const look = LOOK[agentState(a)]
  return card(`${look.label}${a.since ? age(now - a.since) : ''}`, a.name, a.project, look)
}
// Folder name -> short name for the keys, from names.json (kept out of the public backup).
let NAMES = {}
export const setNames = n => { NAMES = n }
// Match windows to Claude sessions by process; other agents keep their window title.
export function joinAgents(windows, sessions, home) {
  const used = new Set()
  return windows.map(w => {
    const title = w.title.replace(/^[^\p{L}\p{N}]+/u, '') || 'Agent'
    const own = sessions.filter(s => s.kind !== 'bg' && s.ancestors.includes(w.pid) && !used.has(s.pid))
    const s = own.find(x => x.name === title) ?? (own.length === 1 ? own[0] : null)
    if (s) used.add(s.pid)
    // A session sent to the background goes on as a job, shown in the same window.
    const job = s?.parkedJobId && !['busy', 'waiting'].includes(s.status) ? sessions.find(x => x.jobId === s.parkedJobId) : null
    const live = job ?? s
    const project = s && s.cwd !== `${home}/Work` && s.cwd !== home ? (NAMES[s.cwd.split('/').pop()] ?? s.cwd.split('/').pop()) : null
    return { address: w.address, title: w.title, name: live?.name || title, status: live?.status, waitingFor: live?.waitingFor, since: live?.statusUpdatedAt, focused: w.focusHistoryID === 0, started: s?.startedAt ?? Infinity, project, sessionId: live?.sessionId, cwd: live?.cwd }
  }).sort((a, b) => a.started - b.started || a.address.localeCompare(b.address))
}
