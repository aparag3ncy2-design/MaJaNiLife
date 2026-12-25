// Install Lighthouse in a scratch directory as described in docs/performance.md.
// Keep the profiling tools out of the production dependency tree.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { serveBuild } from './asset-server.mjs'

const { LH_PREFIX = '.', CHROMIUM, ROUNDS = '3', DELAY = '80' } = process.env
const tools = createRequire(resolve(LH_PREFIX, 'package.json'))
const { default: lighthouse } = await import(pathToFileURL(tools.resolve('lighthouse')))
const { launch } = await import(pathToFileURL(tools.resolve('chrome-launcher')))
const { server, url } = await serveBuild(process.argv[2] ?? 'dist', Number(DELAY))
try {
  for (let i = 0; i < Number(ROUNDS); i++) {
    const chrome = await launch({
      chromePath: CHROMIUM,
      chromeFlags: [
        '--headless=new',
        '--enable-unsafe-swiftshader',
        '--no-first-run',
        '--disable-background-networking',
      ],
    })
    try {
      const { lhr } = await lighthouse(url, {
        port: chrome.port,
        logLevel: 'error',
        onlyCategories: ['performance'],
        output: 'json',
      })
      if (lhr.runtimeError) throw new Error(lhr.runtimeError.message)
      if (process.argv[3]) writeFileSync(process.argv[3] + '-' + i + '.json', JSON.stringify(lhr))
      const scores = { score: Math.round(lhr.categories.performance.score * 100) }
      for (const k of [
        'first-contentful-paint',
        'largest-contentful-paint',
        'speed-index',
        'total-blocking-time',
        'cumulative-layout-shift',
      ]) {
        scores[k] = lhr.audits[k].numericValue
      }
      console.log(lhr.lighthouseVersion, lhr.configSettings.formFactor, scores, lhr.runWarnings)
    } finally {
      await chrome.kill()
    }
  }
} finally {
  server.close()
}
