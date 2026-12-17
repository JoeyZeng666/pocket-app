import { ui } from './locale.js'
import { createContext, useContext, useRef, useState } from 'react'
import { Download, FileText, ImageOff, LoaderCircle, UploadCloud, X } from 'lucide-react'

export const AssetContext = createContext<{
  uploading?: boolean
  upload(file: File): Promise<string>
  url(path: string): string
}>({
  async upload() {
    throw new Error(ui('Uploads are unavailable.', '暂时无法上传。'))
  },
  url: () => '',
})

/** Decorative, non-interactive image for labeled covers and selection buttons. */
export function LocalImage({ path }: { path?: string | null }) {
  const { url } = useContext(AssetContext)
  const [failed, setFailed] = useState('')
  const src = path && /\.(png|jpe?g|webp|gif)$/i.test(path) ? url(path) : ''
  return src && failed !== src ? (
    <img key={src} src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
  ) : (
    <ImageOff aria-hidden />
  )
}

export function Asset({ path, alt = ui('Attachment', '附件') }: { path: string; alt?: string }) {
  const { url } = useContext(AssetContext)
  const dialog = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState('')
  if (!path) return null
  const src = url(path)
  if (!src || failed === src)
    return (
      <span className="pa-thumb" role="img" aria-label={ui('Unavailable', '不可用')}>
        <ImageOff />
      </span>
    )
  if (!/\.(png|jpe?g|webp|gif)$/i.test(path)) {
    return (
      <a
        className="pa-thumb"
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={ui('Open ', '打开 ') + alt}
      >
        <FileText />
      </a>
    )
  }
  return (
    <>
      <button
        type="button"
        className="pa-thumb"
        onClick={() => dialog.current?.showModal()}
        aria-label={ui('Preview ', '预览 ') + alt}
      >
        <img loading="lazy" src={src} alt={alt} onError={() => setFailed(src)} />
      </button>
      <dialog
        className="pa-lightbox"
        ref={dialog}
        aria-label={alt}
        onClick={() => dialog.current?.close()}
        onKeyDown={event => {
          if (event.key === 'Escape') event.currentTarget.close()
        }}
      >
        <button type="button" aria-label={ui('Close preview', '关闭预览')}>
          <X />
        </button>
        <a
          href={src}
          download={path.slice(6)}
          aria-label={ui('Download image', '下载图片')}
          onClick={event => event.stopPropagation()}
        >
          <Download />
        </a>
        <img src={src} alt={alt} />
      </dialog>
    </>
  )
}

export function Uploader({
  label,
  value,
  setValue,
  photosOnly,
}: {
  label: string
  value: string
  setValue: (path: string) => void
  photosOnly: boolean
}) {
  const { upload } = useContext(AssetContext)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function pick(file: File) {
    if (photosOnly && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setError(ui('Choose a JPEG, PNG or WebP image.', '请选择 JPG、PNG 或 WebP 照片。'))
      return
    }
    setError('')
    setBusy(true)
    try {
      setValue(await upload(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : ui('Upload failed. Try again.', '上传失败，请重试。'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="pa-field">
      <span>{label}</span>
      <div className="pa-attachment">
        {value && <Asset path={value} alt={label} />}
        <label className="pa-upload" aria-busy={busy}>
          {busy ? <LoaderCircle className="pa-spinner" /> : <UploadCloud />}
          {busy
            ? ui('Uploading…', '正在上传…')
            : value
              ? ui('Replace file', '替换文件')
              : ui('Choose file', '选择文件')}
          <input
            type="file"
            aria-label={label}
            disabled={busy}
            accept={photosOnly ? '.jpg,.jpeg,.png,.webp' : '.jpg,.jpeg,.png,.gif,.webp,.mp4,.pdf,.txt'}
            onChange={event => {
              const input = event.currentTarget
              const file = input.files?.[0]
              input.value = ''
              if (file) void pick(file)
            }}
          />
        </label>
        {value && (
          <button
            className="pa-button ghost"
            type="button"
            disabled={busy}
            aria-label={ui('Remove ', '移除 ') + label}
            onClick={() => {
              setValue('')
              setError('')
            }}
          >
            <X />
          </button>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
    </div>
  )
}
