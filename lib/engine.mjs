// SPDX-License-Identifier: Apache-2.0
// A closed observation window for one synthetic transfer cell. No device I/O.

const channels = ['release', 'beam', 'arrival'];
const positive = n => Number.isSafeInteger(n) && n > 0;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id);
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function unknown(rule, evidence, explanation) {
  return { status: 'unknown', count: null, rule, evidence, explanation };
}

// Reject unmodelled fields: two records with different payloads must never
// collapse merely because they happen to share the same event ID.
function validEvent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e) || !validId(e.id)) return false;
  const keys = Object.keys(e);
  const exactly = (...fields) => keys.length === fields.length && fields.every(k => Object.hasOwn(e, k));
  if (e.kind === 'ack') {
    return exactly('id', 'kind', 'attempt') && positive(e.attempt);
  }
  if (e.kind === 'window') {
    return exactly('id', 'kind', 'cycles', 'complete') && positive(e.cycles)
      && typeof e.complete === 'boolean';
  }
  return channels.includes(e.kind) && exactly('id', 'kind', 'cycle', 'value')
    && positive(e.cycle) && typeof e.value === 'boolean';
}

/**
 * Evaluate a JSON trace without modifying its event order.
 * Evidence contains IDs from this trace. Counts cover the whole window or
 * are null. Acknowledgments identify traffic only and never add transfers.
 */
export function evaluate(trace) {
  if (!Array.isArray(trace?.events) || Array.from(trace.events).some(e => !validEvent(e))) {
    return unknown('INVALID_TRACE', [], 'The event list or a record does not match the trace schema.');
  }

  const records = new Map();
  for (const e of [...trace.events].sort(byId)) {
    const prior = records.get(e.id);
    if (prior && Object.keys(e).some(k => e[k] !== prior[k])) {
      return unknown('ID_CONFLICT', [e.id], 'One event ID refers to different records.');
    }
    records.set(e.id, e);
  }

  const unique = [...records.values()];
  const windows = unique.filter(e => e.kind === 'window');
  if (!windows.length) {
    return unknown('WINDOW_MISSING', [], 'No window declares the number of observed cycles.');
  }
  if (windows.length > 1) {
    return unknown('WINDOW_CONFLICT', windows.map(w => w.id), 'Several windows claim the same trace.');
  }
  const [window] = windows;
  if (!window.complete) {
    return unknown('WINDOW_INCOMPLETE', [window.id], 'The recorder did not attest to complete coverage.');
  }

  const slots = new Map();
  for (const e of unique) {
    if (!channels.includes(e.kind)) continue;
    if (e.cycle > window.cycles) {
      return unknown('OUTSIDE_WINDOW', [window.id, e.id], `Cycle ${e.cycle} is outside the declared window.`);
    }
    const key = `${e.cycle}:${e.kind}`;
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(e);
  }
  for (const readings of slots.values()) {
    if (readings.length > 1) {
      const [{ cycle, kind }] = readings;
      return unknown('DUPLICATE_SLOT', readings.map(e => e.id),
        `Cycle ${cycle} has multiple ${kind} records with distinct IDs.`);
    }
  }

  let count = 0;
  const evidence = [window.id];
  // A missing slot terminates the scan, even for a very large cycle bound.
  for (let cycle = 1; cycle <= window.cycles; cycle++) {
    const row = channels.map(kind => slots.get(`${cycle}:${kind}`)?.[0]);
    const ids = row.filter(Boolean).map(e => e.id);
    const missing = channels.filter((_, i) => !row[i]);
    if (missing.length) {
      return unknown('MISSING_SENSOR', [window.id, ...ids],
        `Cycle ${cycle} lacks a reading for ${missing.join(', ')}.`);
    }
    if (row.some(e => e.value !== row[0].value)) {
      return unknown('SENSOR_DISAGREEMENT', [window.id, ...ids],
        `Cycle ${cycle} has mixed release, beam and arrival readings.`);
    }
    evidence.push(...ids);
    if (row[0].value) count++;
  }

  return {
    status: 'counted', count, rule: 'COMPLETE_CYCLES', evidence,
    explanation: `${count} of ${window.cycles} fully observed cycles have three positive readings.`
  };
}
