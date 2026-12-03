// Player input: WASD or arrows to drive, Space to drift, Shift to boost.
// The mouse drives too: hold the left button and the car steers toward the
// pointer with the throttle open; the right button brakes. Menus take
// clicks through the same pointer tracking.

import { clamp, angleDelta } from './rng.js';

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false, rightDown: false, seen: false };
    this.clicks = [];
    this.pressed = new Set();
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.mouse.y = (e.clientY - rect.top) * (canvas.height / rect.height);
      this.mouse.seen = true;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.rightDown = true;
      this.clicks.push({ x: this.mouse.x, y: this.mouse.y });
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.down = false;
      if (e.button === 2) this.mouse.rightDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  wasPressed(key) {
    return this.pressed.has(key);
  }

  takeClicks() {
    const out = this.clicks;
    this.clicks = [];
    return out;
  }

  endFrame() {
    this.pressed.clear();
  }

  // Build the drive input for this step. Mouse steering aims the car at
  // the pointer's world position, which the caller supplies.
  driveInput(car, pointerWorld) {
    const k = this.keys;
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    if (k.has('w') || k.has('arrowup')) throttle = 1;
    if (k.has('s') || k.has('arrowdown')) brake = 1;
    if (k.has('a') || k.has('arrowleft')) steer -= 1;
    if (k.has('d') || k.has('arrowright')) steer += 1;
    const handbrake = k.has(' ');
    const boost = k.has('shift');
    if (this.mouse.down && pointerWorld) {
      throttle = 1;
      const want = Math.atan2(pointerWorld.y - car.y, pointerWorld.x - car.x);
      steer = clamp(angleDelta(car.heading, want) * 2.2, -1, 1);
    }
    if (this.mouse.rightDown) brake = 1;
    return { throttle, brake, steer, handbrake, boost };
  }
}
