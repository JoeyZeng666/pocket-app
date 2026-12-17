import { fork } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, lstatSync, mkdirSync, realpathSync, unlinkSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { hash, verifyPath } from '../runtime/files.js'
import { check, validated } from '../runtime/check.js'
import { home } from '../runtime/history.js'
import { AppError, describe } from '../runtime/errors.js'
import { localEnvironment } from '../runner/local.js'
import { startServer } from '../server/index.js'

type Command = 'start' | 'status' | 'stop'

// One local control pipe per app. No PID files, browser management endpoints
// or service metadata in the portable app folder.
function endpoint(dir: string) {
  const key = hash(home() + '\0' + dir).slice(0, 40)
  if (process.platform === 'win32') return '\\\\.\\pipe\\pocket-app-' + key
  // Keep even deeply nested app paths below the Unix socket length limit.
  const uid = process.getuid!()
  const root = '/tmp/pocket-app-' + uid
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const folder = verifyPath(root, true)
  if (folder.uid !== uid || (folder.mode & 0o077) !== 0)
    throw new AppError('UNSAFE_PATH', 'The service socket directory must be private.')
  return join(root, key + '.sock')
}

async function request(path: string, stop = false): Promise<number> {
  const socket = connect(path)
  socket.setTimeout(5000, () => socket.destroy(new Error('Local service did not respond.')))
  try {
    await once(socket, 'connect')
    socket.write(stop ? 'x' : '?')
    let reply = ''
    for await (const chunk of socket) {
      reply += chunk
      if (reply.length > 5) break
    }
    if (!/^\d{1,5}$/.test(reply) || +reply > 65535)
      throw new AppError('BAD_REPLY', 'Invalid response from the local service.')
    return +reply
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ECONNREFUSED') return 0
    throw error
  } finally {
    socket.destroy()
  }
}

async function launch(dir: string, port: number) {
  const child = fork(new URL(import.meta.url), [dir, String(port)], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    execArgv: [],
    cwd: homedir(),
    env: { ...localEnvironment(), POCKET_APP_HOME: home(), POCKET_PYTHON: process.env.POCKET_PYTHON },
  })
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('Timed out starting the local service.'))
      }, 15000)
      child.once('error', reject)
      child.once('exit', () => reject(new Error('Local service exited during startup.')))
      child.once('message', (message: { error?: string }) => {
        clearTimeout(timer)
        if (message.error) reject(new AppError('SERVICE_START', message.error))
        else resolve()
      })
      timer.unref()
    })
  } finally {
    if (child.connected) child.disconnect()
    child.unref()
  }
}

export async function service(command: Command, target: string, port = 0) {
  const dir = existsSync(target) ? realpathSync(target) : resolve(target)
  const path = endpoint(dir)
  if (command === 'start') validated(check(target))
  let active = await request(path, command === 'stop')
  if (command === 'start') {
    if (!active) {
      await launch(dir, port)
      active = await request(path)
      if (!active) throw new AppError('SERVICE_START', 'The local service did not stay running.')
    }
    if (port && port !== active)
      throw new AppError(
        'PORT_CONFLICT',
        'Already running on port ' + active + '. Stop it before changing ports.',
      )
  }
  return { ok: true, dir, running: !!active, url: active ? 'http://127.0.0.1:' + active + '/' : undefined }
}

async function serve(dir: string, port: number) {
  const path = endpoint(dir)
  const running = await startServer({ dir, port })
  let closing: Promise<void> | undefined
  function stop() {
    if (!closing) {
      control.close()
      closing = running.close()
    }
    return closing
  }
  const control = createServer(socket => {
    socket.on('error', () => socket.destroy())
    socket.setTimeout(5000, () => socket.destroy())
    socket.once('data', command => {
      if (command.toString() === 'x') void stop().then(() => socket.end('0'))
      else socket.end(new URL(running.url).port)
    })
  })
  try {
    // Remove a socket left by a crashed process only in our private directory.
    if (
      process.platform !== 'win32' &&
      lstatSync(path, { throwIfNoEntry: false })?.isSocket() &&
      !(await request(path))
    )
      unlinkSync(path)
    control.listen(path)
    await once(control, 'listening')
  } catch (error) {
    await running.close()
    // Another simultaneous start may have won the exclusive bind.
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE' && (await request(path))) return
    throw error
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop)
}

if (import.meta.main && process.send) {
  serve(process.argv[2]!, Number(process.argv[3])).then(
    () => process.send?.({}),
    error => process.send?.({ error: describe(error) }),
  )
}
