// SPDX-License-Identifier: Apache-2.0
// Render all data as escaped text. The browser script receives only numeric indexes.
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch])
const number = value => String(value).padStart(2, '0')
const sensors = ['release', 'beam', 'arrival']

function diagram() {
  return `<svg aria-hidden="true" viewBox="0 0 272 148" class="diagram" fill="none" stroke="currentColor" stroke-width="2">
    <g opacity=".36" stroke-width="1" stroke-dasharray="3 4">
      <path d="M0 118H272M0 40H272M37 0V148M123 0V148M197 0V148M241 0V148"/>
    </g>
    <g stroke-linejoin="round">
      <rect x="8" y="119" width="77" height="9" rx="2"/>
      <path d="M19 119l6-17h42l6 17M32 102L19 58l23-8 16 52"/>
      <path d="M21 39L76 9Q96 1 100 21L99 32 39 64Z" fill="#243539"/>
      <circle cx="31" cy="51" r="15" fill="#243539"/><circle cx="31" cy="51" r="7"/>
      <path d="M94 12L131 43 117 56 76 34Z" fill="#243539"/>
      <circle cx="86" cy="23" r="13" fill="#243539"/><circle cx="86" cy="23" r="5"/>
      <rect x="113" y="39" width="21" height="18" rx="5" fill="#243539"/>
      <path d="M123 57v8m-16 15v-15h32v15m-32 0h5m27 0h-5"/>
      <rect x="112" y="91" width="145" height="17" rx="8"/>
      <path d="M122 108v20h8v-20m109 0v20h8v-20M118 128h16m101 0h16"/>
      ${Array.from({length:10}, (_,i) => `<circle cx="${122+i*14}" cy="99.5" r="4"/>`).join('')}
      <g stroke="#ffc668">
        <rect x="158" y="60" width="31" height="30" fill="#ffc668" fill-opacity=".14"/>
        <path d="M169 60v11h9V60M203 75h24m-6-6 6 6-6 6"/>
      </g>
    </g>
  </svg>`
}

