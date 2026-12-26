// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { card, checkAnswer, noMatch } from '../lib/cards.mjs'
import { cli, withMcp } from './session.mjs'
import { render } from './render.mjs'

const repo = fileURLToPath(new URL('../', import.meta.url))
const shipped = join(repo, 'pack')
const html = join(repo, 'docs', 'index.html')
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const put = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
const items = json(join(repo, 'fixtures', 'traces.json')).map(card)
const fixtures = [...items, noMatch]
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const publish = process.argv[2] === '--write'
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && publish))
if (publish && (existsSync(shipped) || existsSync(html))) throw Error('Move existing pack/ and docs/index.html aside before creating new receipts.')

function build(home, out) {
  const config = join(home, 'box.json')
  for (const item of items) {
    const dir = join(home, 'skills', item.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), item.body + '\n')
  }
  mkdirSync(join(home, 'empty'))
  const box = (op, ...args) => cli(home, 'box', op, '--config', config, ...args)
  box('init', '--skills', join(home, 'skills'), '--managed-skills', join(home, 'empty'), '--agent', 'publisher')
  box('build')
  const report = JSON.parse(box('export', '--out', out, '--license', 'Apache-2.0'))
  assert.equal(report.ok, true)
  assert.deepEqual(report.findings, [])
  assert.deepEqual(report.images.map(i => i.scope), ['skills'])
  const { sha256, stateRoot, chunks } = report.images[0]
  // Keep the public report portable. The CLI uses an absolute temporary path.
  report.images[0].path = 'skills.v5'
  put(join(out, 'export-report.json'), report)
  assert.equal(chunks, items.length)
  assert.equal(sha(join(out, 'skills.v5')), sha256)
  copyFileSync(join(home, '.knolo/box/policy.json'), join(out, 'policy.json'))
  put(join(out, 'pin.json'), { sha256, stateRoot })
  return { sha256, stateRoot }
}

function examine(home, folder, item, hit, pin, fresh) {
  const file = join(folder, 'receipts', item.id + '.json')
  const transcript = join(folder, 'output', item.id + '.json')
  const packPath = join(folder, 'skills.v5')
  const run = op => JSON.parse(cli(home, 'cli', 'receipt', op, file, '--pack', packPath))
  const output = { verify: run('verify'), cite: run('cite') }
  const { verify, cite } = output
  assert.equal(verify.ok, true)
  assert.equal(verify.decision, 'allow')
  assert.equal(verify.integrity, 'record-and-replay')
  assert.equal(verify.redactedCaller, true)
  assert.equal(verify.byteSha256, pin.sha256)
  assert.equal(verify.stateRoot, pin.stateRoot)
  assert.deepEqual(cite.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot })
  const { receipt } = json(file)
  assert.equal(receipt.receiptId, verify.receiptId)
  assert.equal(receipt.query, item.query)
  assert.deepEqual(receipt.returned.map(r => r.objectId), hit ? [hit.objectId] : [])
  assert.equal(receipt.hitCount, hit ? 1 : 0)
  if (fresh) put(transcript, output)
  else assert.deepEqual(output, json(transcript))
  return cite.bundleSha256
}

async function replay(work) {
  const out = join(work, 'export')
  const home = join(work, 'receiver')
  const config = join(home, 'mcp.json')
  const pin = build(join(work, 'publisher'), out)
  console.log('Rebuilt', pin)
  if (!publish) {
    assert.deepEqual(json(join(shipped, 'pin.json')), pin)
    for (const name of ['skills.v5', 'policy.json', 'export-report.json']) {
      assert.equal(sha(join(shipped, name)), sha(join(out, name)), name)
    }
  }
  const audit = join(home, 'audit')
  for (const dir of [audit, join(out, 'receipts'), join(out, 'output')]) mkdirSync(dir, { recursive: true })
  cli(home, 'cli', 'mount', 'add', 'sha256:' + pin.sha256,
    '--path', join(out, 'skills.v5'), '--policy', join(out, 'policy.json'), '--config', config,
    '--id', 'skills', '--agent', 'receiver', '--audit-dir', audit)
  const cases = []
  await withMcp(home, config, async call => {
    const [check] = (await call('knolo_verify', { imageId: 'skills' })).results
    assert.ok(check.valid)
    assert.equal(check.stateRoot, pin.stateRoot)
    for (const item of fixtures) {
      const { hits, receipts } = await call('knolo_search', { imageIds: ['skills'], query: item.query })
      assert.equal(hits.length, item === noMatch ? 0 : 1, item.query)
      const [hit] = hits
      assert.equal(receipts.length, 1)
      const [{ receiptId, stateRoot }] = receipts
      assert.equal(stateRoot, pin.stateRoot)
      if (hit) {
        assert.equal(hit.receiptId, receiptId)
        assert.equal(hit.stateRoot, stateRoot)
        const { imageId, objectId } = hit
        const { content } = await call('knolo_get', { imageId, objectId, stateRoot })
        assert.deepEqual(checkAnswer(item, content), item.result)
        if (item.id === 'ack-two') {
          // Same pack and a genuine hit, but the second crossing contradicts the target case.
          assert.throws(() => checkAnswer(items.find(c => c.id === 'ack-one'), content), /Wrong evidence/)
        }
      }
      const bundle = join(out, 'receipts', item.id + '.json')
      cli(home, 'cli', 'receipt', 'export', receiptId, '--config', config, '--out', bundle, '--redact')
      let citation = examine(home, out, item, hit, pin, true)
      if (!publish) citation = examine(home, shipped, item, hit, pin, false)
      if (hit) cases.push({ ...item, verified: true, citation })
      console.log(item.id, '|', item.query, '|', hit ? (item.result.count ?? 'unknown') : 'zero hits', '| verified')
    }
  })
  const page = render(cases)
  if (publish) {
    cpSync(out, shipped, { recursive: true })
    writeFileSync(html, page)
  } else {
    assert.equal(sha(html), createHash('sha256').update(page).digest('hex'), 'HTML differs from verified case data')
  }
  console.log('PASS:', cases.length, 'cases, swapped evidence rejected, empty search checked.')
}

const work = mkdtempSync(join(tmpdir(), 'handoff-'))
try {
  await replay(work)
} finally {
  rmSync(work, { force: true, recursive: true })
}
