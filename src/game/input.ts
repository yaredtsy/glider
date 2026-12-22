/**
 * Keyboard / mouse / wheel singleton.
 * - Held keys / axes are read every sim step.
 * - Press/release edges stay visible until a sim step consumes them: call `input.endStep()` after each
 *   sim step, so the first step after a press sees it exactly once (a frame with zero steps cannot lose it).
 * - Frame-level hotkeys use `consumePressed(code)`.
 * - `input.endFrame()` clears per-frame wheel only; mouse deltas are consumed with `takeMouse()`.
 */
/** keys the game uses: with Ctrl held (shooting) the browser's own shortcut for them (Ctrl+S save, Ctrl+D bookmark, Ctrl+F find, ...) is blocked */
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyX', 'KeyC', 'KeyM', 'KeyP', 'KeyG', 'KeyH', 'KeyK', 'Space', 'Backquote'])

class Input {
  private held = new Set<string>()
  private pressed = new Set<string>()
  private released = new Set<string>()
  mouseDX = 0
  mouseDY = 0
  wheel = 0
  /** right mouse button held (chase-camera orbit) */
  rightDown = false
  locked = false
  /** Click-to-lock is only active when the current camera mode wants raw mouse look. */
  pointerLockEnabled = false
  private target: HTMLElement | null = null

  isDown(code: string) {
    return this.held.has(code)
  }
  wasPressed(code: string) {
    return this.pressed.has(code)
  }
  wasReleased(code: string) {
    return this.released.has(code)
  }
  /** +1 for `pos` held, -1 for `neg` held, 0 for both/neither. */
  axis(pos: string, neg: string) {
    return (this.held.has(pos) ? 1 : 0) - (this.held.has(neg) ? 1 : 0)
  }

  /** True once if `code` was pressed since the last consume (frame-level hotkeys). */
  consumePressed(code: string) {
    return this.pressed.delete(code)
  }

  /** Read and zero the accumulated mouse delta (while locked or right button held). */
  takeMouse(out: { x: number; y: number }) {
    out.x = this.mouseDX
    out.y = this.mouseDY
    this.mouseDX = 0
    this.mouseDY = 0
  }

  /** Call after every sim step: edges are only visible to one step. */
  endStep() {
    this.pressed.clear()
    this.released.clear()
  }

  /** Call once per rendered frame. */
  endFrame() {
    this.wheel = 0
  }

  /** Attach listeners; click on `el` requests pointer lock. Returns a detach function. */
  attach(el: HTMLElement): () => void {
    this.target = el
    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.held.has(e.code)) this.pressed.add(e.code)
      this.held.add(e.code)
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
      // Ctrl + a game key: no browser shortcut. Ctrl+R (reload) and Ctrl+Shift+I / J / C (devtools) are left alone.
      else if (e.ctrlKey && !e.metaKey && GAME_KEYS.has(e.code) && !(e.shiftKey && e.code === 'KeyC')) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      this.held.delete(e.code)
      this.released.add(e.code)
    }
    const onMove = (e: MouseEvent) => {
      if (this.locked || this.rightDown) {
        this.mouseDX += e.movementX
        this.mouseDY += e.movementY
      }
    }
    const onWheel = (e: WheelEvent) => {
      this.wheel += e.deltaY
    }
    // Ctrl + wheel is the browser page zoom: block it
    const onZoomWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault()
    }
    // Ctrl+W closes the tab and a page cannot block that, only ask. Only while a Ctrl key is held and no reload key is (Ctrl+R / F5 / Cmd+R),
    // so normal navigation, reloads and link clicks never prompt.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const h = this.held
      const ctrl = h.has('ControlLeft') || h.has('ControlRight')
      if (!ctrl || h.has('KeyR') || h.has('F5') || h.has('MetaLeft') || h.has('MetaRight')) return
      e.preventDefault()
      e.returnValue = ''
    }
    const onLockChange = () => {
      this.locked = document.pointerLockElement === this.target
    }
    const onDown = (e: MouseEvent) => {
      if (e.button === 2) this.rightDown = true
    }
    const onUp = (e: MouseEvent) => {
      if (e.button === 2) this.rightDown = false
    }
    const onContext = (e: Event) => e.preventDefault()
    const onBlur = () => {
      this.held.clear()
      this.rightDown = false
    }
    const onClick = () => {
      if (this.pointerLockEnabled && !this.locked) this.target?.requestPointerLock?.()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('wheel', onZoomWheel, { passive: false })
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('mousemove', onMove)
    el.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    el.addEventListener('contextmenu', onContext)
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('click', onClick)
    document.addEventListener('pointerlockchange', onLockChange)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('wheel', onZoomWheel)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('mousemove', onMove)
      el.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
      el.removeEventListener('contextmenu', onContext)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('click', onClick)
      document.removeEventListener('pointerlockchange', onLockChange)
    }
  }
}

export const input = new Input()