function trace(events) {
  const entries = events.map((event, index) => ({event:event ?? {}, index}))
  // Keep original rows available for inspection, grouping only exact retransmissions.
  const same = (a,b) => Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key=>Object.hasOwn(b,key) && a[key] === b[key])
  const repeated = items => items.every(item=>same(item.event, items[0].event))
  const windows = entries.filter(({event}) => event.kind === 'window')
  const range = windows[0]?.event.cycles
  const hasRange = repeated(windows) && Number.isSafeInteger(range) && range > 0
  const cycles = new Set()
  const groups = new Map()
  const ids = new Map()
  for (const entry of entries) {
    const {event} = entry
    if (!ids.has(event.id)) ids.set(event.id, [])
    ids.get(event.id).push(entry)
    if (!sensors.includes(event.kind) || !Number.isSafeInteger(event.cycle)) continue
    cycles.add(event.cycle)
    const key = event.cycle + '/' + event.kind
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(entry)
  }
  // Never expand an arbitrarily large declared window, but keep every observed cycle.
  const expand = hasRange && range <= 500
  if (expand) for (let i = 1; i <= range; i++) cycles.add(i)
  const link = (items, label, style = '') =>
    items.length ? `<button type="button" class="link ${style}" data-rows="${items.map(e=>e.index).join(',')}" title="Inspect source events">${escape(label)}</button>`
      : `<span class="missing">${escape(label)}</span>`
  function cell(items) {
    if (!items.length) return '<span class="missing">Missing</span>'
    const unique = new Set(items.map(({event})=>event.value))
    const value = items[0].event.value
    const state = unique.size > 1 ? 'Conflict' : typeof value !== 'boolean' ? 'Invalid' : value ? 'True' : 'False'
    const tone = state === 'True' ? 'positive' : state === 'False' ? 'negative' : 'warn'
    const repeats = items.length > 1 ? ' ×' + items.length : ''
    return link(items, state + repeats, 'sensor ' + tone)
  }
  const rows = [...cycles].sort((a,b)=>a-b).map(cycle => {
    const readings = sensors.map(kind=>groups.get(cycle + '/' + kind) ?? [])
    const values = readings.map(items => items[0]?.event.value)
    const outside = cycle < 1 || (hasRange && cycle > range)
    const unambiguous = readings.every(items=>items.length && repeated(items) &&
      repeated(ids.get(items[0].event.id)))
    const mark = outside ? 'Outside' : !unambiguous ? '?' : values.every(v=>v === true) ? '+1' : values.every(v=>v === false) ? '0' : '?'
    const cells = readings.map((items,i) =>
      `<td data-slot="${cycle}/${sensors[i]}">${cell(items)}</td>`).join('')
    return `<tr><th scope="row">${number(cycle)}</th>${cells}<td class="mark">${mark}</td></tr>`
  }).join('')
  const attempts = entries.filter(({event}) => event.kind === 'ack')
  const duplicates = [...ids.values()].filter(items=>items.length>1)
  const replayed = duplicates.some(repeated)
  const conflict = duplicates.some(items=>!repeated(items))
  return {
    link, ids,
    html: `<section class="trace">
      <h3>Signal trace</h3>
      <div class="facts"><b>ACK</b>${attempts.map(item=>link([item], 'Attempt ' + item.event.attempt)).join('') || 'None'}
      <span>Command replies</span></div>
      <div class="facts"><b>Window</b>${windows.map(({event,index})=>link([{index}],
        (event.complete === true ? 'Closed' : event.complete === false ? 'Open' : 'Unspecified') + ' · ' + event.cycles + ' cycles')).join('') || '<span class="missing">Missing</span>'}</div>
      ${!repeated(windows) ? '<p class="notice">Multiple window declarations. Only observed cycles are shown.</p>' : ''}
      ${hasRange && !expand ? '<p class="notice">Large window. Only observed cycles are shown.</p>' : ''}
      ${conflict ? '<p class="notice">An event ID has conflicting records. Inspect the matching rows below.</p>' : ''}
      ${replayed ? '<p>Identical records with the same ID count once. Select a repeated reading to inspect every copy.</p>' : ''}
      <div class="scroll"><table><thead><tr><th scope="col">Cycle</th><th scope="col">Release</th><th scope="col">Beam</th><th scope="col">Arrival</th><th scope="col">Local</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5">No cycles to display</td></tr>'}</tbody></table></div>
      <p>Three true signals add one. Three false signals add zero. A question mark flags an ambiguous or incomplete cycle. Select a reading to inspect its source.</p>
    </section>`
  }
}

function report(item, index) {
  const {result} = item
  const events = Array.isArray(item.events) ? item.events : []
  const {link,ids,html} = trace(events)
  const known = result.status === 'counted' && Number.isSafeInteger(result.count)
  const verified = item.verified === true
  const proof = result.evidence.map(id=> link(ids.get(id) ?? [], ids.has(id) ? id : id + ' · missing')).join('')
  return `<article>
    <div class="hero ${known ? '' : 'unknown'}">
      <div class="eyebrow">Case ${number(index+1)} / ${escape(item.id)}</div>
      <h2>${escape(item.title)}</h2>
      <div class="score"><div><strong>${known ? result.count : '?'}</strong><span>${known ? 'Counted' : 'Unknown'}</span><br>Simulated transfers</div>${diagram()}</div>
    </div>
    <section class="decision">
      <div class="eyebrow">Decision rule</div><code>${escape(result.rule)}</code>
      <p>${escape(result.explanation)}</p>
      <div class="links">${proof || '<span>No event IDs cited</span>'}</div>
    </section>
    ${html}
    <section class="source">
      <details>
        <summary>Source events <small>${events.length} in input order</small></summary>
        <div class="logs">${events.map((event,i)=>`<div tabindex="-1" class="log"><span>${number(i+1)}</span><code>${escape(JSON.stringify(event))}</code></div>`).join('')}</div>
      </details>
      <button type="button" class="clear" hidden>Clear highlights</button>
    </section>
    <section class="receipt">
      <h3>Knolo receipt <span class="badge ${verified ? 'positive' : 'warn'}">${verified ? 'Retrieval verified' : 'Unverified'}</span></h3>
      <p>A verified receipt confirms retrieval of the cited evidence. It cannot confirm a physical handoff.</p>
      <dl><dt>Query</dt><dd>${escape(item.query) || 'Unavailable'}</dd>
      <dt>Citation</dt><dd><code>${escape(item.citation) || 'Unavailable'}</code></dd></dl>
    </section>
  </article>`
}

