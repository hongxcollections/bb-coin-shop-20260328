export type VirtualShopItemEditField =
  | "category"
  | "name"
  | "infoText"
  | "privateNote"
  | "status" | "soldVisibility"
  | "price"
  | "photos";

export type VirtualShopItemFieldEditMetadata = Partial<
  Record<VirtualShopItemEditField, { at: string; source: string }>
>;

export type VirtualShopItemPriceSnapshot = {
  priceType?: string | null;
  price?: number | null;
  salePrice?: number | null;
  priceDisplay?: string | null;
  isDualPrice?: boolean | number | null;
};

export type VirtualShopItemPhotoSnapshot = {
  id?: number | null;
  photoUrl: string;
  photoType?: string | null;
  caption?: string | null;
  sortOrder?: number | null;
};

export type VirtualShopItemEditSnapshot = {
  name?: string | null;
  infoText?: string | null;
  privateNote?: string | null;
  status?: string | null;
  soldVisibility?: string | null;
  price?: VirtualShopItemPriceSnapshot;
  photos?: VirtualShopItemPhotoSnapshot[];
};

const normalizedText = (value: unknown): string | null => {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
};

const normalizedPrice = (value?: VirtualShopItemPriceSnapshot) => ({
  priceType: normalizedText(value?.priceType),
  price: value?.price == null ? null : Number(value.price),
  salePrice: value?.salePrice == null ? null : Number(value.salePrice),
  priceDisplay: normalizedText(value?.priceDisplay),
  isDualPrice: Boolean(value?.isDualPrice),
});

const normalizedPhotoUrl = (value: string) => {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://virtual-shop.invalid");
    return url.pathname;
  } catch {
    return raw.split(/[?#]/, 1)[0];
  }
};

const normalizedPhotos = (photos?: VirtualShopItemPhotoSnapshot[]) =>
  (photos ?? []).map((photo, index) => ({
    photoUrl: normalizedPhotoUrl(photo.photoUrl),
    photoType: photo.photoType === "merged" ? "merged" : "closeup",
    caption: normalizedText(photo.caption),
    sortOrder: Number(photo.sortOrder ?? index + 1),
  }));

function normalizedField(field: VirtualShopItemEditField, snapshot: VirtualShopItemEditSnapshot) {
  switch (field) {
    case "name":
      return normalizedText(snapshot.name);
    case "infoText":
      return normalizedText(snapshot.infoText);
    case "privateNote":
      return normalizedText(snapshot.privateNote);
    case "soldVisibility":
      return normalizedText(snapshot?.soldVisibility) === "hidden" ? "hidden" : "public";
    case "status":
      return normalizedText(snapshot.status);
    case "price":
      return normalizedPrice(snapshot.price);
    case "photos":
      return normalizedPhotos(snapshot.photos);
  }
}

const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/**
 * Three-way merge check. A conflict exists only when the local patch and the
 * latest stored item both changed the same field since the editor's baseline.
 */
export function findVirtualShopItemEditConflicts(params: {
  baseline: VirtualShopItemEditSnapshot;
  latest: VirtualShopItemEditSnapshot;
  desired: Partial<Record<VirtualShopItemEditField, unknown>>;
}): VirtualShopItemEditField[] {
  const fields = Object.keys(params.desired) as VirtualShopItemEditField[];
  return fields.filter((field) => {
    const desiredSnapshot = { ...params.baseline, [field]: params.desired[field] };
    const baselineValue = normalizedField(field, params.baseline);
    const desiredValue = normalizedField(field, desiredSnapshot);
    if (equal(desiredValue, baselineValue)) return false;
    const latestValue = normalizedField(field, params.latest);
    if (equal(desiredValue, latestValue)) return false;
    return !equal(latestValue, baselineValue);
  });
}
