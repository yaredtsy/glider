import type { CSSProperties } from 'react'
import { config } from '../game/config'
import { switchMap } from '../game/maps'
import { fmtTime } from '../game/bestTimes'
import { useGame, useHud } from '../game/store'
import { MAP_IDS, MAPS } from '../sim/maps'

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

/** Speed bar with a needle: fills with the boat speed (0..maxKmh), ticks every 20 km/h, the speed-line threshold marked. */
function SpeedBar({ kmh, maxKmh, lineKmh }: { kmh: number; maxKmh: number; lineKmh: number }) {
  const f = Math.max(0, Math.min(1.05, kmh / maxKmh))
  const color = f > 0.85 ? 'linear-gradient(90deg,#34d1c8,#ffb347,#ff5a4a)' : 'linear-gradient(90deg,#34d1c8,#6bf0a8)'
  return (
    <div style={{ position: 'relative', width: 150, height: 14 }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 4, height: 6, borderRadius: 3, background: 'rgba(255,255,255,.1)', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${Math.min(1, f) * 100}%`, background: color, transition: 'width .12s linear' }} />
      </div>
      {Array.from({ length: Math.floor(maxKmh / 20) + 1 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', top: 2, height: i % 2 === 0 ? 10 : 6, marginTop: i % 2 === 0 ? 0 : 2, left: `${((i * 20) / maxKmh) * 100}%`, width: 1, background: 'rgba(255,255,255,.28)' }} />
      ))}
      <div style={{ position: 'absolute', top: -1, height: 16, width: 1, left: `${(lineKmh / maxKmh) * 100}%`, background: 'rgba(51,214,255,.7)' }} />
      <div
        style={{
          position: 'absolute',
          top: -2,
          width: 3,
          height: 18,
          borderRadius: 2,
          left: `calc(${Math.min(1, f) * 100}% - 1.5px)`,
          background: '#ffffff',
          boxShadow: '0 0 8px rgba(120,220,255,.9)',
          transition: 'left .12s linear',
        }}
      />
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

function TensionBar({ value, max }: { value: number; max: number }) {
  const f = Math.max(0, Math.min(1, value / max))
  const color = f > 0.85 ? '#ff5a4a' : f > 0.6 ? '#ffb347' : '#6bf0a8'
  return (
    <div style={{ position: 'relative', width: 190, height: 9, borderRadius: 5, background: 'rgba(255,255,255,.1)', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${f * 100}%`, background: color, transition: 'background .15s' }} />
      {[0.6, 0.85].map((m) => (
        <div key={m} style={{ position: 'absolute', top: 0, bottom: 0, left: `${m * 100}%`, width: 1, background: 'rgba(255,255,255,.4)' }} />
      ))}
    </div>
  )
}

function Towline() {
  const mode = useHud((s) => s.towMode)
  const L = useHud((s) => s.ropeLength)
  const target = useHud((s) => s.ropeTarget)
  const reel = useHud((s) => s.reelState)
  const tension = useHud((s) => s.tension)
  const maxT = useHud((s) => s.maxTension)
  const kite = mode !== 'docked'
  const f = tension / maxT
  const warn = f > 0.85
  const reelColor = reel === 'OUT' ? '#33d6ff' : reel === 'IN' ? '#ffb347' : '#5d7a8e'
  return (
    <div style={{ ...base, ...panel, top: 14, right: 14, padding: '10px 16px 12px', minWidth: 214, display: 'grid', gap: 7 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div style={label}>Towline</div>
        <div style={{ ...label, color: kite ? '#ffb347' : '#5d7a8e' }}>{mode === 'glider' ? 'Flight' : mode === 'kite' ? 'Kite test' : 'Docked'}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1 }}>
          {L.toFixed(1)}
          <span style={{ fontSize: 13, color: '#7fa6c0', fontWeight: 400 }}>{kite ? ` / ${target.toFixed(0)} m` : ' m'}</span>
        </div>
        <div style={{ ...label, color: kite ? reelColor : '#5d7a8e' }}>{kite ? `Winch ${reel}` : 'Winch locked'}</div>
      </div>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={label}>Tension</div>
          <div style={{ fontSize: 13, color: warn ? '#ff5a4a' : '#eaf4fb' }}>
            {(tension / 1000).toFixed(2)} <span style={{ color: '#7fa6c0' }}>/ {(maxT / 1000).toFixed(0)} kN</span>
          </div>
        </div>
        <TensionBar value={tension} max={maxT} />
        {warn && <div style={{ ...label, color: '#ff5a4a', marginTop: 5, letterSpacing: '.2em' }}>Overload</div>}
      </div>
    </div>
  )
}

