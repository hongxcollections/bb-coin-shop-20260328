import { useCallback, useEffect, useState } from "react";

export const PHOTO_CAROUSEL_INTERVAL_MS = 5000;

type UsePhotoCarouselOptions = {
  count: number;
  activeIndex: number;
  onAdvance: (nextIndex: number) => void;
  enabled?: boolean;
};

/**
 * Auto-advance multi-photo item details every 5 seconds.
 * Pauses while the photo is zoomed; resuming (back to normal size),
 * a manual swipe/thumbnail tap, or an index change restarts the timer.
 * Single-photo items never advance.
 */
export function usePhotoCarousel({
  count,
  activeIndex,
  onAdvance,
  enabled = true,
}: UsePhotoCarouselOptions) {
  const [photoZoomed, setPhotoZoomed] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const resetCarouselTimer = useCallback(() => {
    setResetKey((key) => key + 1);
  }, []);

  useEffect(() => {
    if (!enabled || photoZoomed || count <= 1) return;
    const timer = setTimeout(() => {
      onAdvance((activeIndex + 1) % count);
    }, PHOTO_CAROUSEL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [enabled, photoZoomed, count, activeIndex, onAdvance, resetKey]);

  return { photoZoomed, setPhotoZoomed, resetCarouselTimer };
}
