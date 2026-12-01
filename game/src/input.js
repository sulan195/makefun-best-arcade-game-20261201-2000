// Keyboard and mouse, read every frame. Movement is WASD or arrows; the mouse aims and
// holding its button (or Space) fires; Shift or right-click dashes; P or Escape pauses;
// Space or Enter confirms on the title and game-over screens.

import { FIELD } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

export function createInput(canvas) {
  const keys = new Set();
  let mouseX = FIELD.width / 2;
  let mouseY = FIELD.height / 3;
  let mouseDown = false;
  let dashQueued = false;
  let actions = 0;

  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * FIELD.width,
      y: ((clientY - rect.top) / rect.height) * FIELD.height,
    };
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    keys.add(event.code);
    if (event.code === 'Space' || event.code === 'Enter') actions |= ACTION_CONFIRM;
    if (event.code === 'KeyP' || event.code === 'Escape') actions |= ACTION_PAUSE;
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') dashQueued = true;
    if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
  });
  canvas.addEventListener('mousemove', (event) => {
    const p = toField(event.clientX, event.clientY);
    mouseX = p.x;
    mouseY = p.y;
  });
  canvas.addEventListener('mousedown', (event) => {
    if (event.button === 0) mouseDown = true;
    if (event.button === 2) dashQueued = true;
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button === 0) mouseDown = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('click', () => {
    actions |= ACTION_CONFIRM;
  });

  return {
    /** Normalised movement vector from WASD / arrow keys. */
    direction() {
      let x = 0;
      let y = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
      if (x !== 0 && y !== 0) {
        const inv = 1 / Math.hypot(x, y);
        x *= inv;
        y *= inv;
      }
      return { x, y };
    },
    /** Aim point in field coordinates (the mouse). */
    aim() {
      return { x: mouseX, y: mouseY };
    },
    get firing() {
      return mouseDown || keys.has('Space');
    },
    /** True once per dash press; consumed by the caller. */
    takeDash() {
      const queued = dashQueued;
      dashQueued = false;
      return queued;
    },
    /** Confirm/pause presses since the last call, as a bitmask. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
