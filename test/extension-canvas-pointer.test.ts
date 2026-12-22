import test from "node:test";
import assert from "node:assert/strict";
import { dispatchCanvasPointerClick } from "../browser-extension/src/content/canvas-pointer.js";

class MockPointerEvent extends Event {
  constructor(type: string, init: PointerEventInit) {
    super(type, init);
    Object.defineProperties(this, {
      clientX: { value: init.clientX },
      clientY: { value: init.clientY },
    });
  }
}

class MockMouseEvent extends Event {
  constructor(type: string, init: MouseEventInit) {
    super(type, init);
    Object.defineProperties(this, {
      clientX: { value: init.clientX },
      clientY: { value: init.clientY },
    });
  }
}

test("dispatches exactly one guarded pointer gesture sequence to the canvas", () => {
  const previousPointer = Object.getOwnPropertyDescriptor(globalThis, "PointerEvent");
  const previousMouse = Object.getOwnPropertyDescriptor(globalThis, "MouseEvent");
  Object.defineProperty(globalThis, "PointerEvent", { configurable: true, value: MockPointerEvent });
  Object.defineProperty(globalThis, "MouseEvent", { configurable: true, value: MockMouseEvent });
  const events: Event[] = [];
  const canvas = {
    dispatchEvent(event: Event) {
      events.push(event);
      return true;
    },
  } as HTMLCanvasElement;

  try {
    dispatchCanvasPointerClick(canvas, 325, 210);
  } finally {
    if (previousPointer) Object.defineProperty(globalThis, "PointerEvent", previousPointer);
    else Reflect.deleteProperty(globalThis, "PointerEvent");
    if (previousMouse) Object.defineProperty(globalThis, "MouseEvent", previousMouse);
    else Reflect.deleteProperty(globalThis, "MouseEvent");
  }

  assert.deepEqual(events.map(event => event.type), ["pointermove", "mousemove", "pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  assert.ok(events.every(event => (event as MouseEvent).clientX === 325 && (event as MouseEvent).clientY === 210));
});
