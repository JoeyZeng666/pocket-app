import { randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  copyFileSync,
  constants,
  openSync,
  fsyncSync,
  closeSync,
  chmodSync,
} from 'node:fs'
import { open } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { AppError } from './errors.js'
import { appFiles, verifyPath } from './files.js'
import { historyDir } from './history.js'

export const maxAssetSize = 12 * 1024 * 1024
const videoType = 'video/mp4'
const maxVideoSize = 256 * 1024 * 1024
const mime = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: videoType,
  pdf: 'application/pdf',
  txt: 'text/plain',
}
type Extension = keyof typeof mime

function typeOf(name: string): Extension {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (
    !/^[\p{L}\p{N}_-][\p{L}\p{N} _.-]{0,159}\.[a-z0-9]+$/iu.test(name) ||
    !Object.hasOwn(mime, ext) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)
  ) {
    throw new AppError('BAD_ASSET', 'Choose a PNG, JPG, WebP, GIF, MP4, PDF or TXT file.')
  }
  return ext as Extension
}

function info(dir: string, name: string) {
  const type = mime[typeOf(name)]
  verifyPath(dir, true)
  const file = join(dir, name)
  const { size, mtimeMs } = verifyPath(file)
  if (size > (type === videoType ? maxVideoSize : maxAssetSize))
    throw new AppError('FILE_LIMIT', 'Asset exceeds the file size limit.', 413)
  return { path: 'asset/' + name, type, size, updated: mtimeMs }
}

function checkBytes(type: string, bytes: Buffer, limit = maxAssetSize) {
  if (!bytes.length || bytes.length > limit)
    throw new AppError('FILE_LIMIT', 'Choose a non-empty file of at most 12 MiB.', 413)
  const valid = {
    'image/png': () => bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': () => bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/webp': () =>
      bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
    'image/gif': () => /^GIF8[79]a/.test(bytes.toString('ascii', 0, 6)),
    [videoType]: () =>
      bytes.length >= 16 && bytes.toString('latin1', 4, 8) === 'ftyp' && bytes.readUInt32BE(0) >= 16,
    'application/pdf': () => bytes.toString('ascii', 0, 5) === '%PDF-',
    'text/plain': () => !bytes.includes(0) && Buffer.from(bytes.toString('utf8')).equals(bytes),
  }
  if (!valid[type as keyof typeof valid]?.())
    throw new AppError('BAD_CONTENT', 'File contents do not match the extension.')
}

export function saveAsset(dir: string, fileName: string, bytes: Buffer) {
  const ext = typeOf('upload.' + fileName.split('.').at(-1))
  checkBytes(mime[ext], bytes)
  verifyPath(dir, true)
  const name = randomUUID() + '.' + ext
  writeFileSync(join(dir, name), bytes, { flag: 'wx', mode: 0o600 })
  return info(dir, name)
}
export function readAsset(dir: string, name: string) {
  const meta = info(dir, name)
  const bytes = readFileSync(join(dir, name))
  checkBytes(meta.type, bytes, meta.type === videoType ? maxVideoSize : maxAssetSize)
  return { ...meta, bytes }
}
export async function openVideo(dir: string, name: string) {
  const meta = info(dir, name)
  if (meta.type !== videoType) throw new AppError('BAD_ASSET', 'Expected an MP4 asset.')
  const file = await open(join(dir, name), 'r')
  try {
    const actual = await file.stat()
    const current = verifyPath(join(dir, name))
    if (actual.ino !== current.ino || actual.dev !== current.dev || actual.size !== meta.size)
      throw new AppError('BAD_ASSET', 'Video changed. Reload the page.')
    const bytes = Buffer.alloc(16)
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
    checkBytes(meta.type, bytes.subarray(0, bytesRead))
    return { ...meta, file }
  } catch (error) {
    await file.close()
    throw error
  }
}
export function removeAsset(dir: string, name: string) {
  info(dir, name)
  const bin = join(historyDir(appFiles(dirname(dir))), 'removed', Date.now() + '-' + randomUUID())
  mkdirSync(bin, { recursive: true, mode: 0o700 })
  const backup = join(bin, name)
  copyFileSync(join(dir, name), backup, constants.COPYFILE_EXCL)
  chmodSync(backup, 0o600)
  const fd = openSync(backup, 'r+')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  unlinkSync(join(dir, name))
  return bin
}
export function listAssets(dir: string) {
  verifyPath(dir, true)
  return readdirSync(dir)
    .flatMap(name => {
      if (name.startsWith('.') || !lstatSync(join(dir, name), { throwIfNoEntry: false })?.isFile())
        return []
      try {
        return [info(dir, name)]
      } catch {
        return []
      }
    })
    .sort((a, b) => b.updated - a.updated)
}
