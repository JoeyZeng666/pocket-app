import { existsSync, cpSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError } from '../runtime/errors.js'
import { verifyPath } from '../runtime/files.js'

export function install(host: string, root: string) {
  if (!['codex', 'claude'].includes(host)) throw new AppError('USAGE', 'Choose codex or claude.')
  const source = fileURLToPath(new URL('../../', import.meta.url))
  const project = resolve(root)
  verifyPath(project, true)
  const base = join(project, host === 'codex' ? '.agents' : '.claude')
  const target = join(base, 'skills', 'pocket-app')
  for (const path of [base, join(base, 'skills')]) {
    if (!existsSync(path)) mkdirSync(path)
    verifyPath(path, true)
  }
  if (existsSync(target)) throw new AppError('EXISTS', 'Skill already exists at ' + target)
  mkdirSync(target)
  cpSync(join(source, 'skills/pocket-app'), target, { recursive: true })
  const runtime = join(target, 'runtime')
  mkdirSync(runtime)
  cpSync(join(source, 'dist'), join(runtime, 'dist'), { recursive: true })
  for (const name of ['package.json', 'LICENSE']) copyFileSync(join(source, name), join(runtime, name))
  return target
}
