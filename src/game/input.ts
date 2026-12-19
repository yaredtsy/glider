/** Keyboard / mouse / wheel singleton. Call `input.endFrame()` once per rendered frame. */
class Input {
  private held = new Set<string>()
  private pressed = new Set<string>()
  private released = new Set<string>()
  mouseDX = 0
  mouseDY = 0
  wheel = 0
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

  endFrame() {
    this.pressed.clear()
    this.released.clear()
    this.mouseDX = 0
    this.mouseDY = 0
    this.wheel = 0
  }

  /** Attach listeners; click on `el` requests pointer lock. Returns a detach function. */
  attach(el: HTMLElement): () => void {
    this.target = el
    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.held.has(e.code)) this.pressed.add(e.code)
      this.held.add(e.code)
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      this.held.delete(e.code)
      this.released.add(e.code)
    }
    const onMove = (e: MouseEvent) => {
      if (this.locked) {
        this.mouseDX += e.movementX
        this.mouseDY += e.movementY
      }
    }
    const onWheel = (e: WheelEvent) => {
      this.wheel += e.deltaY
    }
    const onLockChange = () => {
      this.locked = document.pointerLockElement === this.target
    }
    const onBlur = () => this.held.clear()
    const onClick = () => {
      if (this.pointerLockEnabled && !this.locked) this.target?.requestPointerLock?.()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('mousemove', onMove)
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('click', onClick)
    document.addEventListener('pointerlockchange', onLockChange)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('mousemove', onMove)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('click', onClick)
      document.removeEventListener('pointerlockchange', onLockChange)
    }
  }
}

export const input = new Input()
