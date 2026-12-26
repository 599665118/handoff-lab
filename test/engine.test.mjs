// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluate } from '../lib/engine.mjs';

const traces = JSON.parse(readFileSync(new URL('../fixtures/traces.json', import.meta.url), 'utf8'));
const cases = new Map(traces.map(t => [t.id, t]));
const baseline = cases.get('ack-one');
const verdicts = {
  'ack-zero': 0,
  'ack-one': 1,
  'ack-two': 2,
  'ack-unknown': 'SENSOR_DISAGREEMENT',
  'ack-only': 'WINDOW_MISSING',
  replayed: 1,
  shuffled: 1,
  'id-collision': 'ID_CONFLICT',
  'double-slot': 'DUPLICATE_SLOT',
  'missing-negative': 'MISSING_SENSOR',
  'missing-cycle': 'MISSING_SENSOR',
  'coverage-gap': 'WINDOW_INCOMPLETE',
  overrun: 'OUTSIDE_WINDOW',
  'two-windows': 'WINDOW_CONFLICT'
};

test('the fixtures have unique IDs and every case has an expected verdict', () => {
  assert.equal(cases.size, traces.length);
  assert.deepEqual([...cases.keys()].sort(), Object.keys(verdicts).sort());
});

for (const [id, expected] of Object.entries(verdicts)) {
  test(id, () => {
    const trace = cases.get(id);
    const before = structuredClone(trace);
    const answer = evaluate(trace);
    assert.deepEqual(trace, before);
    const counted = typeof expected === 'number';
    assert.equal(answer.status, counted ? 'counted' : 'unknown');
    assert.equal(answer.count, counted ? expected : null);
    assert.equal(answer.rule, counted ? 'COMPLETE_CYCLES' : expected);
    assert.match(answer.explanation, /\S/);
    assert.ok(Array.isArray(answer.evidence));
    for (const ref of answer.evidence) {
      assert.ok(trace.events.some(e => e.id === ref && e.kind !== 'ack'));
    }
    // Reordered delivery, loss of acknowledgments and exact redelivery
    // preserve both the verdict and the selected evidence in these cases.
    const reversed = trace.events.toReversed();
    assert.deepEqual(evaluate({ events: reversed }), answer);
    assert.deepEqual(evaluate({ events: reversed.filter(e => e.kind !== 'ack') }), answer);
    assert.deepEqual(evaluate({ events: [...reversed, ...trace.events] }), answer);
  });
}

test('the first four traces have identical acknowledgment records', () => {
  const acks = t => t.events.filter(e => e.kind === 'ack');
  const expected = acks(baseline);
  assert.equal(expected.length, 2);
  for (const trace of traces.slice(0, 4)) assert.deepEqual(acks(trace), expected);
  assert.deepEqual(traces.slice(0, 4).map(t => evaluate(t).count), [0, 1, 2, null]);
});

test('a counted result cites the negative cycle as well as the positive cycle', () => {
  assert.deepEqual(evaluate(baseline).evidence, [
    'window', 'release-1', 'beam-1', 'arrival-1', 'release-2', 'beam-2', 'arrival-2'
  ]);
  assert.deepEqual(evaluate(cases.get('missing-negative')).evidence,
    ['window', 'release-2', 'arrival-2']);
  assert.deepEqual(evaluate(cases.get('id-collision')).evidence, ['beam-1']);
});

test('all 729 two-cycle patterns of true, false and absent readings', () => {
  // Oracle: exactly four six-symbol strings establish a full-window count.
  const known = new Map([['000000', 0], ['111000', 1], ['000111', 1], ['111111', 2]]);
  const slots = baseline.events.filter(e => e.cycle);
  const window = baseline.events.find(e => e.kind === 'window');
  assert.equal(slots.length, 6);
  let counted = 0;
  for (let n = 0; n < 3 ** 6; n++) {
    const pattern = n.toString(3).padStart(6, '0');
    const events = slots.flatMap((e, i) => pattern[i] === '2' ? [] : [{ ...e, value: pattern[i] === '1' }]);
    const answer = evaluate({ events: [window, ...events] });
    assert.equal(answer.count, known.get(pattern) ?? null, pattern);
    assert.equal(answer.status, known.has(pattern) ? 'counted' : 'unknown', pattern);
    if (answer.status === 'counted') counted++;
  }
  assert.equal(counted, 4);
});

test('a replay may reorder the fields in a record', () => {
  const copy = { value: true, cycle: 1, kind: 'beam', id: 'beam-1' };
  assert.deepEqual(evaluate({ events: [...baseline.events, copy] }), evaluate(baseline));
});

test('malformed events never become negative observations', () => {
  const valid = { id: 'entry', kind: 'beam', cycle: 1, value: true };
  for (const event of [
    null, {}, { ...valid, value: 'false' }, { ...valid, value: 0 }, { ...valid, cycle: -1 },
    { ...valid, cycle: 1.2 }, { ...valid, kind: 'other' }, { ...valid, id: '' },
    { ...valid, unmodelled: 1 }, { id: 'w', kind: 'window', cycles: 1, complete: 1 },
    { id: 'w', kind: 'window', cycles: 0, complete: true }, { id: 'a', kind: 'ack', attempt: 0 }
  ]) {
    const result = evaluate({ events: [...baseline.events, event] });
    assert.equal(result.rule, 'INVALID_TRACE');
    assert.equal(result.count, null);
  }
  for (const trace of [null, {}, { events: {} }, { events: Array(1) }]) {
    assert.equal(evaluate(trace).rule, 'INVALID_TRACE');
  }
});

test('a large incomplete manifest fails on its first missing cycle', () => {
  const result = evaluate({ events: [
    { id: 'manifest', kind: 'window', cycles: Number.MAX_SAFE_INTEGER, complete: true }
  ] });
  assert.equal(result.rule, 'MISSING_SENSOR');
  assert.match(result.explanation, /Cycle 1 /);
});
