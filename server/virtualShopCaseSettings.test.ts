import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import type { TrpcContext } from "./_core/context";

vi.mock("./virtualShop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./virtualShop")>();
  return { ...actual, updateVirtualShopCases: vi.fn() };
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
    openId: `test-case-settings-${id}`,
    email: null,
    name: "Case settings test",
    loginMethod: "test",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  } as NonNullable<TrpcContext["user"]>;
}

describe("virtual shop case settings access", () => {
  beforeEach(() => vi.clearAllMocks());

  it("recognizes only the shop owner and super-admin as managers", () => {
    expect(virtualShop.canManageVirtualShopItemOwner(17, user(17))).toBe(true);
    expect(virtualShop.canManageVirtualShopItemOwner(17, user(88, "admin"))).toBe(true);
    expect(virtualShop.canManageVirtualShopItemOwner(17, user(88))).toBe(false);
  });

  const input = {
    shopId: 17,
    cases: [{ id: 31, title: "Test case", isOpen: false, displayLayout: "portrait" as const }],
  };

  it("rejects unauthenticated writes with 401", async () => {
    const caller = appRouter.createCaller(context(null));
    await expect(caller.virtualShop.updateCases(input)).rejects.toMatchObject<Partial<TRPCError>>({
      code: "UNAUTHORIZED",
    });
    expect(virtualShop.updateVirtualShopCases).not.toHaveBeenCalled();
  });

  it("returns 403 for a signed-in non-owner when the service denies access", async () => {
    vi.mocked(virtualShop.updateVirtualShopCases).mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "Only the shop owner can edit cases",
    });
    const caller = appRouter.createCaller(context(user(44)));
    await expect(caller.virtualShop.updateCases(input)).rejects.toMatchObject<Partial<TRPCError>>({
      code: "FORBIDDEN",
    });
  });

  it("passes settings for owner or admin to the protected service", async () => {
    vi.mocked(virtualShop.updateVirtualShopCases).mockResolvedValue({
      ok: true,
      cases: [{ id: 31, title: "Test case", sortOrder: 1, manualSortLocked: true, isOpen: false, displayLayout: "portrait" }],
    });
    const caller = appRouter.createCaller(context(user(17)));
    await expect(caller.virtualShop.updateCases(input)).resolves.toMatchObject({
      cases: [{ isOpen: false, displayLayout: "portrait" }],
    });
    expect(virtualShop.updateVirtualShopCases).toHaveBeenCalledWith({
      ...input,
      user: { id: 17, role: "user" },
    });
  });
});
