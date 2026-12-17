import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { AppError, describe } from '../runtime/errors.js'
import type { AppFiles } from '../runtime/files.js'
import { readScript, type ScriptBinding } from '../runtime/scripts.js'

const inputLimit = 128 * 1024
const outputLimit = 1024 * 1024

function python() {
  const configured = process.env.POCKET_PYTHON
  if (configured) {
    if (isAbsolute(configured)) return configured
    throw new AppError('INTERPRETER', 'POCKET_PYTHON must be an absolute executable path.')
  }
  // Resolve from the host PATH, never from an untrusted app working directory.
  const names = process.platform === 'win32' ? ['python.exe'] : ['python3', 'python']
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    for (const name of names) if (existsSync(join(dir, name))) return join(dir, name)
  }
  throw new AppError(
    'INTERPRETER',
    'Python is unavailable. Set POCKET_PYTHON to the installed interpreter.',
  )
}

export function localEnvironment() {
  const env: NodeJS.ProcessEnv = { PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }
  for (const key of [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'HOME',
    'USERPROFILE',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'VIRTUAL_ENV',
  ]) {
    const value = process.env[key]
    if (value) env[key] = value
  }
  return env
}

function encode(names: string[], params: unknown) {
  if (
    !params ||
    typeof params !== 'object' ||
    Array.isArray(params) ||
    Object.keys(params).length !== names.length ||
    names.some(name => !Object.hasOwn(params, name))
  )
    throw new AppError('SCRIPT_PARAMS', 'Expected script parameters {' + names.join(', ') + '}.')
  const input = JSON.stringify(params) + '\n'
  if (Buffer.byteLength(input) > inputLimit)
    throw new AppError('SCRIPT_INPUT', 'Pass asset paths. Script input exceeds 128 KiB.', 413)
  return input
}

function decode(output: Buffer): Record<string, unknown> {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(output))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    /* use one stable diagnostic for invalid UTF-8, JSON and response shape */
  }
  throw new AppError(
    'SCRIPT_OUTPUT',
    'Expected one UTF-8 JSON object on stdout. Write logs to stderr.',
    422,
  )
}

export function prepareScript(app: AppFiles, binding: ScriptBinding, params: unknown) {
  const input = encode(binding.params, params)
  const { path, source, digest } = readScript(app, binding.file)
  const interpreter = binding.file.endsWith('.py') ? python() : process.execPath
  return { file: binding.file, source, digest, interpreter, root: app.root, path, input }
}

// Only the declared entry file goes in argv. Form values are never interpreted
// by a shell. This is a trusted local process, not an OS security sandbox.
export function runScript(job: ReturnType<typeof prepareScript>, signal?: AbortSignal) {
  signal?.throwIfAborted()
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const child = execFile(
      job.interpreter,
      [job.path],
      {
        cwd: job.root,
        env: localEnvironment(),
        shell: false,
        windowsHide: true,
        signal,
        timeout: 30_000,
        killSignal: 'SIGKILL',
        maxBuffer: outputLimit,
        encoding: 'buffer',
      },
      (error, stdout, stderr) => {
        if (signal?.aborted)
          return reject(
            new AppError(
              'SCRIPT_CANCELLED',
              'Script interrupted. Check any file changes before retrying.',
              409,
            ),
          )
        if (error) {
          if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
            return reject(
              new AppError(
                'SCRIPT_LIMIT',
                'Script output exceeded 1 MiB. Return paths instead of file bytes.',
                413,
              ),
            )
          if (error.killed)
            return reject(
              new AppError(
                'SCRIPT_TIMEOUT',
                'Script exceeded 30 seconds. Check files before retrying.',
                408,
              ),
            )
          if (error.code === 'ENOENT' || error.code === 'EACCES')
            return reject(new AppError('INTERPRETER', 'Cannot start the configured interpreter.', 422))
          const message = describe(stderr.toString('utf8').trim())
          return reject(
            new AppError(
              'SCRIPT_FAILED',
              job.file + ' · ' + (message || 'Exited with code ' + error.code),
              422,
            ),
          )
        }
        try {
          resolve(decode(stdout))
        } catch (cause) {
          reject(cause)
        }
      },
    )
    child.stdin!.on('error', (error: NodeJS.ErrnoException) => {
      // An early exit closes stdin before Node observes the exit status.
      if (error.code !== 'EPIPE' && error.code !== 'ECONNRESET') {
        child.kill('SIGKILL')
        reject(error)
      }
    })
    child.stdin!.end(job.input)
  })
}
