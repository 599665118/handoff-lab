// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { render } from '../scripts/render.mjs'

const cycle = [
  {id:'arrival', kind:'arrival', cycle:1, value:true},
  {id:'beam', kind:'beam', cycle:1, value:true},
  {id:'window', kind:'window', cycles:1, complete:true},
  {id:'release', kind:'release', cycle:1, value:true}
]
const good = {
  id:'example', title:'Single cycle', events:cycle,
  result:{status:'counted',count:1,rule:'COMPLETE_CYCLES', evidence:['window','beam'],explanation:'One full cycle.'},
  query:'What was recorded?', citation:'trace.txt', verified:true
}
const unknown = {status:'unknown',count:null,rule:'ID_CONFLICT',evidence:['beam'],explanation:'Different values.'}

test('offline output keeps the simulation result independent of the receipt', () => {
  const html = render([good, {...good, verified:false}, {...good, result:unknown}])
  assert.match(html, /<title>Handoff Lab<\/title>/)
  assert.match(html, /default-src 'none'/)
  assert.doesNotMatch(html, /(?:src|href)\s*=|fetch\s*\(/i)
  assert.equal(html.match(/<template>/g).length, 3)
  assert.equal(html.match(/<strong>1<\/strong>/g).length, 2)
  assert.equal(html.match(/Retrieval verified/g).length, 2)
  assert.match(html, /Unverified/)
  assert.match(html, /cannot confirm a physical handoff/)
  assert.match(html, /<strong>\?<\/strong>/)
  assert.match(html, /What was recorded\?/)
  assert.match(html, /trace\.txt/)
})

test('out-of-order readings and retransmissions retain their source row indexes', () => {
  const input = {...good,events:[...cycle,{value:true, cycle:1, kind:'beam', id:'beam'}]}
  const copy = structuredClone(input)
  const html = render([input])
  assert.match(html, /data-rows="1,4"[^>]*>True ×2/)
  assert.match(html, /data-rows="1,4"[^>]*>beam</)
  assert.match(html, /<td class="mark">\+1</)
  assert.match(html, /Identical records/)
  assert.deepEqual(input, copy)
  assert.equal(html, render([copy]))
})

test('conflicts and missing cycles are visible without filling gaps with zeros', () => {
  const events = [...cycle, {...cycle[1],value:false}]
  events[2] = {...cycle[2], cycles:2}
  const html = render([{...good,events,result:unknown}])
  assert.match(html, /Conflict ×2/)
  assert.equal(html.match(/<td class="mark">\?<\/td>/g).length, 2)
  assert.equal(html.match(/>Missing<\/span>/g).length, 3)
  assert.doesNotMatch(html, /<strong>0<\/strong>/)
})

test('untrusted text is inert in every view, including the original event rows', () => {
  const text = '</template><script>alert("x")</script><img src=x>&'
  const html = render([{
    id:text, title:text, query:text, citation:text,
    events:[{id:text, kind:'ack', attempt:text}],
    result:{...unknown, rule:text, explanation:text, evidence:[text]}, verified:'false'
  }])
  assert.equal(html.match(/<script>/g).length, 1)
  assert.equal(html.match(/<\/template>/g).length, 1)
  assert.doesNotMatch(html, /<img|Retrieval verified/)
  assert.match(html, /&lt;\/template&gt;&lt;script&gt;/)
  assert.match(html, /&quot;x&quot;/)
})

test('empty and oversized windows have bounded fallbacks', () => {
  assert.match(render([]), /No simulation cases available/)
  const events = [{...cycle[2], cycles:Number.MAX_SAFE_INTEGER}]
  const html = render([{...good, events, result:{...unknown,evidence:[]}}])
  assert.match(html, /Only observed cycles are shown/)
})
