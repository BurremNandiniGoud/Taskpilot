export function dispatchCanvasPointerClick(
  target: HTMLCanvasElement,
  x: number,
  y: number,
) {
  const point = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: target.ownerDocument?.defaultView,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };
  // Scripted pointer events don't synthesize the matching mouse events.
  // Canvas stages often listen for press/release on the parent container.
  target.dispatchEvent(new PointerEvent("pointermove", { ...point, buttons: 0 }));
  target.dispatchEvent(new MouseEvent("mousemove", { ...point, buttons: 0 }));
  const press = new PointerEvent("pointerdown", { ...point, buttons: 1 });
  target.dispatchEvent(press);
  if (!press.defaultPrevented) target.dispatchEvent(new MouseEvent("mousedown", { ...point, buttons: 1, detail: 1 }));
  target.dispatchEvent(new PointerEvent("pointerup", { ...point, buttons: 0 }));
  if (!press.defaultPrevented) target.dispatchEvent(new MouseEvent("mouseup", { ...point, buttons: 0, detail: 1 }));
  target.dispatchEvent(new MouseEvent("click", { ...point, buttons: 0, detail: 1 }));
}