function KeyCap({ k, active, color }: { k: string; active: boolean; color: string }) {
  return (
    <div
      style={{
        width: 30,
        height: 30,
        borderRadius: 7,
        display: 'grid',
        placeItems: 'center',
        fontSize: 16,
        fontWeight: 700,
        color: active ? '#06121c' : '#eaf4fb',
        background: active ? color : 'rgba(255,255,255,.08)',
        border: `1px solid ${active ? color : 'rgba(160,205,235,.3)'}`,
        boxShadow: active ? `0 0 14px ${color}` : 'inset 0 -2px 0 rgba(0,0,0,.35)',
        transform: active ? 'translateY(1px)' : 'none',
        transition: 'all .08s',
      }}
    >
      {k}
    </div>
  )
}

/** Q / E rope helper while towed: key caps (lit while held), OUT / IN, and a vertical rope-length bar. Fades to subtle after a few uses. */
function RopeHelper() {
  const state = useHud((s) => s.gameState)
  const L = useHud((s) => s.ropeLength)
  const maxL = useHud((s) => s.ropeMax)
  const key = useHud((s) => s.winchKey)
  const uses = useGame((s) => s.winchUses)
  if (state !== 'TOWED' && state !== 'LAUNCHING') return null
  const f = Math.max(0, Math.min(1, L / maxL))
  const out = key > 0
  const inn = key < 0
  const subtle = uses >= 4 && key === 0
  return (
    <div style={{ ...base, ...panel, top: 186, right: 14, padding: '10px 14px', display: 'flex', gap: 14, alignItems: 'center', opacity: subtle ? 0.45 : 1, transition: 'opacity .6s' }}>
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <KeyCap k="Q" active={out} color="#33d6ff" />
          <div style={{ ...label, color: out ? '#33d6ff' : '#7fa6c0' }}>{out ? 'Out' : 'Let out rope'}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <KeyCap k="E" active={inn} color="#ffb347" />
          <div style={{ ...label, color: inn ? '#ffb347' : '#7fa6c0' }}>{inn ? 'In' : 'Reel in'}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <div style={{ position: 'relative', width: 10, height: 64, borderRadius: 5, background: 'rgba(255,255,255,.1)', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${f * 100}%`, background: out ? '#33d6ff' : inn ? '#ffb347' : '#6bf0a8', transition: 'height .1s linear' }} />
        </div>
        <div style={{ fontSize: 11, color: '#7fa6c0' }}>{Math.round(L)} m</div>
      </div>
    </div>
  )
}

/** Variometer: a centered vertical bar, climb up (green), sink down (orange), +-8 m/s full scale. */
function Vario({ value }: { value: number }) {
  const f = Math.max(-1, Math.min(1, value / 8))
  return (
    <div style={{ position: 'relative', width: 10, height: 74, borderRadius: 5, background: 'rgba(255,255,255,.1)', overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: f > 0 ? `${50 - f * 50}%` : '50%',
          height: `${Math.abs(f) * 50}%`,
          background: f > 0 ? '#6bf0a8' : '#ffb347',
        }}
      />
      <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,.55)' }} />
    </div>
  )
}

function Flight() {
  const flying = useHud((s) => s.flying)
  const alt = useHud((s) => s.flightAlt)
  const spd = useHud((s) => s.flightSpeedKmh)
  const vsi = useHud((s) => s.vsi)
  const warn = useHud((s) => s.stallWarn)
  const stalled = useHud((s) => s.stalled)
  const lowSpeed = useHud((s) => s.lowSpeed)
  if (!flying) return null
  const big: CSSProperties = { fontSize: 26, fontWeight: 600, lineHeight: 1 }
  const unit: CSSProperties = { fontSize: 12, color: '#7fa6c0', fontWeight: 400 }
  return (
    <div style={{ ...base, ...panel, top: 14, left: '50%', transform: 'translateX(-50%)', marginTop: 56, padding: '10px 18px', display: 'flex', gap: 20, alignItems: 'center' }}>
      <div>
        <div style={label}>Altitude</div>
        <div style={big}>
          {alt.toFixed(1)} <span style={unit}>m</span>
        </div>
      </div>
      <div>
        <div style={label}>Airspeed</div>
        <div style={big}>
          {spd} <span style={unit}>km/h</span>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Vario value={vsi} />
        <div>
          <div style={label}>Vario</div>
          <div style={{ ...big, fontSize: 20, color: vsi >= 0 ? '#6bf0a8' : '#ffb347' }}>
            {vsi >= 0 ? '+' : ''}
            {vsi.toFixed(1)} <span style={unit}>m/s</span>
          </div>
        </div>
      </div>
      <div
        style={{
          ...label,
          padding: '6px 12px',
          borderRadius: 999,
          border: `1px solid ${stalled ? 'rgba(255,90,74,.9)' : warn ? 'rgba(255,179,71,.9)' : 'rgba(255,255,255,.12)'}`,
          color: stalled ? '#ff5a4a' : warn ? '#ffb347' : '#5d7a8e',
          background: stalled ? 'rgba(255,90,74,.16)' : 'transparent',
        }}
      >
        {stalled ? 'Stall' : warn ? 'Stall warning' : 'Stall'}
      </div>
      {lowSpeed && (
        <div
          style={{
            ...label,
            padding: '6px 12px',
            borderRadius: 999,
            border: '1px solid rgba(255,179,71,.9)',
            color: '#ffb347',
            background: 'rgba(255,179,71,.14)',
            letterSpacing: '.2em',
          }}
        >
          Low speed: hold Right Shift
        </div>
      )}
    </div>
  )
}

/** Flashing low-speed warning (before the glider sinks) and the SPLASHDOWN banner (floating on the water), centre of the screen. */
function SpeedWarning() {
  const lowTow = useHud((s) => s.lowTow)
  const splash = useHud((s) => s.splashdown)
  const state = useHud((s) => s.gameState)
  if (state !== 'TOWED' || (!lowTow && !splash)) return null
  const color = splash ? '#33d6ff' : '#ff5a4a'
  return (
    <div style={{ ...base, top: '30%', left: '50%', transform: 'translateX(-50%)', textAlign: 'center', textShadow: '0 2px 12px rgba(0,0,0,.6)' }}>
      <style>{'@keyframes towlineFlash{0%,100%{opacity:1}50%{opacity:.18}}'}</style>
      <div
        style={{
          fontSize: 44,
          fontWeight: 800,
          letterSpacing: '.16em',
          color,
          padding: '10px 26px',
          borderRadius: 14,
          border: `2px solid ${color}`,
          background: splash ? 'rgba(20,70,95,.55)' : 'rgba(90,15,10,.55)',
          animation: splash ? 'none' : 'towlineFlash .55s steps(1) infinite',
        }}
      >
        {splash ? 'SPLASHDOWN' : 'SPEED UP — HOLD RIGHT SHIFT'}
      </div>
      {splash && <div style={{ ...label, fontSize: 16, color: '#eaf4fb', marginTop: 8, letterSpacing: '.22em' }}>Hold Right Shift to take off</div>}
    </div>
  )
}

/** Map picker, top left under the FPS line (the M key cycles). Changing the map resets the run. */
function MapPicker() {
  const mapId = useGame((s) => s.mapId)
  return (
    <div style={{ ...base, top: 30, left: 14, display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start', pointerEvents: 'auto' }}>
      {MAP_IDS.map((id) => (
        <button
          key={id}
          title={MAPS[id].name}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => switchMap(id)}
          style={{
            ...label,
            fontFamily: FONT,
            cursor: 'pointer',
            padding: '1px 7px',
            fontSize: 9,
            letterSpacing: '.1em',
            borderRadius: 999,
            border: `1px solid ${id === mapId ? 'rgba(51,214,255,.8)' : 'rgba(255,255,255,.16)'}`,
            color: id === mapId ? '#33d6ff' : '#9bbbd0',
            background: id === mapId ? 'rgba(51,214,255,.14)' : 'rgba(8,15,24,.55)',
          }}
        >
          {id}
        </button>
      ))}
      <span style={{ ...label, fontSize: 10, opacity: 0.6 }}>M</span>
    </div>
  )
}

/** Gate counter, run timer and the finish line, top centre under the banner (only on maps with gates). */
function GateHud() {
  const total = useHud((s) => s.gateTotal)
  const passed = useHud((s) => s.gatePassed)
  const time = useHud((s) => s.gateTime)
  const done = useHud((s) => s.gateFinished)
  const best = useHud((s) => s.gateBest)
  const missed = useHud((s) => s.gateMissed)
  const next = useHud((s) => s.gateNext)
  const nextDist = useHud((s) => s.gateNextDist)
  if (total === 0) return null
  return (
    <div style={{ ...base, top: 130, left: '50%', transform: 'translateX(-50%)', textAlign: 'center', textShadow: '0 2px 10px rgba(0,0,0,.55)' }}>
      {done ? (
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '.1em', color: '#ffd26a' }}>
          FINISHED {fmtTime(time)}
          {missed > 0 && <span style={{ fontSize: 15, fontWeight: 500, color: '#ff8a7a' }}> ({missed} missed, +{missed * config.gates.missPenalty} s)</span>}
          {best > 0 && <span style={{ fontSize: 15, fontWeight: 500, color: '#cfe3f1' }}> (best {fmtTime(best)})</span>}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'baseline', justifyContent: 'center' }}>
          <span style={{ fontSize: 20, fontWeight: 600, letterSpacing: '.08em', color: '#ffb12e' }}>Gates {passed}/{total}</span>
          <span style={{ fontSize: 20, fontWeight: 600, color: '#ffffff' }}>{fmtTime(time)}</span>
          {best > 0 && <span style={{ fontSize: 12, color: '#9bbbd0' }}>best {fmtTime(best)}</span>}
          {missed > 0 && <span style={{ fontSize: 14, fontWeight: 600, color: '#ff8a7a' }}>{missed} missed</span>}
        </div>
      )}
      {!done && next && (
        <div style={{ marginTop: 2, fontSize: 17, fontWeight: 700, letterSpacing: '.1em', color: '#ffe3a1' }}>
          NEXT: {next} <span style={{ fontSize: 13, fontWeight: 500, color: '#cfe3f1' }}>{nextDist} m</span>
        </div>
      )}
    </div>
  )
}

/** Target counter + score, top centre under the gate counter (at the same height when the map has no gates). */
function TargetHud() {
  const airDown = useHud((s) => s.tgtAirDown)
  const airTotal = useHud((s) => s.tgtAirTotal)
  const waterDown = useHud((s) => s.tgtWaterDown)
  const waterTotal = useHud((s) => s.tgtWaterTotal)
  const score = useHud((s) => s.tgtScore)
  const hasGates = useHud((s) => s.gateTotal > 0)
  if (airTotal + waterTotal === 0) return null
  const done = airDown + waterDown >= airTotal + waterTotal
  const top = hasGates ? 208 : 152
  return (
    <div style={{ ...base, top, left: '50%', transform: 'translateX(-50%)', textAlign: 'center', whiteSpace: 'nowrap', textShadow: '0 1px 4px rgba(0,0,0,.9), 0 2px 12px rgba(0,0,0,.7)', background: 'rgba(8,15,24,.38)', borderRadius: 10, padding: '3px 12px' }}>
      {done ? (
        <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '.12em', color: '#6bf0a8' }}>ALL TARGETS DOWN <span style={{ color: '#ffd26a' }}>{score}</span></div>
      ) : (
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', justifyContent: 'center', fontSize: 'clamp(11px, 1.6vw, 14px)', fontWeight: 600, letterSpacing: '.06em' }}>
          <span style={{ color: '#ff6a5a' }}>TARGETS</span>
          <span style={{ color: '#ffffff' }}>above {airDown}/{airTotal}</span>
          <span style={{ color: '#7fe0ff' }}>under {waterDown}/{waterTotal}</span>
          <span style={{ color: '#ffd26a' }}>{score}</span>
        </div>
      )}
    </div>
  )
}

/** why the run ended (glider.crashReason) */
const CRASH_TEXT: Record<string, string> = {
  obstacle: 'Hit an obstacle',
  impact: 'Hit the water too hard with open wings',
  tumble: 'Nose went into the water with open wings',
  wing: 'A wingtip caught the water',
}

/** State banner + the context prompt, top centre. */
function Banner() {
  const state = useHud((s) => s.gameState)
  const prompt = useHud((s) => s.prompt)
  const crashReason = useHud((s) => s.crashReason)
  const crashed = state === 'CRASHED'
  const text = crashed ? 'WIPEOUT' : prompt
  return (
    <div style={{ ...base, top: 14, left: '50%', transform: 'translateX(-50%)', textAlign: 'center', textShadow: '0 2px 10px rgba(0,0,0,.55)' }}>
      <div style={{ ...label, fontSize: 11, color: '#bcd9ea', opacity: 0.8 }}>{state}</div>
      {text && (
        <div
          style={{
            marginTop: 4,
            fontSize: crashed ? 46 : 26,
            fontWeight: 700,
            letterSpacing: crashed ? '.18em' : '.12em',
            color: crashed ? '#ff5a4a' : '#ffffff',
          }}
        >
          {text}
        </div>
      )}
      {crashed && CRASH_TEXT[crashReason] && <div style={{ marginTop: 6, fontSize: 22, fontWeight: 600, letterSpacing: '.14em', color: '#ffd9d3' }}>{CRASH_TEXT[crashReason]}</div>}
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
  const boatDepth = useHud((s) => s.boatDepth)
  const ballastPct = useHud((s) => s.ballastPct)
  const wingFold = useHud((s) => s.wingFold)
  const wings = wingFold < 0.02 ? 'PACKED' : wingFold > 0.98 ? 'OPEN' : `${Math.round(wingFold * 100)}%`
  return (
    <>
      <MapPicker />
      <GateHud />
      <TargetHud />
      <div style={{ ...base, top: 10, left: 14, fontSize: 12, letterSpacing: '.06em', color: '#cfe3f1', opacity: 0.75, textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
        {fps} FPS · T {t.toFixed(1)} S · SEA {sea.toFixed(2)}
        {paused ? ' · PAUSED' : ''}
      </div>

      <div style={{ ...base, ...panel, bottom: 22, left: '50%', transform: 'translateX(-50%)', padding: '12px 22px 14px', display: 'flex', gap: 26, alignItems: 'center' }}>
        <div style={{ textAlign: 'center', minWidth: 150 }}>
          <div style={{ fontSize: 64, lineHeight: 0.95, fontWeight: 600, letterSpacing: '-.01em' }}>{kmh}</div>
          <div style={label}>km/h</div>
          <div style={{ marginTop: 6, display: 'flex', justifyContent: 'center' }}>
            <SpeedBar kmh={kmh} maxKmh={Math.round((config.towboat.speedHoldTarget * 3.6) / 20) * 20} lineKmh={config.speedFx.linesStartKmh} />
          </div>
        </div>
        <div style={{ display: 'grid', gap: 9 }}>
          <div>
            <div style={{ ...label, marginBottom: 4 }}>Throttle (hold R-Shift)</div>
            <Bar value={throttle} />
          </div>
          <div>
            <div style={{ ...label, marginBottom: 4 }}>Steer</div>
            <SteerIndicator value={steer} />
          </div>
        </div>
        {(boatDepth > 0.2 || ballastPct > 0) && (
          <div style={{ textAlign: 'center', minWidth: 80 }}>
            <div style={{ fontSize: 34, lineHeight: 0.95, fontWeight: 600 }}>{boatDepth.toFixed(1)}</div>
            <div style={label}>depth m</div>
            <div style={{ ...label, marginTop: 4 }}>ballast {ballastPct}%</div>
          </div>
        )}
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

      <Banner />
      <SpeedWarning />
      <Flight />
      <Towline />
      <RopeHelper />

      <div style={{ ...base, bottom: 10, left: 14, fontSize: 12, letterSpacing: '.05em', color: '#cfe3f1', opacity: 0.7, textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
        W/S pitch (hands-off holds altitude) · A/D turn · hold Right Shift accelerate · Left Shift / X brake + reverse · ←→ boat steer · ↓ dive · ↑ climb · Q/E rope out/in · Ctrl / F shoot · Space launch/land · C camera · M map · R reset
      </div>
    </>
  )
}
