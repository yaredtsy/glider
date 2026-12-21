/**
 * Rig-only preview (no React, no sim). URL params: fold, pose, dive, lean, sheet=views|seq.
 * Sets window.__ready after the first full render. Used by scripts/shots.mjs.
 */
import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { RiderState } from '../sim/rider'
import { buildRider } from '../render/riderModel'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => (q.has(k) ? parseFloat(q.get(k) as string) : d)
const sheet = q.get('sheet') ?? 'single'

const W = sheet === 'seq' ? 2500 : sheet === 'single' ? 1200 : 1800
const H = sheet === 'seq' ? 600 : sheet === 'single' ? 800 : 1200
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(W, H)
renderer.setScissorTest(true)
document.body.appendChild(renderer.domElement)

const scene = new Scene()
scene.background = new Color('#5d7388')
scene.add(new HemisphereLight('#dfeaff', '#3a4654', 1.4))
scene.add(new AmbientLight('#ffffff', 0.25))
const key = new DirectionalLight('#fff4e0', 2.2)
key.position.set(2.5, 5, 3)
scene.add(key)

const rig = buildRider()
scene.add(rig.root)
const rider = new RiderState()
const grid = new GridHelper(8, 32, '#7f95a8', '#6a7f92')
grid.position.y = -1.6
scene.add(grid)

function setState(dive: number) {
  rider.fold = num('fold', 1)
  rider.pose = num('pose', 1)
  rider.lean = num('lean', 0)
  rider.dive = dive
  rider.updateAttachments()
  rig.update(rider)
  rig.root.updateMatrixWorld(true)
}

// frame the rig once, at the requested pose (seq: the dive end), so every cell uses the same centre and distance
setState(sheet === 'seq' ? 1 : num('dive', 0))
const box = new Box3().setFromObject(rig.root)
if (sheet === 'seq') {
  setState(0)
  box.union(new Box3().setFromObject(rig.root))
}
const centre = box.getCenter(new Vector3())
const R = Math.max(box.getSize(new Vector3()).length() * 0.5, 1)
const dist = R * (sheet === 'single' ? 1.9 : 3.0)

const ortho = q.get('ortho') === '1'
const cam: PerspectiveCamera | OrthographicCamera = ortho ? new OrthographicCamera(-1, 1, 1, -1, 0.05, 100) : new PerspectiveCamera(35, 1, 0.05, 100)
// camera directions from the centre, in the glider frame (forward -Z, up +Y, right +X)
const dirs: Record<string, [number, number, number]> = {
  side: [1, 0.02, 0],
  front: [0, 0.02, -1],
  back: [0, 0.02, 1],
  top: [0, 1, 0.001],
  '34 front-above': [0.7, 0.55, -0.8],
  '34 rear-above': [0.7, 0.55, 0.8],
  below: [0.25, -1, -0.25],
}

const labels = document.getElementById('labels') as HTMLDivElement
function label(text: string, x: number, y: number) {
  const d = document.createElement('div')
  d.textContent = text
  d.style.left = x + 4 + 'px'
  d.style.top = y + 4 + 'px'
  labels.appendChild(d)
}

function cell(name: string, dir: [number, number, number], x: number, y: number, w: number, h: number, dive: number) {
  setState(dive)
  const v = new Vector3(...dir).normalize()
  if (cam instanceof PerspectiveCamera) cam.aspect = w / h
  else {
    const hh = R * 0.75
    cam.left = -hh * (w / h)
    cam.right = hh * (w / h)
    cam.top = hh
    cam.bottom = -hh
  }
  cam.position.copy(centre).addScaledVector(v, dist)
  cam.up.set(0, 1, 0)
  cam.lookAt(centre)
  cam.updateProjectionMatrix()
  renderer.setViewport(x, H - y - h, w, h)
  renderer.setScissor(x, H - y - h, w, h)
  renderer.render(scene, cam)
  label(name, x, y)
}

if (sheet === 'views') {
  const names = Object.keys(dirs)
  const w = W / 3
  const h = H / 2
  names.forEach((n, i) => cell(n, dirs[n], (i % 3) * w, Math.floor(i / 3) * h, w, h, num('dive', 0)))
} else if (sheet === 'seq') {
  const w = W / 5
  const vals = [0, 0.25, 0.5, 0.75, 1]
  q.set('fold', '1')
  q.set('pose', '1')
  vals.forEach((d, i) => cell('dive ' + d, dirs['34 front-above'], i * w, 0, w, H, d))
} else {
  const vn = q.get('view') ?? '34 front-above'
  cell(vn, dirs[vn], 0, 0, W, H, num('dive', 0))
}
;(window as unknown as { __ready: boolean }).__ready = true
