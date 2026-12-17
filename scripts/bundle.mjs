import { build as esbuild, formatMessages } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire, isBuiltin } from 'node:module'
import { matchesGlob, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A restricted workspace can read the checkout but cannot always list its parents.
// Let Node find the installed modules, keeping browser entries and tree-shaking
// hints from each package. Source and external import checks stay the same.
function workspacePath({ path, kind, importer, resolveDir }) {
  if (kind === 'entry-point') return resolve(path)
  if (path.startsWith('.') && path.endsWith('.js') && /\.tsx?$/.test(importer)) {
    const base = resolve(resolveDir, path.slice(0, -3))
    for (const ext of ['.ts', '.tsx']) if (existsSync(base + ext)) return base + ext
  }
  if (path.startsWith('.') || kind.startsWith('require')) return createRequire(importer).resolve(path)
  return fileURLToPath(import.meta.resolve(path))
}

const workspaceResolver = {
  name: 'workspace-imports',
  setup(build) {
    const manifests = new Map()
    build.onResolve({ filter: /.*/ }, args => {
      if (isBuiltin(args.path)) return { path: args.path, external: true }
      let path = workspacePath(args)
      const root = /^(.*[/\\]node_modules[/\\](?:@[^/\\]+[/\\])?[^/\\]+)[/\\]/.exec(path)?.[1]
      if (!root) return { path }
      if (!manifests.has(root))
        manifests.set(root, JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')))
      const pkg = manifests.get(root)
      if (build.initialOptions.platform === 'browser' && args.path === pkg.name && pkg.module)
        path = resolve(root, pkg.module)
      const effects = pkg.sideEffects
      const sideEffects = Array.isArray(effects)
        ? effects.some(glob => matchesGlob(relative(root, path), glob.replace(/^\.\//, '')))
        : effects
      return { path, sideEffects }
    })
  },
}

let restricted = false
export async function build(options) {
  if (!restricted) {
    try {
      const result = await esbuild({ ...options, logLevel: 'silent' })
      if (result.warnings.length)
        console.warn((await formatMessages(result.warnings, { kind: 'warning' })).join('\n'))
      return result
    } catch (error) {
      if (!error.errors?.some(e => e.text.startsWith('Cannot read directory "..'))) throw error
      restricted = true
      console.log('A parent directory is private. Resolving imports from the workspace.')
    }
  }
  return esbuild({ ...options, jsx: 'automatic', plugins: [...(options.plugins ?? []), workspaceResolver] })
}
