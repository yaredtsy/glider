import { useHud } from '../game/store'

const box: React.CSSProperties = {
  position: 'fixed',
  font: '12px/1.5 ui-monospace, Menlo, monospace',
  color: '#fff',
  textShadow: '0 1px 3px rgba(0,0,0,.7)',
  pointerEvents: 'none',
  userSelect: 'none',
}

export function Hud() {
  const fps = useHud((s) => s.fps)
  const t = useHud((s) => s.simTime)
  const sea = useHud((s) => s.seaState)
  const paused = useHud((s) => s.paused)
  return (
    <>
      <div style={{ ...box, top: 10, left: 12 }}>
        {fps} fps · t {t.toFixed(1)} s · sea {sea.toFixed(2)}
        {paused ? ' · PAUSED' : ''}
      </div>
      <div style={{ ...box, bottom: 10, left: 12, opacity: 0.85 }}>
        Drag: orbit · Wheel: zoom · R reset · P pause · ` debug
      </div>
    </>
  )
}
