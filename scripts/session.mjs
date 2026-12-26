// SPDX-License-Identifier: Apache-2.0
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const bin = pkg => fileURLToPath(new URL('../node_modules/@knolo/' + pkg + '/bin/knolo' +
  (pkg === 'cli' ? '' : '-' + pkg) + '.mjs', import.meta.url))

// Neither side inherits host credentials, MCP config, or a user's Knolo home.
const context = cwd => ({
  cwd, env: { HOME: cwd, USERPROFILE: cwd, LANG: 'C.UTF-8', ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) }
})

export function cli(home, pkg, ...args) {
  return execFileSync(process.execPath, [bin(pkg), ...args], {
    ...context(home), encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe']
  })
}

export async function withMcp(home, config, callback) {
  const server = spawn(process.execPath, [bin('mcp'), '--config', config], {
    ...context(home), stdio: ['pipe', 'pipe', 'inherit']
  })
  const closed = once(server, 'close')
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  let number = 0
  function send(fields) {
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...fields }) + '\n')
  }
  async function rpc(method, params) {
    const id = ++number
    const timer = setTimeout(() => server.kill(), 15000)
    try {
      send({ id, method, params })
      for (;;) {
        const { value, done } = await lines.next()
        if (done) throw new Error('MCP stopped during ' + method)
        const message = JSON.parse(value)
        if (message.id !== id) continue
        if (message.error || message.result?.isError) throw new Error(value)
        return message.result
      }
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    await rpc('initialize', {
      protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'handoff-lab', version: '1.0.0' }
    })
    send({ method: 'notifications/initialized' })
    return await callback(async (name, args) =>
      (await rpc('tools/call', { name, arguments: args })).structuredContent)
  } finally {
    server.stdin.end()
    const timer = setTimeout(() => server.kill(), 2000)
    await closed
    clearTimeout(timer)
  }
}