const css = `
*{box-sizing:border-box}
[hidden]{display:none!important}
:root{
  color-scheme:light;
  --ink:#152d32;--dim:#51676c;--edge:#d8e0df;--paper:#fff;
  --mint:#a2f4da;--green:#0d6557;--amber:#ffc668;--warn:#86430d;
  --mono:ui-monospace,'SFMono-Regular',Consolas,'Liberation Mono',monospace;
}
body{
  margin:0;background:#edf1ef;color:var(--ink);font:16px/1.5 system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;
}
button,select{font:inherit;color:inherit;cursor:pointer}
button,summary,select{touch-action:manipulation}
button{border:0;background:none}
button:hover{filter:brightness(.94)}
:focus-visible{outline:3px solid #18836e;outline-offset:2px}
h1,h2,h3,p,dl,dd{margin:0}
p{font-size:.9rem;line-height:1.55;color:var(--dim);margin-top:14px}
header{background:#fff;border-bottom:1px solid var(--edge)}
.wrap{max-width:1200px;margin:auto;padding-inline:clamp(14px,3.6vw,52px)}
header .wrap,.brand,nav,footer,.facts,.links,h3,.score{display:flex;align-items:center}
header .wrap{justify-content:space-between;padding-block:21px}
.brand{gap:13px}
.icon{width:38px;height:38px;background:var(--ink);color:var(--mint);border-radius:11px}
h1{font-size:1.48rem;letter-spacing:-.055em;font-weight:750;line-height:1.2}
.brand small{display:block;color:var(--dim);font-size:.76rem;margin-top:3px}
.eyebrow,label,dt,.offline,th,.badge,footer,.mark{font:600 .735rem/1.5 var(--mono);letter-spacing:.08em;text-transform:uppercase}
.headline{font-size:.84rem;color:var(--dim)}
.offline{display:flex;align-items:center;gap:9px;color:var(--green)}
.offline:before,.positive:before,.negative:before,.warn:before{content:"";display:inline-block;border-radius:50%;width:7px;height:7px;background:currentColor}
.offline:before{box-shadow:0 0 0 4px #e1f4ed}
nav{align-items:end;gap:14px;margin:27px 0 18px}
label{min-width:0;flex:1;display:block;color:var(--dim)}
select,#compare{
  border:1px solid #bfcfcb;border-radius:10px;min-height:48px;background:var(--paper);
  font:600 .96rem/1.2 system-ui,sans-serif;padding:11px 15px;color:var(--ink)
}
select{display:block;margin-top:6px;width:100%;text-overflow:ellipsis;letter-spacing:normal;text-transform:none}
select:hover{border-color:var(--green)}
#compare{display:flex;align-items:center;justify-content:center;gap:8px;padding-inline:20px;white-space:nowrap}
#compare[aria-pressed=true]{background:var(--ink);color:white}
#comparison{font:600 .79rem/1.6 var(--mono);color:var(--green);margin-bottom:14px;white-space:pre-wrap}
#panels{display:grid;gap:18px;align-items:start}
#panels.split{grid-template-columns:repeat(2,minmax(0,1fr))}
article{
  min-width:0;overflow-wrap:anywhere;border:1px solid var(--edge);border-radius:18px;
  background:var(--paper);box-shadow:0 6px 20px #25383107;overflow:hidden
}
.hero,section{padding:clamp(18px,2.35vw,28px)}
.hero{
  background:radial-gradient(ellipse at 95% 95%,#2c504e,transparent 65%),#172c31;
  color:#fff;position:relative;isolation:isolate
}
.hero:before{
  position:absolute;inset:0;z-index:-1;content:'';opacity:.16;
  background-image:radial-gradient(#93b3ab 1px,transparent 1px);background-size:15px 15px
}
.unknown{background:radial-gradient(ellipse at 95% 95%,#514335,transparent 65%),#172c31}
.hero .eyebrow{color:#b6d6d0}
h2{font-size:clamp(1.35rem,2.15vw,1.8rem);letter-spacing:-.035em;line-height:1.25;margin-top:6px}
.score{justify-content:space-between;color:#dae7e3;font-size:.87rem;gap:7px;margin-top:14px}
.score strong{display:block;font:650 clamp(3.6rem,7.3vw,5rem)/1 var(--mono);letter-spacing:-.065em}
.score span,.score strong{color:var(--mint)}
.score span{font-weight:650;font-size:1.04rem}
.unknown .score span,.unknown .score strong{color:var(--amber)}
.diagram{width:54%;max-width:270px;flex-shrink:0;color:#b7e2d9}
section+section{border-top:1px solid var(--edge)}
h3{font-weight:690;font-size:1.12rem;letter-spacing:-.025em;gap:10px;flex-wrap:wrap;justify-content:space-between}
code,.logs,.link,.missing,.clear{font:500 .84rem/1.55 var(--mono)}
.eyebrow,dt{color:var(--dim)}
.decision>code{display:inline-block;color:var(--ink);font-size:.95rem;font-weight:650;margin-top:5px}
.decision p{margin-top:6px;font-size:1rem;color:var(--ink)}
.links,.facts{gap:6px;flex-wrap:wrap;margin-top:14px;font-size:.85rem;color:var(--dim)}
.facts+.facts{margin-top:8px}
.facts b{min-width:63px;color:var(--ink);font-weight:600}
.facts span{margin-left:4px}
.link,.missing,.clear{
  display:inline-flex;align-items:center;justify-content:center;border-radius:6px;
  padding:6px 9px;max-width:100%;gap:6px;letter-spacing:0;word-break:break-word
}
.link,.clear{background:#ebf0f3;color:#244b59}
.link:hover,.clear:hover{box-shadow:inset 0 0 0 1px currentColor;text-decoration:underline;text-underline-offset:3px}
.missing{border:1px dashed #b6aaa1;color:#80511c}
.scroll{overflow-x:auto;margin-top:18px;scrollbar-width:thin}
table{width:100%;border-collapse:collapse;text-align:center}
td,th{padding:10px 4px;border-block:1px solid var(--edge)}
thead th{background:#f6f8f7;color:var(--dim);font-size:.69rem}
tbody th,.mark{font-size:.88rem;font-weight:600}
td.difference{background:#fff8e9;box-shadow:inset 0 -3px #d98524}
.sensor{min-width:min(76px,100%);font-size:.8rem;font-weight:600}
.positive{color:#0d5e51;background:#d8f3e9}
.negative{background:#eaf0f3;color:#485c65}
.negative:before{background:none;border:1px solid currentColor}
.warn,.notice{color:var(--warn);background:#fff0d7}
.notice{padding:9px 12px;border-radius:7px}
summary{font-weight:620;cursor:pointer}
summary small{display:inline-block;color:var(--dim);font-weight:450;margin-left:6px}
.logs{margin-top:14px}
.log{display:flex;gap:12px;padding:10px 7px;scroll-margin-block:25vh;border-radius:5px}
.log span{color:var(--dim)}
.log code{min-width:0}
.log:nth-child(odd){background:#f5f8f7}
.log.hit{background:#fff2cf;box-shadow:inset 3px 0 #df8516}
.clear{margin-top:12px}
.receipt{background:#f6f9f8}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:.69rem;border-radius:6px;padding:6px 9px;letter-spacing:.025em}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;margin-top:16px;align-items:baseline}
dd{font-size:.91rem;min-width:0;white-space:pre-wrap}
footer{justify-content:space-between;gap:9px;flex-wrap:wrap;font-size:.69rem;letter-spacing:.05em;color:var(--dim);padding:22px 0 32px}
.sr{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.empty{background:#fff;border-radius:12px;padding:32px}
@media(min-width:940px){
  #panels:not(.split) article{display:grid;grid-template-columns:40% minmax(0,1fr);grid-template-rows:auto auto 1fr}
  #panels:not(.split) .hero{grid-area:1/1}
  #panels:not(.split) .decision{grid-area:2/1}
  #panels:not(.split) .receipt{grid-area:3/1}
  #panels:not(.split) .trace{grid-area:1/2/3/3;border-top:none}
  #panels:not(.split) .source{grid-area:3/2}
  #panels:not(.split) .trace,#panels:not(.split) .source{border-left:1px solid var(--edge)}
}
@media(min-width:931px){
  @supports (grid-template-rows:subgrid){
    #panels.split{row-gap:0;align-items:stretch}
    .split article{display:grid;grid-row:span 5;grid-template-rows:subgrid}
  }
}
@media(max-width:930px){
  .headline{display:none}
  #panels.split{grid-template-columns:minmax(0,1fr)}
  nav{flex-wrap:wrap;gap:10px}
  label{flex-basis:40%}
}
@media(max-width:560px){
  header .wrap{padding-block:16px}
  h1{font-size:1.24rem}
  .offline{font-size:.66rem}
  .icon{width:32px;height:32px}
  .brand{gap:8px}
  nav{margin:17px 0 14px}
  label,#compare{flex-basis:100%}
  #compare{min-height:42px}
  .score{font-size:.76rem}
  td,th{padding:8px 2px}
  thead th{font-size:.62rem;letter-spacing:0}
  td .link,td .missing{font-size:.71rem;gap:3px;padding:7px 4px}
  td .link:before{display:none}
  .sensor{min-width:0}
  .facts b{min-width:50px}
  dl{display:block}
  dt:not(:first-child){margin-top:10px}
}
@media(max-width:360px){.brand small{display:none}.hero,section{padding:14px}}
@media print{nav,#compare,footer,.clear{display:none}.hero{print-color-adjust:exact}article{overflow:visible}section, .hero{break-inside:avoid}}
`

