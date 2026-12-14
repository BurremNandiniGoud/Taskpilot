import type {
  CanvasLayerGeometry,
  CanvasPageGeometry,
  CanvasRegionGeometry,
  ElementGeometry,
} from "../shared/types.js";

export function observeCanvasGeometry(): CanvasPageGeometry {
  function isVisible(element: HTMLElement) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.visibility !== "hidden" && style.display !== "none" &&
      Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
  }

  function elementGeometry(element: Element): ElementGeometry {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  }

  function canvasLayerGeometry(canvas: HTMLCanvasElement, index: number): CanvasLayerGeometry {
    const style = window.getComputedStyle(canvas);
    return {
      index,
      intrinsicWidth: canvas.width,
      intrinsicHeight: canvas.height,
      rect: elementGeometry(canvas),
      zIndex: style.zIndex,
      pointerEvents: style.pointerEvents,
    };
  }

  function canvasRegionGeometry(
    container: HTMLElement,
    index: number,
  ): CanvasRegionGeometry | undefined {
    if (!isVisible(container)) return undefined;
    const layers = [...container.querySelectorAll<HTMLCanvasElement>("canvas")]
      .filter(isVisible)
      .map(canvasLayerGeometry);
    if (!layers.length) return undefined;
    return { index, rect: elementGeometry(container), layers };
  }

  return {
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    },
    regions: [...document.querySelectorAll<HTMLElement>(".konvajs-content")]
      .flatMap((container, index) => {
        const geometry = canvasRegionGeometry(container, index);
        return geometry ? [geometry] : [];
      }),
  };
}
