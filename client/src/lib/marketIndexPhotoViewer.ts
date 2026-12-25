export type PhotoViewerGesture =
  | { kind: "swipe" | "pan" | "mouse"; x: number; y: number }
  | { kind: "pinch"; distance: number };

type TouchPoint = { clientX: number; clientY: number };

export function photoViewerDistance(touches: ArrayLike<TouchPoint>): number | null {
  if (touches.length < 2) return null;
  const first = touches[0];
  const second = touches[1];
  if (!first || !second) return null;
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
}

export function photoViewerSwipeDirection(
  gesture: PhotoViewerGesture | null,
  changedTouches: ArrayLike<TouchPoint>,
  scale: number,
  photoCount: number,
): -1 | 1 | null {
  if (gesture?.kind !== "swipe" || scale > 1 || changedTouches.length !== 1 || photoCount < 2) {
    return null;
  }
  const touch = changedTouches[0];
  if (!touch) return null;
  const deltaX = touch.clientX - gesture.x;
  if (!Number.isFinite(deltaX) || Math.abs(deltaX) <= 50) return null;
  return deltaX < 0 ? 1 : -1;
}

export function photoViewerNextIndex(current: number, direction: number, photoCount: number): number {
  if (photoCount <= 0) return 0;
  return (current + direction + photoCount) % photoCount;
}

export function photoViewerScale(current: number, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return current;
  return Math.min(5, Math.max(1, current * factor));
}

export function photoViewerImageSource(
  photos: string[],
  index: number,
  fallback?: string,
): string | null {
  return photos[index] || fallback || null;
}