function start() {
  const panels = document.querySelector('#panels')
  const compare = document.querySelector('#compare')
  const comparison = document.querySelector('#comparison')
  const first = document.querySelector('#first')
  const second = document.querySelector('#second')
  const notice = document.querySelector('#notice')
  const templates = Array.from(document.querySelectorAll('template'))
  if (!templates.length) return
  // Compare matching cycles even when event order differs between scenarios.
  function compareSlots() {
    const slots = [...panels.querySelectorAll('article')].map(article =>
      new Map([...article.querySelectorAll('[data-slot]')].map(td=>[td.dataset.slot,td])))
    const keys = new Set([...slots[0].keys(), ...slots[1].keys()])
    let differences = 0
    for (const key of keys) {
      const cells = slots.map(table=>table.get(key))
      if (cells[0]?.textContent === cells[1]?.textContent) continue
      differences++
      for (const cell of cells) {
        if (!cell) continue
        cell.classList.add('difference')
        cell.title = 'Different across scenarios'
        const note = document.createElement('span')
        note.className = 'sr'
        note.textContent = 'Different across scenarios'
        cell.append(note)
      }
    }
    return differences
  }
  function draw(changed) {
    const split = compare.getAttribute('aria-pressed') === 'true'
    second.parentElement.hidden = !split
    compare.lastElementChild.textContent = split ? 'Single view' : 'Compare'
    panels.classList.toggle('split', split)
    if (split && first.value === second.value) {
      const other = changed === second ? first : second
      other.selectedIndex = (other.selectedIndex + 1) % templates.length
    }
    const active = split ? [first,second] : [first]
    panels.replaceChildren(...active.map(select => templates[select.selectedIndex].content.cloneNode(true)))
    comparison.hidden = !split
    if (split) {
      const scores = [...panels.querySelectorAll('article')].map((panel, i) => {
        const score = panel.querySelector('strong').textContent
        const count = score === '?' ? 'unknown' : score + (score === '1' ? ' transfer' : ' transfers')
        return 'Case ' + String(active[i].selectedIndex + 1).padStart(2,'0') + ' · ' + count
      })
      const differences = compareSlots()
      const description = differences
        ? differences + (differences === 1 ? ' signal difference' : ' signal differences') + ' marked in amber'
        : 'No visible signal differences'
      comparison.textContent = scores.join('   /   ') + '   /   ' + description
    }
    notice.textContent = split ? comparison.textContent : first.selectedOptions[0].textContent
  }
  first.addEventListener('change', () => draw(first))
  second.addEventListener('change', () => draw(second))
  compare.addEventListener('click', () => {
    compare.setAttribute('aria-pressed', String(compare.getAttribute('aria-pressed') !== 'true'))
    draw(first)
  })
  panels.addEventListener('click', event => {
    const control = event.target.closest('button')
    if (!control) return
    const panel = control.closest('article')
    const details = panel.querySelector('details')
    const reset = panel.querySelector('.clear')
    const rows = panel.querySelectorAll('.log')
    rows.forEach(row => row.classList.remove('hit'))
    if (control === reset) {
      reset.hidden = true
      details.querySelector('summary').focus()
      notice.textContent = 'Highlights cleared'
      return
    }
    const selected = control.dataset.rows.split(',').map(index => rows[Number(index)])
    details.open = true
    reset.hidden = false
    selected.forEach(row => row.classList.add('hit'))
    selected[0].focus()
    notice.textContent = selected.length + ' source events highlighted'
  })
  draw(first)
}

