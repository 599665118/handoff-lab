// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { card, checkAnswer, noMatch } from '../lib/cards.mjs'

const items = JSON.parse(readFileSync(new URL('../fixtures/traces.json', import.meta.url))).map(card)
const chunk = c => 'source: skills/' + c.id + '/SKILL.md\nlocator: lines 1-24\n\n' + c.body

test('each review describes its own raw events and can be distinguished by the retrieval terms', () => {
  for (const target of items) {
    assert.deepEqual(checkAnswer(target, chunk(target)), target.result)
    const words = target.query.split(' ')
    const matches = items.filter(other => words.every(word => other.body.toLowerCase().includes(word)))
    assert.deepEqual(matches.map(c => c.id), [target.id])
    for (const other of items) {
      if (other !== target) assert.throws(() => checkAnswer(target, chunk(other)), /Wrong evidence/)
    }
  }
  assert.ok(items.every(item => !item.body.includes(noMatch.query)))
})

test('different observations with equal counts are still different evidence', () => {
  const one = items.find(c => c.id === 'ack-one')
  const late = items.find(c => c.id === 'shuffled')
  assert.equal(one.result.count, late.result.count)
  assert.throws(() => checkAnswer(one, chunk(one).replace(one.body, late.body)), /Wrong evidence/)
})
