export function dispatchCanvasPointerClick(
  target: HTMLCanvasElement,
  x: number,
  y: number,
) {
  const point = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };
  target.dispatchEvent(new PointerEvent("pointermove", { ...point, buttons: 0 }));
  target.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
  target.dispatchEvent(new PointerEvent("pointerup", { ...point, buttons: 0 }));
  target.dispatchEvent(new MouseEvent("click", { ...point, buttons: 0, detail: 1 }));
}
