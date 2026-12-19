/**
 * Loads the production build in a fake browser and checks that it starts.
 * Chunk-splitting mistakes show up here as ReferenceErrors while modules evaluate,
 * which is how an app ends up as a blank page only after it is deployed.
 *
 *   bunx vite build --config vite.deploy.config.ts && bun scripts/smoke-dist.ts
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const dist = resolve(fileURLToPath(new URL('..', import.meta.url)), 'dist')
const problems: string[] = []

GlobalRegistrator.register({ url: 'https://kismetlax.netlify.app/' })
document.body.innerHTML = '<div id="root"></div>'

window.addEventListener('error', (event) => problems.push(`error: ${event.message}`))
window.addEventListener('unhandledrejection', (event) => problems.push(`unhandled rejection: ${String(event.reason)}`))
// The fake browser rejects a cancelled animation when a screen closes. Real browsers do not, so it is not a finding.
process.on('unhandledRejection', (reason) => {
  if (!(reason instanceof Error && reason.name === 'AbortError')) problems.push(`unhandled rejection: ${String(reason)}`)
})
const originalError = console.error
console.error = (...args: unknown[]) => {
  problems.push(`console.error: ${args.map(String).join(' ').slice(0, 300)}`)
  originalError(...args)
}

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const entry = /<script type="module"[^>]*src="([^"]+)"/.exec(html)?.[1]
if (!entry) throw new Error('No module entry script found in dist/index.html')

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(check: () => boolean, ms = 6000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return true
    await sleep(50)
  }
  return check()
}

try {
  await import(pathToFileURL(join(dist, entry)).href)
} catch (err) {
  problems.push(`entry failed to load: ${err instanceof Error ? err.message : String(err)}`)
}

const rendered = await waitFor(() => (document.getElementById('root')?.childElementCount ?? 0) > 0)
if (!rendered) problems.push('The app did not render anything into #root')

// Open the lazy screens so their chunks are loaded and evaluated too.
async function open(radioId: string, expectId: string) {
  document.getElementById(radioId)?.click()
  if (!(await waitFor(() => !!document.getElementById(expectId)))) problems.push(`Screen did not appear: ${expectId}`)
}
if (rendered) {
  await open('send-list', 'gift-list')
  await open('send-funds', 'bridge-amount')
  document.getElementById('tab-claim')?.click()
  await sleep(300)
  document.getElementById('tab-mine')?.click()
  await sleep(300)
}

const bundles = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1])
console.error = originalError
console.log(`entry: ${entry}`)
console.log(`eager js: ${bundles.join(', ')}`)
if (problems.length > 0) {
  console.log(`\nSMOKE FAILED (${problems.length})`)
  for (const p of problems.slice(0, 10)) console.log(`- ${p}`)
  process.exit(1)
}
console.log('SMOKE OK: the build starts, renders, and opens the lazy screens')
process.exit(0)
