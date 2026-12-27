#!/usr/bin/env node
/**
 * Verify the built PWA opens offline after a first online load.
 *
 * Serves dist/ over loopback, drives headless Chrome over CDP, waits for
 * the service worker to activate and precache the shell, then reloads
 * with network emulation set offline and asserts the app renders.
 *
 * Usage: npm run build && npm run verify:offline
 * Requires: google-chrome on PATH (CHROME_BIN to override).
 */
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const dist = path.join(root, 'dist')
const chromeBin = process.env.CHROME_BIN ?? 'google-chrome'

const MIME = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

function serveDist() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
        if (file === dist || !file.startsWith(dist))
          file = path.join(dist, 'index.html')
        try {
          await readFile(file)
        } catch {
          file = path.join(dist, 'index.html') // SPA navigation fallback
        }
        res.writeHead(200, {
          'Content-Type':
            MIME[path.extname(file)] ?? 'application/octet-stream',
        })
        createReadStream(file).pipe(res)
      } catch {
        res.writeHead(500)
        res.end()
      }
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, port: server.address().port }),
    )
  })
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

async function waitFor(label, fn, timeoutMs = 20_000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = await fn()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  throw new Error(
    `Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`,
  )
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg)
        this.pending.delete(msg.id)
      }
    }
  }

  static async connect(wsUrl) {
    const client = new CDP(wsUrl)
    await new Promise((resolve, reject) => {
      client.ws.onopen = resolve
      client.ws.onerror = reject
    })
    return client
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, (msg) =>
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result),
      )
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails)
      throw new Error(exceptionDetails.text ?? 'evaluation failed')
    return result.value
  }
}

async function main() {
  const { server, port: httpPort } = await serveDist()
  const debugPort = await freePort()
  const profile = await fsTemp()
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const appUrl = `http://127.0.0.1:${httpPort}/`
  try {
    await waitFor('Chrome DevTools endpoint', async () => {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      return res.ok ? res.json() : null
    })
    const target = await waitFor('page target', async () => {
      const res = await fetch(
        `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(appUrl)}`,
        {
          method: 'PUT',
        },
      )
      return res.ok ? res.json() : null
    })
    const cdp = await CDP.connect(target.webSocketDebuggerUrl)
    await cdp.send('Page.enable')
    await cdp.send('Network.enable')
    await cdp.send('Runtime.enable')

    // 1. First (online) load: install + activate the service worker.
    await cdp.send('Page.navigate', { url: appUrl })
    await waitFor('service worker active', () =>
      cdp.evaluate(
        `navigator.serviceWorker.ready.then(r => !!r.active && r.active.state === 'activated')`,
      ),
    )
    // Reload so the page is controlled by the worker and the precache is used.
    await cdp.send('Page.reload')
    await waitFor('controlled page', () =>
      cdp.evaluate(
        `!!navigator.serviceWorker.controller && document.readyState === 'complete'`,
      ),
    )

    // 2. The precache must contain the shell (HTML + hashed JS/CSS).
    const precache = await cdp.evaluate(`
      caches.keys().then(async names => {
        const entries = []
        for (const name of names) {
          if (!name.includes('precache')) continue
          for (const req of await (await caches.open(name)).keys()) entries.push(req.url)
        }
        return entries
      })
    `)
    const shell = new Set(precache.map((u) => new URL(u).pathname))
    for (const required of ['/index.html']) {
      if (!shell.has(required))
        throw new Error(
          `Precache missing ${required}: ${[...shell].join(', ')}`,
        )
    }
    if (![...shell].some((p) => p.endsWith('.js')))
      throw new Error('Precache missing JS bundle')
    if (![...shell].some((p) => p.endsWith('.css')))
      throw new Error('Precache missing CSS bundle')
    console.log(
      `Precache OK (${precache.length} entries): ${[...shell].sort().join(', ')}`,
    )

    // 3. Go offline and reload: the app must render from the cache.
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
    await cdp.send('Page.reload')
    const rendered = await waitFor('offline render', () =>
      cdp.evaluate(
        `document.readyState === 'complete' && document.body.innerText.includes('Calisthenics')`,
      ),
    )
    if (!rendered) throw new Error('App did not render offline')
    console.log('Offline reload OK: app rendered from service-worker cache')
    console.log(
      'PASS: service worker precaches the shell and the app opens offline after a first load',
    )
  } finally {
    chrome.kill('SIGKILL')
    server.close()
    await rm(profile, { recursive: true, force: true }).catch(() => {})
  }
}

async function fsTemp() {
  const dir = path.join(os.tmpdir(), `calisthenics-verify-${process.pid}`)
  await mkdir(dir, { recursive: true })
  return dir
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
})
