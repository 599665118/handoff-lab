<!-- SPDX-License-Identifier: Apache-2.0 -->
# How many handoffs did two acknowledgments represent?

In this synthetic cell a controller can acknowledge a retried request twice. Each acknowledgment records receipt of an attempt. It says nothing about the motion of a part. The question for the reviewer is how many cycles in the entire observation window show a completed transfer.

## Four traces with the same controller messages

Each three-digit group gives the gripper release, beam pulse and destination arrival readings, in that order. A 0 is an explicit negative observation. Both acknowledgment records are identical across these four cases.

| Fixture | Cycle 1 | Cycle 2 | Whole-window answer | Decisive evidence |
| --- | --- | --- | --- | --- |
| ack-zero | 000 | 000 | 0 | Both cycles have three explicit negatives. |
| ack-one | 111 | 000 | 1 | The second cycle records no transfer. |
| ack-two | 111 | 111 | 2 | Both independent cycles have three positives. |
| ack-unknown | 111 | 110 | Unknown | The second release and beam pulse lack a corroborating arrival. |

The last row cannot establish an exact count even though the first cycle is clear. The engine returns a null count and cites the second cycle. It does not decide which sensor to trust or what an operator should do next.

## Observation contract

One trace concerns a single cell, one logical request and a single recording window. A cycle is a bounded observation interval assigned by the simulator independently of the controller's retry numbers. The simulator assigns the same cycle number to all three channel summaries for that interval. Event order and similarities in event IDs do not establish association.

The synthetic model makes these assumptions.

- Cycle numbers start at 1 and cover the declared window with no gaps or overlaps.
- Each cycle starts with an empty receiver. At most one part can cross in that cycle. Parts cannot carry over between cycles or enter from another source.
- The recorder observes the entire cycle, including settling time at the receiver. It resets its latches between cycles. Each channel reports exactly one Boolean summary per cycle.
- A complete transfer produces all three signals. An idle cycle produces none. Any other combination is inconclusive. The model assumes no shared blind spot that could hide all three signals together.

The evaluator cannot independently establish these assumptions, sensor health or the truth of a recorder's coverage declaration. The data are invented. A count describes this model only. It provides no evidence of real equipment safety, permission to move machinery, clearance to retry or confirmation that an actual shipment arrived.

## JSON records

A trace has an `events` array. The fixture's `id` and `title` are display metadata. Event IDs are case-sensitive, start with an ASCII letter or digit, and may also contain dots, underscores and hyphens. Every event has exactly the fields shown for its kind. Numeric fields use positive safe integers. Boolean fields require JSON true or false.

| Kind | Fields besides id and kind | Interpretation |
| --- | --- | --- |
| ack | attempt | The controller accepted a request message. There may be any number of acknowledgments, including none. |
| window | cycles, complete | The recorder declares cycles 1 through N and whether it covered the full interval. |
| release | cycle, value | The gripper sensor observed a transition from holding a part to releasing it. |
| beam | cycle, value | The transfer gate registered passage during this cycle. |
| arrival | cycle, value | The receiving station changed from empty to occupied during this cycle. |

For a sensor, false means that the channel observed its entire interval and saw no such transition. Missing readings must stay absent. Filling a missing record with false can turn the unresolved case `missing-negative` into an apparently certain count of one.

## Evaluation and evidence

The evaluator uses the first applicable rule below. An unknown result always has `count: null`. A result with `status: counted` always has a nonnegative integer count. The `evidence` list contains source event IDs so readers can inspect the records behind the decision.

1. **INVALID_TRACE**. Reject malformed records, extra event fields, invalid types or a missing event list.
2. **ID_CONFLICT**. Collapse identical redeliveries of one event ID, ignoring JSON key order. If the same ID has differing contents, cite that ID so both conflicting records can be located.
3. **WINDOW_MISSING**, **WINDOW_CONFLICT** or **WINDOW_INCOMPLETE**. Require one distinct window record and a true coverage declaration. Two acknowledgments alone leave the observation window unknown.
4. **OUTSIDE_WINDOW**. Reject any sensor reading beyond the declared range. Never silently trim the trace.
5. **DUPLICATE_SLOT**. Require at most one distinct event ID for each cycle and channel. Even equal values with different IDs violate the single-summary contract. The engine cannot tell retransmission from independent acquisition.
6. In increasing cycle order, check for **MISSING_SENSOR** before **SENSOR_DISAGREEMENT** within each cycle. Missing readings, absent cycles or mixed signals leave the whole count unknown. Cite the window and available readings from the first unresolved cycle.
7. **COMPLETE_CYCLES**. Add one for each 111 and zero for each 000. Cite the window and all summaries, including the explicit negatives that justify excluding idle cycles.

The evaluator sorts distinct records by event ID before grouping them, making its choice of diagnostic independent of delivery order. For missing records there is no event ID to cite. The explanation names the gap. If the entire window is absent, or the schema is invalid, the evidence list is empty.

## Reproduce the checks

Run `node --test test/engine.test.mjs` with Node.js 20 or later. The suite exercises all 14 fixtures and enumerates the 729 ways that six channel readings can be positive, negative or absent. Only 000000, 111000, 000111 and 111111 establish a count under the stated assumptions. An independent reviewer can reverse the event list, replay every record, or remove the acknowledgments and check that the fixture decisions and evidence stay the same.
