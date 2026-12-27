#!/usr/bin/env node
/**
 * End-to-end click-through (task 6.3), in a real browser.
 *
 * Serves dist/ over loopback, drives headless Chrome over CDP, lets
 * the service worker precache the shell, then goes OFFLINE and runs
 * the full loop by clicking the real UI:
 *
 *   log a bout -> reload -> resume the sheet -> finish -> History
 *   -> export -> wipe IndexedDB -> import -> duplicate-free re-import
 *
 * No account is created and no backend is involved: the app is
 * served only from loopback, a fetch/XHR tripwire installed before
 * the offline reloads asserts none is ever used, and every network
 * request seen by CDP must stay on loopback / data: / blob:.
 *
 * Usage: npm run build && npm run verify:e2e
 * Requires: google-chrome on PATH (CHROME_BIN to override).
 */
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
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
    /** Every request URL seen on the Network domain, in order. */
    this.requestUrls = []
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.method === 'Network.requestWillBeSent') {
        this.requestUrls.push(msg.params.request.url)
      }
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

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

function step(message) {
  console.log(`[e2e] ${message}`)
}

/** Assert the page body contains `text` (substring, case-sensitive). */
async function waitForText(cdp, text, label = text) {
  await waitFor(label, () =>
    cdp.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`),
  )
}

async function clickButton(cdp, predicate, label) {
  const clicked = await cdp.evaluate(
    `(() => {
      const button = [...document.querySelectorAll('button')].find((b) => ${predicate});
      if (!button) return false;
      button.click();
      return true;
    })()`,
  )
  if (!clicked) throw new Error(`Button not found: ${label ?? predicate}`)
}

function clickButtonByText(cdp, text) {
  return clickButton(
    cdp,
    `b.textContent.trim() === ${JSON.stringify(text)}`,
    JSON.stringify(text),
  )
}

/** Type into a React-controlled number input via its native setter. */
async function setInputValue(cdp, selector, value) {
  const ok = await cdp.evaluate(
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === ${JSON.stringify(value)};
    })()`,
  )
  if (!ok) throw new Error(`Could not set ${selector} to ${value}`)
}

/** Feed a local file to the import `<input type="file">` via CDP DOM. */
async function uploadFile(cdp, filePath) {
  await cdp.send('DOM.enable')
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
  const { nodeId } = await cdp.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '#backup-file',
  })
  if (!nodeId) throw new Error('Import file input #backup-file not found')
  await cdp.send('DOM.setFileInputFiles', { files: [filePath], nodeId })
}

async function fsTemp() {
  const dir = path.join(os.tmpdir(), `calisthenics-e2e-${process.pid}`)
  await mkdir(dir, { recursive: true })
  return dir
}

