#!/usr/bin/env node
/**
 * Verify the responsive shell (task 6.1) in a real browser.
 *
 * Serves dist/ over loopback, drives headless Chrome over CDP, and
 * checks, at a phone viewport (390x844, touch, mobile emulation):
 *  - no horizontal scrolling in the workout, plan, and history views;
 *  - every numeric input computes to a font size of at least 16px
 *    (the threshold below which mobile browsers zoom on focus), and
 *    focusing one does not change the visual-viewport scale;
 *  - the plan view is single-column.
 * Then at a desktop viewport (1280x900) it checks for no horizontal
 * scrolling, a wide layout container, and multi-column card grids.
 *
 * Usage: npm run build && npm run verify:responsive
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
  '.json': 'text/json',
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
      const { port: free } = probe.address()
      probe.close(() => resolve(free))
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

function fsTemp() {
  const dir = path.join(os.tmpdir(), `calisthenics-responsive-${process.pid}`)
  return mkdir(dir, { recursive: true }).then(() => dir)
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

  /** Assert document and body need no horizontal scroll at this size. */
  async function assertNoHorizontalScroll(label, cdp) {
    const metrics = await cdp.evaluate(
      `({
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth,
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
      })`,
    )
    if (
      metrics.docScrollWidth > metrics.innerWidth ||
      metrics.bodyScrollWidth > metrics.innerWidth
    ) {
      throw new Error(
        `${label}: horizontal scroll needed: ${JSON.stringify(metrics)}`,
      )
    }
    console.log(
      `No horizontal scroll (${label}): innerWidth=${metrics.innerWidth} docScrollWidth=${metrics.docScrollWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
    )
  }

  async function clickButton(cdp, predicate) {
    const clicked = await cdp.evaluate(
      `(() => {
        const button = [...document.querySelectorAll('button')].find((b) => ${predicate});
        if (!button) return false;
        button.click();
        return true;
      })()`,
    )
    if (!clicked) throw new Error(`Button not found: ${predicate}`)
  }

  async function waitForSelector(cdp, selector, label) {
    await waitFor(label, () =>
      cdp.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),
    )
  }

  try {
    await waitFor('Chrome DevTools endpoint', async () => {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      return res.ok ? res.json() : null
    })
    const target = await waitFor('page target', () =>
      fetch(
        `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(appUrl)}`,
        { method: 'PUT' },
      ).then((res) => (res.ok ? res.json() : null)),
    )
    const cdp = await CDP.connect(target.webSocketDebuggerUrl)
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')

    // ---- Phone viewport: 390x844, touch, mobile ----------------------
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    })
    await cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
    })
    await cdp.send('Page.navigate', { url: appUrl })
    await waitFor('workout view on phone', () =>
      cdp.evaluate(
        `document.body.innerText.includes('Calisthenics') && !!document.querySelector('.workout-view .bout-list')`,
      ),
    )

    const viewportMeta = await cdp.evaluate(
      `document.querySelector('meta[name="viewport"]')?.content ?? ''`,
    )
    if (!viewportMeta.includes('width=device-width')) {
      throw new Error(
        `Viewport meta missing width=device-width: ${viewportMeta}`,
      )
    }
    if (/maximum-scale|user-scalable|minimum-scale/.test(viewportMeta)) {
      throw new Error(`Viewport meta disables user zoom: ${viewportMeta}`)
    }
    console.log(`Viewport meta OK: ${viewportMeta}`)

    await assertNoHorizontalScroll('phone workout', cdp)

    // Start a bout and exercise its numeric inputs.
    await clickButton(cdp, `b.textContent.trim().startsWith('Start bout:')`)
    await waitFor('numeric inputs after starting a bout', () =>
      cdp.evaluate(
        `document.querySelectorAll('input[type="number"]').length >= 2`,
      ),
    )
    await assertNoHorizontalScroll('phone workout (bout started)', cdp)

    const inputSizes = await cdp.evaluate(
      `[...document.querySelectorAll('input[type="number"]')].map((input) => ({
        id: input.id,
        fontSize: parseFloat(getComputedStyle(input).fontSize),
        height: input.getBoundingClientRect().height,
      }))`,
    )
    for (const input of inputSizes) {
      if (input.fontSize < 16) {
        throw new Error(
          `Numeric input ${input.id} below 16px: ${input.fontSize}px`,
        )
      }
      if (input.height < 44) {
        throw new Error(
          `Numeric input ${input.id} below 44px tall: ${input.height}px`,
        )
      }
    }
    console.log(`Numeric inputs OK (phone): ${JSON.stringify(inputSizes)}`)

    // Focusing a numeric input must not change the visual-viewport scale.
    const focusResult = await cdp.evaluate(
      `(() => {
        const before = {
          scale: window.visualViewport?.scale ?? 1,
          innerWidth: window.innerWidth,
          clientWidth: document.documentElement.clientWidth,
        };
        const input = document.querySelector('input[type="number"]');
        input.focus();
        return {
          before,
          after: {
            scale: window.visualViewport?.scale ?? 1,
            innerWidth: window.innerWidth,
            clientWidth: document.documentElement.clientWidth,
          },
          focused: document.activeElement === input,
        };
      })()`,
    )
    if (!focusResult.focused)
      throw new Error('Numeric input did not take focus')
    if (focusResult.before.scale !== focusResult.after.scale) {
      throw new Error(
        `Focus changed viewport scale: ${JSON.stringify(focusResult)}`,
      )
    }
    if (focusResult.before.innerWidth !== focusResult.after.innerWidth) {
      throw new Error(
        `Focus changed innerWidth: ${JSON.stringify(focusResult)}`,
      )
    }
    console.log(
      `No zoom on focus (phone): visualViewport scale ${focusResult.before.scale} -> ${focusResult.after.scale}, innerWidth ${focusResult.after.innerWidth}`,
    )
    await assertNoHorizontalScroll('phone workout (after focus)', cdp)

    // Plan view: single column on a phone, no horizontal scroll.
    await clickButton(cdp, `b.textContent.trim() === 'Plan'`)
    await waitForSelector(
      cdp,
      '.plan-view .evidence-cards',
      'plan view on phone',
    )
    await assertNoHorizontalScroll('phone plan', cdp)
    const phoneColumns = await cdp.evaluate(
      `getComputedStyle(document.querySelector('.plan-view .evidence-cards')).gridTemplateColumns.split(' ').length`,
    )
    if (phoneColumns !== 1) {
      throw new Error(
        `Expected single-column plan cards on phone, got ${phoneColumns}`,
      )
    }
    console.log('Phone layout OK: plan evidence cards are single-column')

    // History view on a phone.
    await clickButton(cdp, `b.textContent.trim() === 'History'`)
    await waitForSelector(cdp, '.history-view', 'history view on phone')
    await assertNoHorizontalScroll('phone history', cdp)

    // ---- Desktop viewport: 1280x900 ----------------------------------
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await cdp.send('Page.reload')
    await waitFor('workout view on desktop', () =>
      cdp.evaluate(`!!document.querySelector('.workout-view .bout-list')`),
    )
    await assertNoHorizontalScroll('desktop workout', cdp)

    const desktopMainWidth = await cdp.evaluate(
      `document.querySelector('main').getBoundingClientRect().width`,
    )
    if (desktopMainWidth < 900) {
      throw new Error(
        `Desktop layout does not use available width: ${desktopMainWidth}px`,
      )
    }
    console.log(
      `Desktop layout OK: main width ${desktopMainWidth}px at 1280px viewport`,
    )

    await clickButton(cdp, `b.textContent.trim() === 'Plan'`)
    await waitForSelector(
      cdp,
      '.plan-view .evidence-cards',
      'plan view on desktop',
    )
    await assertNoHorizontalScroll('desktop plan', cdp)
    const desktopColumns = await cdp.evaluate(
      `getComputedStyle(document.querySelector('.plan-view .evidence-cards')).gridTemplateColumns.split(' ').length`,
    )
    if (desktopColumns < 2) {
      throw new Error(
        `Expected multi-column plan cards on desktop, got ${desktopColumns}`,
      )
    }
    console.log(
      `Desktop layout OK: plan evidence cards have ${desktopColumns} columns`,
    )

    await clickButton(cdp, `b.textContent.trim() === 'History'`)
    await waitForSelector(cdp, '.history-view', 'history view on desktop')
    await assertNoHorizontalScroll('desktop history', cdp)

    console.log(
      'PASS: responsive layout (phone-first, desktop usable, no horizontal scroll, 16px+ numeric inputs, no zoom on focus)',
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