export function render(cases) {
  const options = cases.map(({title},index)=>
    `<option value="${index}">${number(index+1)} · ${escape(title)}</option>`).join('')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Handoff Lab</title>
<style>${css}</style>
</head>
<body>
<header><div class="wrap">
  <div class="brand">
    <svg class="icon" viewBox="0 0 38 38" aria-hidden="true" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none">
      <path d="M8 15V9h9m13 14v6h-9M8 20v9h6m16-11V9h-6"/>
      <path d="M13 19h12m-5-5 5 5-5 5"/>
    </svg>
    <div><h1>Handoff Lab</h1><small>Robot transfer simulator</small></div>
  </div>
  <div class="headline">Knolo receipts verify retrieval. All transfers are simulated.</div>
  <div class="offline">Offline</div>
</div></header>
<main class="wrap">
  <nav aria-label="Simulation cases"${cases.length ? '' : ' hidden'}>
    <label>Scenario<select id="first">${options}</select></label>
    <label hidden>Compare with<select id="second">${options}</select></label>
    <button type="button" id="compare" aria-pressed="false"${cases.length < 2 ? ' hidden' : ''}>
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <rect x="2" y="3" width="6" height="14" rx="1"/><rect x="12" y="3" width="6" height="14" rx="1"/>
      </svg><span>Compare</span>
    </button>
  </nav>
  <div id="notice" class="sr" role="status"></div>
  <div id="comparison" hidden></div>
  <div id="panels">${cases.length ? '<noscript>Enable JavaScript to explore the simulations.</noscript>' : '<p class="empty">No simulation cases available.</p>'}</div>
  <footer><span>Simulated data only</span><span>${cases.length} scenario${cases.length === 1 ? '' : 's'} · Local replay</span></footer>
</main>
${cases.map((item,i)=>'<template>'+report(item,i)+'</template>').join('\n')}
<script>(${start.toString()})();</script>
</body>
</html>\n`.replace(/[ \t]+$/gm, '')
}
