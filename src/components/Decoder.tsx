import { layerStyle } from "../data/layers"
import { participant, sentence } from "../data/text"
import type { ClusterEvent, DecodedField, FrameLayer } from "../data/types"

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)}s`

export function Frame({ layers }: { layers: FrameLayer[] }) {
  const total = layers.reduce((n, l) => n + l.bytes, 0)
  const outer = layers.filter((l) => !l.inner)
  const inner = layers.filter((l) => l.inner)
  const block = (l: FrameLayer, i: number) => (
    <div key={`${l.name}-${i}`} className="fl" style={{ flexGrow: l.bytes }} title={`${l.name} · ${l.detail} · ${l.bytes} 字节`}>
      <b>{l.name}</b>
      <span>{l.detail}</span>
      <i>{l.bytes} B</i>
    </div>
  )
  return (
    <figure className="frame" aria-label={`数据包，包头共 ${total} 字节`}>
      <div className="frame-row">
        {outer.map(block)}
        {inner.length > 0 && (
          <div className="frame-inner" style={{ flexGrow: inner.reduce((n, l) => n + l.bytes, 0) }}>
            <em>原始数据包</em>
            <div className="frame-row">{inner.map(block)}</div>
          </div>
        )}
      </div>
      <figcaption>{inner.length ? `原始数据包外增加了 ${outer.reduce((n, l) => n + l.bytes, 0)} 字节的包头` : `包头共 ${total} 字节`}</figcaption>
    </figure>
  )
}

export function Fields({ fields }: { fields: DecodedField[] }) {
  return (
    <dl>
      {fields.map((f) => (
        <div key={f.key} className="kv" data-changed={f.changed || undefined}>
          <dt>{f.key}</dt>
          <dd>
            {f.value}
            {f.changed && <em>已更改</em>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Decoder({ event, index }: { event: ClusterEvent; index: number }) {
  return (
    <div className="decoder" aria-label="事件解析">
      <div className="dh">
        <span className="badge" style={layerStyle(event)}>{index + 1}</span>
        <div>
          <b>{sentence(event.title)}</b>
          <small>{participant(event.src)} → {participant(event.dst)} · {seconds(event.at)}</small>
        </div>
      </div>
      {event.frame && <Frame layers={event.frame} />}
      {event.decoded.map((section) => (
        <details key={section.title} open>
          <summary>{sentence(section.title)}</summary>
          <Fields fields={section.fields} />
        </details>
      ))}
      {event.note && <p className="note">{event.note}</p>}
    </div>
  )
}
