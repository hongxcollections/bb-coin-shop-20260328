import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import type { TrpcContext } from "./_core/context";
import { clientCoordinateToDotPercent } from "../shared/virtualShopDotPosition";

vi.mock("./virtualShop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./virtualShop")>();
  return {
    ...actual,
    updateVirtualShopItemDotPosition: vi.fn(),
  };
});

import * as virtualShop from "./virtualShop";
import { appRouter } from "./routers";

function context(user: TrpcContext["user"]): TrpcContext {
  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

function user(id: number, role = "user") {
  return {
    id,
    openId: `test-shop-user-${id}`,
    email: null,
    name: "Dot position test",
    loginMethod: "test",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  } as NonNullable<TrpcContext["user"]>;
}

describe("virtual shop dot positioning", () => {
  beforeEach(() => vi.clearAllMocks());

  it("clamps pointer coordinates to the cabinet image percentage bounds", () => {
    expect(clientCoordinateToDotPercent(-10, 0, 200)).toBe(0);
    expect(clientCoordinateToDotPercent(250, 0, 200)).toBe(100);
    expect(clientCoordinateToDotPercent(75, 25, 100)).toBe(50);
    expect(() => clientCoordinateToDotPercent(50, 0, 0)).toThrow("Invalid cabinet image bounds");
  });

  it("authorizes only the item owner or a super admin", () => {
    expect(virtualShop.canManageVirtualShopItemOwner(42, user(42))).toBe(true);
    expect(virtualShop.canManageVirtualShopItemOwner(42, user(1, "admin"))).toBe(true);
    expect(virtualShop.canManageVirtualShopItemOwner(42, user(43))).toBe(false);
  });

  it("returns 401 before reaching the position service when unauthenticated", async () => {
    const caller = appRouter.createCaller(context(null));
    await expect(caller.virtualShop.updateItemDotPosition({
      itemId: 123,
      dotX: 60,
      dotY: 40,
    })).rejects.toMatchObject<Partial<TRPCError>>({ code: "UNAUTHORIZED" });
    expect(virtualShop.updateVirtualShopItemDotPosition).not.toHaveBeenCalled();
  });

  it("returns 403 when the item service rejects a non-owner", async () => {
    vi.mocked(virtualShop.updateVirtualShopItemDotPosition).mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "Not allowed",
    });
    const caller = appRouter.createCaller(context(user(43)));
    await expect(caller.virtualShop.updateItemDotPosition({
      itemId: 123,
      dotX: 60,
      dotY: 40,
    })).rejects.toMatchObject<Partial<TRPCError>>({ code: "FORBIDDEN" });
  });

  it("saves owner coordinates through the authenticated procedure", async () => {
    vi.mocked(virtualShop.updateVirtualShopItemDotPosition).mockResolvedValue({
      ok: true,
      itemId: 123,
      dotX: 60.25,
      dotY: 41.75,
    });
    const caller = appRouter.createCaller(context(user(42)));
    await expect(caller.virtualShop.updateItemDotPosition({
      itemId: 123,
      dotX: 60.25,
      dotY: 41.75,
    })).resolves.toEqual({ itemId: 123, dotX: 60.25, dotY: 41.75 });
    expect(virtualShop.updateVirtualShopItemDotPosition).toHaveBeenCalledWith({
      itemId: 123,
      dotX: 60.25,
      dotY: 41.75,
      user: { id: 42, role: "user" },
    });
  });
});
