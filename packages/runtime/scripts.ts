import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { AppError } from './errors.js'
import { hash, validateName, verifyPath, type AppFiles } from './files.js'

export type ScriptBinding = { id: string; file: string; params: string[] }

export function entryName(file: string) {
  const name = /^Scripts\/([^/\\]+\.(?:py|js|cjs|mjs))$/u.exec(file)?.[1]
  if (!name)
    throw new AppError('BAD_SCRIPT', 'Use a direct Scripts/ entry ending in .py, .js, .cjs or .mjs.')
  return validateName(name)
}

/** Studio can inspect unbound entries while an agent is still wiring the UI. */
export function listScripts(app: Pick<AppFiles, 'scripts'>) {
  if (!existsSync(app.scripts)) return []
  verifyPath(app.scripts, true)
  const files: string[] = []
  for (const entry of readdirSync(app.scripts, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = 'Scripts/' + entry.name
    try {
      verifyPath(join(app.scripts, entryName(file)))
      files.push(file)
    } catch {
      // Ignore dependencies, links and files that cannot be entry points.
    }
  }
  return files.sort()
}

// Validation reads code as plain UTF-8. It never imports it or starts an interpreter.
export function readScript(app: Pick<AppFiles, 'scripts'>, file: string) {
  const name = entryName(file)
  verifyPath(app.scripts, true)
  const path = join(app.scripts, name)
  const stat = verifyPath(path)
  if (!stat.size || stat.size > 128 * 1024)
    throw new AppError('BAD_SCRIPT', 'Expected 1 byte to 128 KiB of script source.')
  const bytes = readFileSync(path)
  if (bytes.includes(0)) throw new AppError('BAD_SCRIPT', 'Expected a UTF-8 text script.')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  return { path, source, digest: hash(bytes) }
}
