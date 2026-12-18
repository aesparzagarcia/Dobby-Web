/**
 * Backdrop for product photos that do not match the card shape.
 * Same rule as the customer apps (`ImageBackdrop.swift` / `ImageBackdrop.kt`):
 * photos on a white or transparent background stay on plain white.
 */
const MAX_SIDE = 64;
const LIGHT_CHANNEL = 235;
const LIGHT_EDGE_FRACTION = 0.85;

/** Only checks the two edges that touch the empty bars. `pixels` is RGBA. */
export function hasLightEdges(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  barsOnSides: boolean
): boolean {
  const length = barsOnSides ? height : width;
  let light = 0;
  for (let i = 0; i < length; i++) {
    const first = barsOnSides ? i * width : i;
    const last = barsOnSides ? i * width + width - 1 : (height - 1) * width + i;
    for (const index of [first, last]) {
      const p = index * 4;
      if (Math.min(pixels[p], pixels[p + 1], pixels[p + 2]) >= LIGHT_CHANNEL) light++;
    }
  }
  return light >= length * 2 * LIGHT_EDGE_FRACTION;
}

const cache = new Map<string, Promise<string | null>>();

/** Small copy of the photo to blur behind it, or null when it looks fine on white. */
export function loadImageBackdrop(src: string, containerAspect: number): Promise<string | null> {
  const key = `${src}#${containerAspect}`;
  let result = cache.get(key);
  if (!result) {
    // If the photo cannot be read (e.g. its host sends no CORS headers), keep plain white.
    result = createBackdrop(src, containerAspect).catch(() => null);
    cache.set(key, result);
  }
  return result;
}

async function createBackdrop(src: string, containerAspect: number): Promise<string | null> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();

  const ratio = MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight);
  const width = Math.max(4, Math.round(image.naturalWidth * ratio));
  const height = Math.max(4, Math.round(image.naturalHeight * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  const { data } = context.getImageData(0, 0, width, height);
  const barsOnSides = image.naturalWidth / image.naturalHeight < containerAspect;
  return hasLightEdges(data, width, height, barsOnSides) ? null : canvas.toDataURL("image/jpeg", 0.8);
}
