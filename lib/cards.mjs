// SPDX-License-Identifier: Apache-2.0
import { evaluate } from './engine.mjs'

// Queries use observations, including the absence of records. None embeds a case ID.
const fieldNotes = {
  'ack-zero': ['both cycles idle', 'Both cycles are explicitly idle. Six negatives distinguish a parked line from a silent recorder.'],
  'ack-one': ['quiet retry', 'A quiet retry follows a fully observed crossing. Keep the negative readings that close the second cycle.'],
  'ack-two': ['repeated crossing', 'A repeated crossing appears in independent intervals. Deduplicating the request would erase the second transfer.'],
  'ack-unknown': ['unconfirmed arrival', 'An unconfirmed arrival leaves a split vote. Preserve all three readings and resist the temptation to use majority voting.'],
  'ack-only': ['controller alone', 'The controller alone cannot establish either the length of the observation window or any transfer count.'],
  replayed: ['identical redelivery', 'An identical redelivery of a record can be collapsed. Compare the full event, including its identifier.'],
  shuffled: ['late delivery', 'Late delivery changes row order. The cycle number recorded at acquisition still identifies the interval.'],
  'id-collision': ['contradictory payloads', 'Contradictory payloads share a key. Retain both rows for review instead of trusting the last row.'],
  'double-slot': ['competing identifiers', 'Competing identifiers on a single channel prevent a unique summary, even if both values agree.'],
  'missing-negative': ['missing beam sample', 'A missing beam sample is a gap. Filling the blank with false manufactures a definite answer.'],
  'missing-cycle': ['vanished interval', 'A vanished interval cannot be removed from the denominator. The manifest still includes that cycle.'],
  'coverage-gap': ['coverage disclaimer', 'The coverage disclaimer takes precedence over apparently complete rows. An interruption could conceal changes.'],
  overrun: ['extra interval', 'An extra interval falls outside the manifest. Do not truncate the observation set to force a count.'],
  'two-windows': ['competing manifests', 'Competing manifests make the scope ambiguous. Resolve which window applies before interpreting the readings.']
}

export const noMatch = { id: 'no-match', query: 'spectrometer calibration' }

export function card(trace) {
  const result = evaluate(trace)
  const [query, lesson] = fieldNotes[trace.id]
  const lines = [
    '# ' + trace.title, '',
    'Synthetic handoff review / ' + trace.id, lesson, '',
    'Model: one empty receiver per cycle, at most one part. Every covered cycle needs release, beam and arrival. Count all true as one, all false as zero, otherwise abstain. ACKs describe requests only.',
    'Decision: ' + (result.count ?? 'unknown') + ' (' + result.rule + '). ' + result.explanation,
    'Evidence IDs: ' + (result.evidence.join(', ') || 'none') + '.', '',
    'Original events (JSON Lines, in delivery order):',
    '```jsonl', ...trace.events.map(event => JSON.stringify(event)), '```',
    'Fictional benchmark only. No equipment instructions.'
  ]
  return { ...trace, result, query, body: lines.join('\n') }
}

export function checkAnswer(item, content) {
  const expected = 'source: skills/' + item.id + '/SKILL.md'
  const [source, locator, blank, ...lines] = content.split('\n')
  if (source !== expected || !locator.startsWith('locator: lines 1-') ||
      blank !== '' || lines.join('\n') !== item.body) {
    throw new Error('Wrong evidence for ' + item.id)
  }
  // Recompute using the retrieved records, not a count copied out of the answer.
  const events = content.split('```jsonl\n')[1].split('\n```')[0].split('\n').map(line => JSON.parse(line))
  return evaluate({ events })
}
