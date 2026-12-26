# Handoff Lab

**Two acknowledgments. How many parts crossed?** Change one reading and a confident “two” becomes “unknown.” This offline Knolo pack gives an agent 14 fictional handoff investigations with original event logs, decisions and evidence IDs. It tests whether a reviewer can explain a count, abstain when evidence is missing and catch a citation for the wrong case.

[Open the standalone viewer](docs/index.html) locally after downloading. Choose **Compare**, select cases **03** and **04**, and click the amber arrival reading to see the original event. The HTML needs no installation and sends no requests. It displays the results of the last successful replay. Run the checks below to verify them independently.

![Comparing a counted transfer with an uncertain one in the offline viewer](docs/comparison.png)

## Reproduce

Use Node.js 20 or later and npm. Tested on Linux with Node 20.20.2. Only dependency installation needs registry access.

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm test
npm run replay
```

The tests include every combination of positive, negative and absent readings across two cycles (729 in total). Replay creates temporary publisher and receiver homes, rebuilds the image from [the fixtures](fixtures/traces.json) and [review cards](lib/cards.mjs), checks the bytes against this checkout, mounts it and calls the real MCP server over stdio. It exports 15 new redacted bundles and runs both CLI checks on **each fresh and shipped bundle**. It also regenerates the HTML in memory and compares its bytes. No LLM, API key, host config or running daemon is needed.

Expected final line:

```text
PASS: 14 cases, swapped evidence rejected, empty search checked.
```

## Try the same question four ways

Search with the terms in the first column. A group of three bits describes release, beam and arrival. The controller messages are identical throughout.

| MCP query | Observations | Exact count | Evidence to inspect |
|---|---|---|---|
| both cycles idle | 000 / 000 | 0 | [Explicit negative readings](pack/receipts/ack-zero.json) |
| quiet retry | 111 / 000 | 1 | [Idle second cycle](pack/receipts/ack-one.json) |
| repeated crossing | 111 / 111 | 2 | [Two independent completions](pack/receipts/ack-two.json) |
| unconfirmed arrival | 111 / 110 | unknown | [Conflicting second cycle](pack/receipts/ack-unknown.json) |

For a host, mount [skills.v5](pack/skills.v5) with [policy.json](pack/policy.json) and the [pin](pack/pin.json). Follow Knolo's [mount guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) or use the sandboxed example in [replay.mjs](scripts/replay.mjs). Call `knolo_search` with `{"imageIds":["skills"],"query":"unconfirmed arrival"}`, then pass the hit's imageId, objectId and stateRoot to `knolo_get`. Ask the reviewer for an exact count or an abstention, the rule, and the decisive event IDs. Score all three against [evaluate](lib/engine.mjs). For blind evaluation, give the reviewer only the raw events from the retrieved card and keep its worked answer as the scoring key.

## Verify one portable receipt

```sh
./node_modules/.bin/knolo receipt verify pack/receipts/ack-unknown.json --pack pack/skills.v5
./node_modules/.bin/knolo receipt cite pack/receipts/ack-unknown.json --pack pack/skills.v5
```

Compare both JSON objects with [saved CLI output](pack/output/ack-unknown.json). [All 15 transcripts](pack/output) accompany [the bundles](pack/receipts). The pin is stable across rebuilds. Fresh receipts have new timestamps, IDs and bundle digests.

```text
sha256     89ca679c6467f9421ab5219bb0b252e7690745441eab7b5f85a88bbf4069a7db
stateRoot  sha256-ea1fabf3dabe47f6af8c1ee71b19a20562b280969024ccd03680c7e37a5ff493
```

A receipt checks retrieval integrity. Two controls show the limit of that claim.

* The [spectrometer calibration query](pack/output/no-match.json) verifies successfully with [zero returned objects](pack/receipts/no-match.json). An empty search says nothing about calibration.
* The genuine hit for two transfers is rejected when presented as evidence for one. The checker compares the requested source and full content, then recomputes the decision from the retrieved events. Even two cases with identical counts cannot swap records.

See [the observation contract](docs/rules.md) for assumptions and [Knolo's receipt guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) for the protocol. Everything here is a simulation. The model cannot establish sensor health, equipment safety or shipment status.

## Provenance

Original synthetic data, software, viewer and pack under [Apache-2.0](LICENSE). Created and tested with substantial AI assistance from OpenAI Codex, including generating the data, implementation, documentation and test execution. Only the generated skill cards enter the image. The [export report](pack/export-report.json) uses a relative image path for portability. No private logs, memory or transcripts were used.
