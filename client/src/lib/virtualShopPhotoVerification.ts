export type PhotoVerificationEntry =
  | string
  | {
      id?: unknown;
      photoUrl?: unknown;
      url?: unknown;
      imageUrl?: unknown;
      photoType?: unknown;
      caption?: unknown;
      sortOrder?: unknown;
      isPrimary?: unknown;
    };

type CanonicalPhoto = {
  url: string;
  photoType: "merged" | "closeup";
  caption: string | null;
  order: number;
  isPrimary: boolean;
};

function normalizePhotoUrl(value: unknown, origin: string): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  try {
    const base = new URL(origin);
    const parsed = new URL(raw, base);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return raw;

    const virtualShopImage = parsed.pathname.match(
      /\/(?:[^/]+\/)?(virtual-shop\/.+\.(?:webp|jpg|jpeg|png))$/i
    );
    if (virtualShopImage?.[1]) {
      return `/vs-media/${virtualShopImage[1]}`;
    }

    parsed.hash = "";
    return parsed.origin === base.origin
      ? `${parsed.pathname}${parsed.search}`
      : `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return raw;
  }
}

function canonicalPhotos(input: unknown, origin: string): CanonicalPhoto[] | null {
  if (!Array.isArray(input)) return null;

  const entries = input.map((entry: PhotoVerificationEntry, index) => {
    const objectEntry = typeof entry === "string" ? null : entry;
    const rawUrl =
      typeof entry === "string"
        ? entry
        : objectEntry?.photoUrl ?? objectEntry?.url ?? objectEntry?.imageUrl;
    const rawOrder = Number(objectEntry?.sortOrder);
    const order = Number.isFinite(rawOrder) ? rawOrder : index + 1;
    return {
      url: normalizePhotoUrl(rawUrl, origin),
      photoType: objectEntry?.photoType === "merged" ? ("merged" as const) : ("closeup" as const),
      caption:
        objectEntry?.caption == null || String(objectEntry.caption).length === 0
          ? null
          : String(objectEntry.caption),
      order,
      explicitPrimary:
        typeof objectEntry?.isPrimary === "boolean" ? objectEntry.isPrimary : null,
      sourceIndex: index,
    };
  });

  entries.sort((a, b) => a.order - b.order || a.sourceIndex - b.sourceIndex);
  return entries.map((entry, index) => ({
    url: entry.url,
    photoType: entry.photoType,
    caption: entry.caption,
    order: index,
    isPrimary: entry.explicitPrimary ?? index === 0,
  }));
}

export function photoCollectionsMatch(
  expected: unknown,
  actual: unknown,
  options: {
    origin: string;
    expectedPrimaryUrl?: unknown;
    actualPrimaryUrl?: unknown;
  }
): boolean {
  const expectedPhotos = canonicalPhotos(expected, options.origin);
  const actualPhotos = canonicalPhotos(actual, options.origin);
  if (!expectedPhotos || !actualPhotos || expectedPhotos.length !== actualPhotos.length) {
    return false;
  }

  const photosMatch = expectedPhotos.every((photo, index) => {
    const other = actualPhotos[index];
    return (
      photo.url === other.url &&
      photo.photoType === other.photoType &&
      photo.caption === other.caption &&
      photo.order === other.order &&
      photo.isPrimary === other.isPrimary
    );
  });
  if (!photosMatch) return false;

  const expectedPrimary =
    options.expectedPrimaryUrl == null
      ? expectedPhotos[0]?.url ?? null
      : normalizePhotoUrl(options.expectedPrimaryUrl, options.origin);
  const actualPrimary =
    options.actualPrimaryUrl == null
      ? actualPhotos[0]?.url ?? null
      : normalizePhotoUrl(options.actualPrimaryUrl, options.origin);
  return expectedPrimary === actualPrimary;
}
