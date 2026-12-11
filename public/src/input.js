// 输入：键盘 / 鼠标 / 指针锁定
export const input = {
  keys: new Set(),
  pressed: new Set(), // 本帧刚按下
  mouseDown: false,
  dx: 0,
  dy: 0,
  locked: false,
  enabled: false,
  canvas: null,
  sens: 1,
  onLockChange: null,
  touchPointers: new Map(),

  press(code) {
    if (!code) return;
    if (!this.keys.has(code)) this.pressed.add(code);
    this.keys.add(code);
  },

  release(code) {
    if (code) this.keys.delete(code);
  },

  attach(canvas) {
    this.canvas = canvas;
    // 在输入框/下拉框里打字时不应触发游戏操作（房间码、名字输入等）
    const isTyping = (e) => {
      const t = e.target;
      return t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    };
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || isTyping(e)) return;
      if (['Tab', 'Space', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyF', 'KeyG', 'KeyB', 'KeyM', 'KeyV', 'KeyC', 'KeyT'].includes(e.code)) e.preventDefault();
      // 重复按键（长按）不重复记录 pressed，但 keys 集合要维持按下状态
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked) {
        this.lock();
        return;
      }
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.pressed.add('MouseRight');
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Touch drag on open playfield steers the camera; buttons and joystick live above it.
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.pointerType !== 'touch' || e.target !== canvas) return;
      e.preventDefault();
      this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.isTrusted) canvas.setPointerCapture?.(e.pointerId);
    }, { passive: false });
    canvas.addEventListener('pointermove', (e) => {
      const prev = this.touchPointers.get(e.pointerId);
      if (!prev || !this.enabled) return;
      this.dx += e.clientX - prev.x;
      this.dy += e.clientY - prev.y;
      prev.x = e.clientX; prev.y = e.clientY;
    });
    const stopTouchLook = (e) => this.touchPointers.delete(e.pointerId);
    canvas.addEventListener('pointerup', stopTouchLook);
    canvas.addEventListener('pointercancel', stopTouchLook);
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.dx += e.movementX || 0;
      this.dy += e.movementY || 0;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.mouseDown = false;
        this.keys.clear();
      }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  },

  lock() {
    if (!this.canvas || this.locked) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      /* 忽略 */
    }
  },

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  },

  isDown(code) {
    return this.keys.has(code);
  },

  wasPressed(code) {
    return this.pressed.has(code);
  },

  endFrame() {
    this.pressed.clear();
    this.dx = 0;
    this.dy = 0;
  },

  reset() {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDown = false;
    this.dx = 0;
    this.dy = 0;
  },
};
