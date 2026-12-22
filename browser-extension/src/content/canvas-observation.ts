import type {
  CanvasLayerGeometry,
  CanvasPageGeometry,
  CanvasRegionGeometry,
  ElementGeometry,
} from "../shared/types.js";

// Compose only the visible map layers on a blank viewport. Coordinates stay
// aligned with the observed CSS rectangles, including when zoomed or scrolled.
export function visibleSeatMapImage(geometry: CanvasPageGeometry, isVisible: (el: HTMLElement) => boolean) {
  const { width, height, devicePixelRatio } = geometry.viewport;
  const scale = Math.min(devicePixelRatio, 2, Math.sqrt(16_000_000 / (width * height)));
  const image = document.createElement("canvas");
  image.width = Math.round(width * scale);
  image.height = Math.round(height * scale);
  const context = image.getContext("2d");
  if (!context || !width || !height || document.visibilityState !== "visible") return;
  context.scale(image.width / width, image.height / height);
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  const containers = document.querySelectorAll<HTMLElement>(".konvajs-content");
  let drawn = false;
  for (const region of geometry.regions) {
    const container = containers[region.index];
    const { left, top, width: w, height: h } = region.rect;
    const x = Math.max(0, left), y = Math.max(0, top);
    const right = Math.min(width, left + w), bottom = Math.min(height, top + h);
    if (right <= x || bottom <= y) continue;
    const hit = document.elementFromPoint((x + right) / 2, (y + bottom) / 2);
    if (!container || !hit || !container.contains(hit)) throw new Error("The seat map is covered.");
    const layers = [...container.querySelectorAll("canvas")].filter(isVisible);
    context.save();
    context.beginPath();
    context.rect(x, y, right - x, bottom - y);
    context.clip();
    for (const layer of [...region.layers].sort((a,b) => (Number(a.zIndex) || 0) - (Number(b.zIndex) || 0))) {
      const canvas = layers[layer.index];
      if (!canvas?.width || !canvas.height) continue;
      const rect = layer.rect;
      context.globalAlpha = Number(getComputedStyle(canvas).opacity);
      context.drawImage(canvas, rect.left, rect.top, rect.width, rect.height);
      drawn = true;
    }
    context.restore();
  }
  if (!drawn) return;
  try {
    return image.toDataURL("image/png");
  } catch {
    // Cross-origin pixels require the browser's user-authorized screenshot path.
    return;
  }
}

export function observeCanvasGeometry(): CanvasPageGeometry {
  // This observer also runs as a standalone function in the browser.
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
