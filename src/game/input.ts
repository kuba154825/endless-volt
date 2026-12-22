export interface Drive { throttle: number; brake: number; steer: number; analog: boolean }

/** Keyboard, mouse, gamepad and touch merged into one set of driver inputs. */
export class Input {
  readonly keys = new Set<string>();
  readonly look = { x: 0, y: 0, wheel: 0, dragging: false };
  onKey: (code: string) => void = () => {};
  onFirstGesture: () => void = () => {};
  onActivity: () => void = () => {};
  enabled = true;
  mouseSteer = false;
  private mouseX = 0; private mouseBtn = 0;
  private touch = { steer: 0, throttle: 0, brake: 0, used: false };
  private pads: boolean[] = [];
  private first = true;
  constructor(el: HTMLElement) {
    const gesture = () => { if (this.first) { this.first = false; this.onFirstGesture(); } };
    addEventListener('keydown', e => {
      gesture(); this.onActivity();
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointerdown', e => { gesture(); if (e.pointerType === 'touch') return; this.mouseBtn |= 1 << e.button; this.look.dragging = true; el.setPointerCapture(e.pointerId); });
    addEventListener('pointerup', e => { if (e.pointerType === 'touch') return; this.mouseBtn &= ~(1 << e.button); this.look.dragging = this.mouseBtn !== 0; });
    addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; this.mouseX = (e.clientX / innerWidth) * 2 - 1; if (this.look.dragging && !this.mouseSteer) { this.look.x += e.movementX; this.look.y += e.movementY; } this.onActivity(); });
    el.addEventListener('wheel', e => { this.look.wheel += e.deltaY; e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    // touch: left half steers by horizontal drag, right half is throttle (up) and brake (down)
    const start = new Map<number, { x: number; y: number; left: boolean }>();
    const move = (e: TouchEvent) => {
      e.preventDefault(); this.touch.used = true; gesture();
      for (const t of Array.from(e.changedTouches)) { const s = start.get(t.identifier); if (!s) continue; if (s.left) this.touch.steer = Math.max(-1, Math.min(1, (t.clientX - s.x) / 90)); else { const y = (s.y - t.clientY) / 90; this.touch.throttle = Math.max(0, Math.min(1, y + 0.45)); this.touch.brake = Math.max(0, Math.min(1, -y - 0.35)); } }
    };
    el.addEventListener('touchstart', e => { for (const t of Array.from(e.changedTouches)) start.set(t.identifier, { x: t.clientX, y: t.clientY, left: t.clientX < innerWidth / 2 }); move(e); }, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    const end = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) { const s = start.get(t.identifier); if (s?.left) this.touch.steer = 0; else if (s) this.touch.throttle = this.touch.brake = 0; start.delete(t.identifier); } };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  private k(...c: string[]): number { return this.enabled && c.some(x => this.keys.has(x)) ? 1 : 0; }

  read(out: Drive): Drive {
    out.throttle = this.k('KeyW', 'ArrowUp'); out.brake = this.k('KeyS', 'ArrowDown', 'Space'); out.steer = this.k('KeyD', 'ArrowRight') - this.k('KeyA', 'ArrowLeft'); out.analog = false;
    if (!this.enabled) return out;
    if (this.mouseSteer) { const m = Math.abs(this.mouseX) < 0.03 ? 0 : this.mouseX; if (m) { out.steer = Math.sign(m) * Math.abs(m) ** 1.4; out.analog = true; } if (this.mouseBtn & 1) out.throttle = 1; if (this.mouseBtn & 4) out.brake = 1; }
    if (this.touch.used && (this.touch.steer || this.touch.throttle || this.touch.brake)) { out.steer = this.touch.steer; out.throttle = this.touch.throttle; out.brake = this.touch.brake; out.analog = true; }
    const gp = navigator.getGamepads?.().find(g => g?.connected && g.mapping === 'standard');
    if (gp) {
      const dz = (v: number) => (Math.abs(v) < 0.09 ? 0 : (v - Math.sign(v) * 0.09) / 0.91), sx = dz(gp.axes[0] ?? 0), t = gp.buttons[7]?.value ?? 0, b = gp.buttons[6]?.value ?? 0;
      if (sx || t > 0.02 || b > 0.02) { out.steer = Math.sign(sx) * Math.abs(sx) ** 1.5; out.throttle = t; out.brake = b; out.analog = true; this.onActivity(); }
      this.look.x += dz(gp.axes[2] ?? 0) * 9; this.look.y += dz(gp.axes[3] ?? 0) * 6;
      const map: Record<number, string> = { 0: 'KeyF', 1: 'KeyB', 2: 'KeyV', 3: 'KeyC', 4: 'KeyT', 5: 'KeyN', 8: 'KeyR', 9: 'Escape', 10: 'KeyL', 12: 'KeyH', 13: 'KeyE', 14: 'KeyP' };
      gp.buttons.forEach((x, i) => { if (x.pressed && !this.pads[i] && map[i]) { this.onKey(map[i]!); this.onFirstGesture(); } this.pads[i] = x.pressed; });
    }
    return out;
  }
}
