import { useContext, useState } from 'react'
import { ui } from './locale.js'
import { defineComponent } from '@openuidev/react-lang'
import { Download as DownloadIcon } from 'lucide-react'
import { z } from 'zod'
import { AssetContext, LocalImage } from './assets.js'
import { optional } from './props.js'

export const Cover = defineComponent({
  name: 'Cover',
  description: 'Panoramic local image with a title, eyebrow, caption and corner label.',
  props: z.object({
    path: z.string(),
    title: z.string(),
    eyebrow: optional,
    caption: optional,
    badge: optional,
  }),
  component: ({ props, bindSource }) => (
    <header {...bindSource?.()} className="pa-cover">
      <LocalImage path={props.path} />
      {props.eyebrow && <span>{props.eyebrow}</span>}
      <h1>{props.title}</h1>
      {props.caption && <p>{props.caption}</p>}
      {props.badge && <b>{props.badge}</b>}
    </header>
  ),
})

export const Video = defineComponent({
  name: 'Video',
  description: 'Play a local MP4 asset with native controls.',
  props: z.object({ path: z.string(), label: optional }),
  component: function LocalVideo({ props, bindSource }) {
    const { url } = useContext(AssetContext)
    const [failed, setFailed] = useState('')
    const src = /\.mp4$/i.test(props.path) ? url(props.path) : ''
    if (!props.path) return null
    if (!src || failed === src)
      return (
        <p role="alert">
          {ui('Cannot play this video here. Try downloading it.', '当前浏览器无法播放，请下载后查看。')}
        </p>
      )
    return (
      <video
        {...bindSource?.()}
        key={src}
        className="pa-video"
        controls
        playsInline
        preload="metadata"
        aria-label={props.label || ui('Video', '视频')}
        src={src}
        onError={() => setFailed(src)}
      />
    )
  },
})

export const Download = defineComponent({
  name: 'Download',
  description: 'Save one existing local asset to the device.',
  props: z.object({ path: z.string(), label: z.string() }),
  component: function DownloadFile({ props, bindSource }) {
    const { url } = useContext(AssetContext)
    const href = url(props.path)
    if (!href) return null
    return (
      <a
        {...bindSource?.()}
        className="pa-button secondary pa-download"
        href={href}
        download={props.path.slice(6)}
      >
        <DownloadIcon aria-hidden />
        {props.label}
      </a>
    )
  },
})
