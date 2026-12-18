export function clampDotPercent(value: number): number {
  return Number(Math.max(0, Math.min(100, value)).toFixed(2));
}

export function clientCoordinateToDotPercent(clientCoordinate: number, rectStart: number, rectLength: number): number {
  if (!Number.isFinite(clientCoordinate) || !Number.isFinite(rectStart) || !Number.isFinite(rectLength) || rectLength <= 0) {
    throw new Error("Invalid cabinet image bounds");
  }
  return clampDotPercent(((clientCoordinate - rectStart) / rectLength) * 100);
}
