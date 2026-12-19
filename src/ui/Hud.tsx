import type { CSSProperties } from 'react'
import { useHud } from '../game/store'

const FONT = '"Avenir Next Condensed", "DIN Condensed", "Bahnschrift", "Barlow Condensed", "Segoe UI", system-ui, sans-serif'

const base: CSSProperties = {
  position: 'fixed',
  fontFamily: FONT,
  color: '#eaf4fb',
  pointerEvents: 'none',
  userSelect: 'none',
  fontVariantNumeric: 'tabular-nums',
}

const panel: CSSProperties = {
  background: 'linear-gradient(180deg, rgba(12,22,32,.72), rgba(8,15,24,.82))',
  border: '1px solid rgba(160,205,235,.18)',
  borderRadius: 14,
  boxShadow: '0 8px 30px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.06)',
  backdropFilter: 'blur(6px)',
}

const label: CSSProperties = { fontSize: 11, letterSpacing: '.16em', textTransform: 'uppercase', color: '#7fa6c0' }

function Bar({ value }: { value: number }) {
  // centered bar: forward fills right, reverse fills left
  const v = Math.max(-1, Math.min(1, value))
  const rev = v < 0
  return (
    <div style={{ position: 'relative', width: 150, height: 8, borderRadius: 4, background: 'rgba(255,255,255,.1)', overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: rev ? `${50 + v * 50}%` : '50%',
          width: `${Math.abs(v) * 50}%`,
          background: rev ? '#ffb347' : 'linear-gradient(90deg,#34d1c8,#6bf0a8)',
        }}
      />
      <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,.45)' }} />
    </div>
  )
}

function SteerIndicator({ value }: { value: number }) {
  const v = Math.max(-1, Math.min(1, value))
  return (
    <div style={{ position: 'relative', width: 150, height: 8, borderRadius: 4, background: 'rgba(255,255,255,.1)' }}>
      <div style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'rgba(255,255,255,.35)' }} />
      <div
        style={{
          position: 'absolute',
          top: -3,
          width: 14,
          height: 14,
          borderRadius: 7,
          left: `calc(${50 + v * 50}% - 7px)`,
          background: '#e8f3fb',
          boxShadow: '0 0 8px rgba(120,200,255,.6)',
        }}
      />
    </div>
  )
}

export function Hud() {
  const fps = useHud((s) => s.fps)
  const t = useHud((s) => s.simTime)
  const sea = useHud((s) => s.seaState)
  const paused = useHud((s) => s.paused)
  const kmh = useHud((s) => s.speedKmh)
  const throttle = useHud((s) => s.throttle)
  const steer = useHud((s) => s.steer)
  const planing = useHud((s) => s.planing)
  const wingFold = useHud((s) => s.wingFold)
  const wings = wingFold < 0.02 ? 'PACKED' : wingFold > 0.98 ? 'OPEN' : `${Math.round(wingFold * 100)}%`
  return (
    <>
      <div style={{ ...base, top: 10, left: 14, fontSize: 12, letterSpacing: '.06em', color: '#cfe3f1', opacity: 0.75, textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
        {fps} FPS · T {t.toFixed(1)} S · SEA {sea.toFixed(2)}
        {paused ? ' · PAUSED' : ''}
      </div>

      <div style={{ ...base, ...panel, bottom: 22, left: '50%', transform: 'translateX(-50%)', padding: '12px 22px 14px', display: 'flex', gap: 26, alignItems: 'center' }}>
        <div style={{ textAlign: 'center', minWidth: 120 }}>
          <div style={{ fontSize: 64, lineHeight: 0.95, fontWeight: 600, letterSpacing: '-.01em' }}>{kmh}</div>
          <div style={label}>km/h</div>
        </div>
        <div style={{ display: 'grid', gap: 9 }}>
          <div>
            <div style={{ ...label, marginBottom: 4 }}>Throttle</div>
            <Bar value={throttle} />
          </div>
          <div>
            <div style={{ ...label, marginBottom: 4 }}>Steer</div>
            <SteerIndicator value={steer} />
          </div>
        </div>
        <div
          style={{
            ...label,
            padding: '6px 12px',
            borderRadius: 999,
            border: `1px solid ${planing ? 'rgba(107,240,168,.7)' : 'rgba(255,255,255,.12)'}`,
            color: planing ? '#6bf0a8' : '#5d7a8e',
            background: planing ? 'rgba(52,209,200,.14)' : 'transparent',
            transition: 'all .2s',
          }}
        >
          Planing
        </div>
        <div
          style={{
            ...label,
            padding: '6px 12px',
            borderRadius: 999,
            border: `1px solid ${wingFold > 0.98 ? 'rgba(51,214,255,.7)' : 'rgba(255,255,255,.12)'}`,
            color: wingFold > 0.98 ? '#33d6ff' : wingFold > 0.02 ? '#cfe3f1' : '#5d7a8e',
            transition: 'all .2s',
          }}
        >
          Wings: {wings}
        </div>
      </div>

      <div style={{ ...base, bottom: 10, left: 14, fontSize: 12, letterSpacing: '.05em', color: '#cfe3f1', opacity: 0.7, textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
        W/S throttle · A/D steer · G wings · H pose (preview) · C camera · R reset · P pause · ` debug
      </div>
    </>
  )
}
