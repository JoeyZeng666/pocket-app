import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../scripts/bundle.mjs'

// Reproduce the path diagnostic without changing permissions on the host.
// A second run must use the workspace resolver, even for an ESM-only dependency.
function errorOnce(text) {
  let attempts = 0
  return {
    name: 'simulate-diagnostic',
    setup(b) {
      if (++attempts === 1) b.onStart(() => ({ errors: [{ text }] }))
      else assert.equal(b.initialOptions.plugins.at(-1).name, 'workspace-imports')
    },
  }
}

test('a syntax or import failure is never retried as a workspace restriction', async () => {
  await assert.rejects(
    build({
      stdin: { contents: 'export const status=1' },
      write: false,
      plugins: [errorOnce('missing input')],
    }),
    /missing input/,
  )
})

test('a private ancestor still allows TSX, CSS, tree-shaken icons and ESM-only imports', async () => {
  const browser = await build({
    entryPoints: ['packages/web/client.tsx'],
    outdir: 'dist/public',
    write: false,
    format: 'esm',
    bundle: true,
    metafile: true,
    minify: true,
    platform: 'browser',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [errorOnce('Cannot read directory "../../..": Access is denied.')],
  })
  assert.equal(browser.outputFiles.length, 2)
  assert.ok(browser.outputFiles.some(file => file.path.endsWith('.css') && file.contents.length > 0))
  const scripts = Object.values(browser.metafile.outputs).find(output => output.entryPoint)
  assert.equal(scripts.entryPoint, 'packages/web/client.tsx')
  assert.deepEqual(scripts.imports, [])
  assert.ok(scripts.inputs['packages/web/client.tsx'].bytesInOutput > 0)
  const icons = Object.keys(scripts.inputs).filter(path => path.includes('/lucide-react/dist/esm/icons/'))
  assert.ok(
    icons.length > 0 && icons.length < 150,
    'the browser bundle should include only the icons it uses',
  )
  const server = await build({
    entryPoints: ['packages/studio/pi.ts'],
    write: false,
    bundle: true,
    format: 'esm',
    platform: 'node',
    metafile: true,
    target: 'node24',
  })
  const modules = Object.keys(server.metafile.inputs)
  assert.ok(modules.some(path => path.includes('/pi-agent-core/')))
  assert.ok(modules.some(path => path.includes('/pi-ai/')))
})