async function main() {
  const { server, port: httpPort } = await serveDist()
  const debugPort = await freePort()
  const profile = await fsTemp()
  const downloadDir = path.join(profile, 'downloads')
  await mkdir(downloadDir, { recursive: true })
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
    const versionRes = await waitFor('Chrome DevTools endpoint', async () => {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      return res.ok ? res.json() : null
    })
    const browserCdp = await CDP.connect(versionRes.webSocketDebuggerUrl)
    // Best-effort: real file downloads land here; the export step
    // falls back to the captured blob if the browser rejects this.
    await browserCdp
      .send('Browser.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: downloadDir,
        eventsEnabled: true,
      })
      .catch((error) =>
        console.log(`[e2e] download behaviour: ${error.message}`),
      )

    const target = await waitFor('page target', async () => {
      const res = await fetch(
        `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(appUrl)}`,
        { method: 'PUT' },
      )
      return res.ok ? res.json() : null
    })
    const cdp = await CDP.connect(target.webSocketDebuggerUrl)
    await cdp.send('Page.enable')
    await cdp.send('Network.enable')
    await cdp.send('Runtime.enable')

    // Tripwire for the "no backend calls" claim: installed before
    // the offline reloads, it records any fetch/XHR from then on.
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__networkCalls = [];
        if (typeof window.fetch === 'function') {
          const realFetch = window.fetch.bind(window);
          window.fetch = (...args) => {
            window.__networkCalls.push('fetch: ' + String(args[0]));
            return realFetch(...args);
          };
        }
        const realOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (method, url) {
          window.__networkCalls.push('xhr: ' + method + ' ' + String(url));
          return realOpen.apply(this, arguments);
        };
      `,
    })

    // 1. First (online) load: install + activate the service worker.
    step('first load: install service worker')
    await cdp.send('Page.navigate', { url: appUrl })
    await waitFor('service worker active', () =>
      cdp.evaluate(
        `navigator.serviceWorker.ready.then(r => !!r.active && r.active.state === 'activated')`,
      ),
    )
    await cdp.send('Page.reload')
    await waitFor('controlled page', () =>
      cdp.evaluate(
        `!!navigator.serviceWorker.controller && document.readyState === 'complete'`,
      ),
    )

    // 2. Go offline. Everything from here must work with no network.
    step('offline: reload from the service-worker cache')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
    await cdp.send('Page.reload')
    await waitFor('offline render', () =>
      cdp.evaluate(
        `!!navigator.serviceWorker.controller &&
         !navigator.onLine &&
         document.body.innerText.includes('Calisthenics') &&
         !!document.querySelector('.workout-view .bout-list')`,
      ),
    )

    // 3. Log a bout: start Pull-Up, enter 7 reps at RIR 1.
    step('log a bout (Pull-Up, 7 reps)')
    await clickButton(cdp, `b.textContent.trim() === 'Start bout: Pull-Up'`)
    await waitFor('reps input after starting a bout', () =>
      cdp.evaluate(`!!document.querySelector('#primary-pullup')`),
    )
    await setInputValue(cdp, '#primary-pullup', '7')
    await waitForText(
      cdp,
      'Working volume: 1 set',
      'working volume after typing',
    )

    // 4. Reload (still offline): the in-progress sheet must survive.
    step('reload: in-progress sheet survives')
    await cdp.send('Page.reload')
    await waitFor('workout view after reload', () =>
      cdp.evaluate(`!!document.querySelector('.workout-view .bout-list')`),
    )
    await clickButton(cdp, `b.textContent.trim() === 'Start bout: Pull-Up'`)
    await waitFor('restored sheet value', () =>
      cdp.evaluate(
        `document.querySelector('#primary-pullup')?.value === '7' && document.querySelector('#rir-pullup')?.value === '1'`,
      ),
    )

    // 5. Finish the bout.
    step('finish the bout')
    await clickButton(cdp, `b.textContent.trim() === 'Finish bout: Pull-Up'`)
    await waitForText(cdp, 'Bout saved: Pull-Up', 'bout saved status')

    // 6. History shows the finished bout and its personal record.
    step('check history')
    await clickButtonByText(cdp, 'History')
    await waitForText(cdp, '1 set · 7 reps · RIR 1', 'bout in history')
    await waitForText(cdp, 'Best: 7 reps', 'personal record in history')

    // 7. Export through the UI. Capture the blob the app creates
    //    (the real URL is still used, so the download also fires).
    step('export a backup')
    await cdp.evaluate(`
      window.__capturedExportBlobs = [];
      const realCreateObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        window.__capturedExportBlobs.push(blob);
        return realCreateObjectURL(blob);
      };
    `)
    await clickButtonByText(cdp, 'Export backup')
    await waitForText(
      cdp,
      'Backup exported: 1 profile, 0 sheets, and 1 bout',
      'export status',
    )
    let importSource = null
    try {
      const downloaded = await waitFor(
        'exported download',
        async () => {
          const files = (await readdir(downloadDir)).filter((name) =>
            name.endsWith('.json'),
          )
          return files.length > 0 ? path.join(downloadDir, files[0]) : null
        },
        10_000,
      )
      importSource = downloaded
      step(`export downloaded to ${path.basename(downloaded)}`)
    } catch {
      // No Browser download behaviour: use the captured blob instead.
    }
    if (importSource === null) {
      const text = await cdp.evaluate(
        `window.__capturedExportBlobs?.[0]?.text()`,
      )
      assert(
        typeof text === 'string' && text.length > 0,
        'no exported blob captured',
      )
      importSource = path.join(profile, 'calisthenics-backup.json')
      await writeFile(importSource, text)
      step('export captured from blob (no download behaviour)')
    }
    const exported = JSON.parse(await readFile(importSource, 'utf8'))
    assert(
      exported.appId === 'calisthenics-app',
      `bad appId: ${exported.appId}`,
    )
    assert(
      Number.isInteger(exported.schemaVersion) && exported.schemaVersion >= 1,
      `bad schemaVersion: ${exported.schemaVersion}`,
    )
    assert(exported.profiles.length === 1, 'export should have 1 profile')
    assert(
      exported.bouts.length === 1,
      `export should have 1 bout, got ${exported.bouts.length}`,
    )
    assert(
      exported.bouts[0].exerciseId === 'pullup' &&
        exported.bouts[0].sets[0]?.reps === 7,
      'exported bout does not match the logged bout',
    )

    // 8. Wipe IndexedDB completely, then confirm history is empty.
    step('wipe IndexedDB and reload')
    // Go to an inert same-origin resource first: no script runs there
    // and the Dexie connection is closed, so deleteDatabase is not
    // blocked. (about:blank is an opaque origin — IndexedDB access
    // is denied there.)
    await cdp.send('Page.navigate', { url: `${appUrl}manifest.webmanifest` })
    await waitFor('manifest page loaded', () =>
      cdp.evaluate(`document.readyState === 'complete'`),
    )
    const deleted = await cdp.evaluate(`
      new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase('calisthenics-app');
        req.onsuccess = () => resolve('success');
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve('blocked');
      })
    `)
    assert(deleted === 'success', `IndexedDB wipe returned ${deleted}`)
    await cdp.send('Page.navigate', { url: appUrl })
    await waitFor('workout view after wipe', () =>
      cdp.evaluate(`!!document.querySelector('.workout-view .bout-list')`),
    )
    await clickButtonByText(cdp, 'History')
    await waitForText(cdp, 'No bouts recorded yet.', 'empty history after wipe')

    // 9. Import the export back through the file input.
    step('import the exported backup')
    await uploadFile(cdp, importSource)
    await waitForText(cdp, 'Import complete: Added 1 bout', 'import status')
    await waitForText(cdp, '1 set · 7 reps · RIR 1', 'imported bout in history')
    await waitForText(cdp, 'Best: 7 reps', 'imported personal record')

    // 10. Re-importing the same file must be duplicate-free.
    step('re-import the same file (duplicate-free)')
    await uploadFile(cdp, importSource)
    await waitForText(
      cdp,
      'Import complete: Added 0 bouts, skipped 1 duplicate bout',
      're-import status',
    )
    const historyCount = await cdp.evaluate(
      `document.querySelectorAll('.history-list .history-bout').length`,
    )
    assert(
      historyCount === 1,
      `expected exactly 1 history entry, got ${historyCount}`,
    )

    // 11. Offline / no-backend audit.
    const networkCalls = await cdp.evaluate(`window.__networkCalls ?? []`)
    assert(
      networkCalls.length === 0,
      `fetch/XHR used during the offline loop: ${JSON.stringify(networkCalls)}`,
    )
    const external = cdp.requestUrls.filter((url) => {
      if (
        url.startsWith('data:') ||
        url.startsWith('blob:') ||
        url.startsWith('about:')
      )
        return false
      try {
        const { hostname } = new URL(url)
        return hostname !== '127.0.0.1' && hostname !== 'localhost'
      } catch {
        return true
      }
    })
    assert(
      external.length === 0,
      `external network requests seen: ${JSON.stringify(external)}`,
    )
    const accountUi = await cdp.evaluate(
      `/sign in|log in|create account|register/i.test(document.body.innerText)`,
    )
    assert(!accountUi, 'account/sign-in UI appeared during the loop')

    console.log(
      'PASS: end-to-end loop offline — log, reload, finish, history, export, import, duplicate-free re-import; no account, no fetch/XHR, no external requests',
    )
  } finally {
    chrome.kill('SIGKILL')
    server.close()
    await rm(profile, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
})
