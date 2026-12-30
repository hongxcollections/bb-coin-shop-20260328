import { eq, ne, desc, asc, and, or, gte, lte, gt, sql, inArray, isNull, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { createPool } from "mysql2/promise";
import { InsertUser, users, auctions, InsertAuction, auctionImages, InsertAuctionImage, bids, InsertBid, Auction, proxyBids, proxyBidLogs, notificationSettings, NotificationSettings, favorites, siteSettings, sellerDeposits, depositTransactions, subscriptionPlans, userSubscriptions, merchantApplications, InsertMerchantApplication, commissionRefundRequests, depositTopUpRequests, depositTierPresets, depositTierChangeRequests, merchantProducts, MerchantProduct, featuredListings, FeaturedListing, auctionChatRooms, auctionChatMessages, AuctionChatRoom, AuctionChatMessage, auctionChatMessageReactions, AuctionChatMessageReaction, merchantAuctionSessions, groupAuctionRounds, groupAuctionItems, groupAuctionImages } from "../drizzle/schema";
import { auctionComments, merchantAuctionSessionItems } from "../drizzle/schema";
import { ENV } from './_core/env';
import { pingAuctionOg, pingProductOg } from './_core/facebook-og-refresh';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _db: any = null;
let _pool: any = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  const dbUrl = ENV.databaseUrl || process.env.DATABASE_URL || "";
  if (!_db && dbUrl) {
    try {
      // Parse database URL and add proper SSL config for TiDB Cloud / Railway MySQL
      const url = new URL(dbUrl);
      const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      const pool = createPool({
        host: url.hostname,
        port: parseInt(url.port || (isLocalhost ? "3306" : "4000")),
        user: url.username,
        password: url.password || undefined,
        database: url.pathname.slice(1),
        ssl: isLocalhost ? undefined : { rejectUnauthorized: false },
        waitForConnections: true,
        connectionLimit: 20,
        queueLimit: 0,
        connectTimeout: 10000,
        idleTimeout: 60000,
        enableKeepAlive: true,
        keepAliveInitialDelay: 30000,
      });
      _pool = pool;
      _db = drizzle(pool);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

/** 取得底層 mysql2 pool（用於 raw SQL 查詢） */
export async function getRawPool() {
  await getDb();
  return _pool;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod", "photoUrl"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserById(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function updateUserNotificationPrefs(
  userId: number,
  prefs: { notifyOutbid?: number; notifyWon?: number; notifyEndingSoon?: number }
): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await db.update(users).set(prefs).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error('[Database] Failed to update notification prefs:', error);
    return false;
  }
}

export async function getAuctions(limit = 20, offset = 0, category?: string) {
  const db = await getDb();
  if (!db) return [];
  if (process.env.FB_PROXY_ENABLED === 'true') {
    try { const { ensureFbProxyTables } = await import('./fbProxy/service'); await ensureFbProxyTables(); } catch {}
  }
  try {
    const baseQuery = db
      .select({
        id: auctions.id,
        title: auctions.title,
        description: auctions.description,
        startingPrice: auctions.startingPrice,
        currentPrice: auctions.currentPrice,
        highestBidderId: auctions.highestBidderId,
        highestBidderName: users.name,
        highestBidderIsAnonymous: sql<number>`COALESCE((SELECT isAnonymous FROM bids WHERE auctionId = ${auctions.id} AND userId = ${auctions.highestBidderId} ORDER BY id DESC LIMIT 1), 0)`,
        sellerName: sql<string | null>`COALESCE(NULLIF(TRIM((SELECT ma.merchantName FROM merchantApplications ma WHERE ma.userId = ${auctions.createdBy} AND ma.status = 'approved' ORDER BY ma.createdAt DESC LIMIT 1)), ''), CASE WHEN COALESCE(${auctions.isDisplayOnly}, 0) = 1 THEN NULL ELSE (SELECT name FROM users WHERE id = ${auctions.createdBy}) END)`,
        sellerPhotoUrl: sql<string | null>`(SELECT COALESCE(NULLIF(TRIM(ma.merchantIcon),''), NULLIF(TRIM(u.photoUrl),'')) FROM users u LEFT JOIN merchantApplications ma ON ma.userId = u.id AND ma.status = 'approved' WHERE u.id = ${auctions.createdBy} LIMIT 1)`,
        endTime: auctions.endTime,
        status: auctions.status,
        fbPostUrl: auctions.fbPostUrl,
        bidIncrement: auctions.bidIncrement,
        currency: auctions.currency,
        category: auctions.category,
        createdBy: auctions.createdBy,
        createdAt: auctions.createdAt,
        updatedAt: auctions.updatedAt,
        videoUrl: auctions.videoUrl,
        antiSnipeEnabled: auctions.antiSnipeEnabled,
        antiSnipeMinutes: auctions.antiSnipeMinutes,
        extendMinutes: auctions.extendMinutes,
        fbShareTemplate: sql<string | null>`(SELECT fbShareTemplate FROM merchant_settings WHERE userId = ${auctions.createdBy} LIMIT 1)`,
        displayMode: auctions.displayMode,
        reservePrice: auctions.reservePrice,
      isDisplayOnly: auctions.isDisplayOnly,
      externalUrl: auctions.externalUrl,
      leaderName: auctions.leaderName,
      nextBid: auctions.nextBid,
      displayStatus: auctions.displayStatus,
      finalPrice: auctions.finalPrice,
        bidCount: sql<number>`((SELECT COUNT(*) FROM bids WHERE bids.auctionId = ${auctions.id}) + (SELECT COUNT(*) FROM auctionComments WHERE auctionComments.auctionId = ${auctions.id}))`,
        // FB 代理出價公開資料：只出開關同登記人數，唔出名同上限（展示型預設開，逐帖關／全域暫停先熄）
        // flag 關閉時唔引用 fbProxy 表，完全唔影響現有列表
        ...(process.env.FB_PROXY_ENABLED === 'true'
          ? {
              fbProxyEnabled: sql<number>`(CASE WHEN (COALESCE(${auctions.isDisplayOnly}, 0) = 1 AND NOT EXISTS (SELECT 1 FROM fbProxyCampaigns c WHERE c.auctionId = ${auctions.id} AND c.enabled = 0) AND NOT EXISTS (SELECT 1 FROM fbProxySettings s WHERE s.id = 1 AND s.globalEnabled = 0)) THEN 1 ELSE 0 END)`,
              fbProxyCount: sql<number>`(CASE WHEN (COALESCE(${auctions.isDisplayOnly}, 0) = 1 AND NOT EXISTS (SELECT 1 FROM fbProxyCampaigns c WHERE c.auctionId = ${auctions.id} AND c.enabled = 0) AND NOT EXISTS (SELECT 1 FROM fbProxySettings s WHERE s.id = 1 AND s.globalEnabled = 0)) THEN (SELECT COUNT(*) FROM fbProxyRegistrations r WHERE r.auctionId = ${auctions.id} AND r.status = 'active') ELSE 0 END)`,
            }
          : { fbProxyEnabled: sql<number>`0`, fbProxyCount: sql<number>`0` }),
      })
      .from(auctions)
      .leftJoin(users, eq(auctions.highestBidderId, users.id));

    const baseConditions = [
      sql`${auctions.status} != 'draft'`,
      sql`(${auctions.archived} = 0 OR ${auctions.archived} IS NULL)`,
    ];
    const unsoldCondition = sql`NOT (${auctions.status} = 'ended' AND ${auctions.highestBidderId} IS NULL AND COALESCE((SELECT showUnsoldEnded FROM merchant_settings WHERE userId = ${auctions.createdBy} LIMIT 1), 0) = 0 AND COALESCE(${auctions.isDisplayOnly}, 0) = 0)`;
    if (category && category !== 'all') {
      baseConditions.push(sql`(${auctions.category} = ${category} OR ${auctions.category} LIKE ${`${category}|%`} OR ${auctions.category} LIKE ${`%|${category}`} OR ${auctions.category} LIKE ${`%|${category}|%`})`);
    }

    const orderBy = [
      sql`CASE WHEN ${auctions.status} = 'active' THEN 0 ELSE 1 END`,
      // 結標時間早嘅排先（Yee 2026-12-30：就快結標唔好俾代理登記遮住）
      sql`CASE WHEN ${auctions.status} = 'active' THEN ${auctions.endTime} ELSE NULL END`,
      // 同一結標時間，有代理登記嘅貨優先顯示（推廣）
      ...(process.env.FB_PROXY_ENABLED === 'true'
        ? [sql`CASE WHEN (COALESCE(${auctions.isDisplayOnly}, 0) = 1 AND NOT EXISTS (SELECT 1 FROM fbProxyCampaigns c WHERE c.auctionId = ${auctions.id} AND c.enabled = 0) AND NOT EXISTS (SELECT 1 FROM fbProxySettings s WHERE s.id = 1 AND s.globalEnabled = 0)) AND EXISTS (SELECT 1 FROM fbProxyRegistrations r WHERE r.auctionId = ${auctions.id} AND r.status = 'active') THEN 0 ELSE 1 END`]
        : []),
      desc(auctions.createdAt),
    ] as const;

    try {
      return await baseQuery
        .where(and(...baseConditions, unsoldCondition))
        .orderBy(...orderBy)
        .limit(limit)
        .offset(offset);
    } catch {
      // Fallback: if showUnsoldEnded column doesn't exist yet, run without that condition
      return await baseQuery
        .where(and(...baseConditions))
        .orderBy(...orderBy)
        .limit(limit)
        .offset(offset);
    }
  } catch (error) {
    console.error('[Database] Failed to get auctions:', error);
    return [];
  }
}

export async function getAuctionById(id: number) {
  const db = await getDb();
  if (!db) return undefined;

  try {
    const result = await db
      .select({
        id: auctions.id,
        title: auctions.title,
        description: auctions.description,
        startingPrice: auctions.startingPrice,
        currentPrice: auctions.currentPrice,
        highestBidderId: auctions.highestBidderId,
        sellerName: sql<string | null>`COALESCE(NULLIF(TRIM((SELECT ma.merchantName FROM merchantApplications ma WHERE ma.userId = ${auctions.createdBy} AND ma.status = 'approved' ORDER BY ma.createdAt DESC LIMIT 1)), ''), CASE WHEN COALESCE(${auctions.isDisplayOnly}, 0) = 1 THEN NULL ELSE (SELECT name FROM users WHERE id = ${auctions.createdBy}) END)`,
        endTime: auctions.endTime,
        status: auctions.status,
        fbPostUrl: auctions.fbPostUrl,
        bidIncrement: auctions.bidIncrement,
        currency: auctions.currency,
        category: auctions.category,
        createdBy: auctions.createdBy,
        createdAt: auctions.createdAt,
        updatedAt: auctions.updatedAt,
        antiSnipeEnabled: auctions.antiSnipeEnabled,
        antiSnipeMinutes: auctions.antiSnipeMinutes,
        extendMinutes: auctions.extendMinutes,
        antiSnipeMemberLevels: auctions.antiSnipeMemberLevels,
        archived: auctions.archived,
        videoUrl: auctions.videoUrl,
        privateNote: auctions.privateNote,
        displayMode: auctions.displayMode,
        sellerPhotoUrl: sql<string | null>`(SELECT COALESCE(NULLIF(TRIM(ma.merchantIcon),''), NULLIF(TRIM(u.photoUrl),'')) FROM users u LEFT JOIN merchantApplications ma ON ma.userId = u.id AND ma.status = 'approved' WHERE u.id = ${auctions.createdBy} LIMIT 1)`,
        fbShareTemplate: sql<string | null>`(SELECT fbShareTemplate FROM merchant_settings WHERE userId = ${auctions.createdBy} LIMIT 1)`,
        reservePrice: auctions.reservePrice,
        isDisplayOnly: auctions.isDisplayOnly,
        externalUrl: auctions.externalUrl,
        leaderName: auctions.leaderName,
        nextBid: auctions.nextBid,
        displayStatus: auctions.displayStatus,
        finalPrice: auctions.finalPrice,
      })
      .from(auctions)
      .where(eq(auctions.id, id))
      .limit(1);
    return result.length > 0 ? result[0] : undefined;
  } catch (error) {
    console.error('[Database] Failed to get auction:', error);
    return undefined;
  }
}

export async function getAuctionImages(auctionId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select()
      .from(auctionImages)
      .where(eq(auctionImages.auctionId, auctionId))
      .orderBy(auctionImages.displayOrder);
    return result;
  } catch (error) {
    console.error('[Database] Failed to get auction images:', error);
    return [];
  }
}

export async function getBidHistory(auctionId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: bids.id,
        auctionId: bids.auctionId,
        userId: bids.userId,
        bidAmount: bids.bidAmount,
        isAnonymous: bids.isAnonymous,
        createdAt: bids.createdAt,
        username: users.name,
        memberLevel: users.memberLevel,
      })
      .from(bids)
      .leftJoin(users, eq(bids.userId, users.id))
      .where(eq(bids.auctionId, auctionId))
      .orderBy(desc(bids.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get bid history:', error);
    return [];
  }
}

export async function getUserBids(userId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: bids.id,
        auctionId: bids.auctionId,
        bidAmount: bids.bidAmount,
        createdAt: bids.createdAt,
        auctionTitle: auctions.title,
      })
      .from(bids)
      .leftJoin(auctions, eq(bids.auctionId, auctions.id))
      .where(eq(bids.userId, userId))
      .orderBy(desc(bids.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get user bids:', error);
    return [];
  }
}

export async function getUserBidsGrouped(userId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    // Get all bids with auction info, ordered newest first
    const rows = await db
      .select({
        id: bids.id,
        auctionId: bids.auctionId,
        bidAmount: bids.bidAmount,
        createdAt: bids.createdAt,
        auctionTitle: auctions.title,
        auctionStatus: auctions.status,
        auctionEndTime: auctions.endTime,
        auctionCurrency: auctions.currency,
      })
      .from(bids)
      .leftJoin(auctions, eq(bids.auctionId, auctions.id))
      .where(eq(bids.userId, userId))
      .orderBy(desc(bids.createdAt));

    // For each unique auctionId, find the highest bidder using a single batch query
    const auctionIds = Array.from(new Set<number>(rows.map((r: { auctionId: number | null }) => r.auctionId).filter((id: number | null): id is number => id !== null)));
    const winnerMap = new Map<number, number>(); // auctionId -> highest bidder userId
    if (auctionIds.length > 0) {
      // Single batch query: get highest bid per auction using GROUP BY
      const topBids = await db
        .select({
          auctionId: bids.auctionId,
          userId: bids.userId,
          maxBid: sql<string>`MAX(${bids.bidAmount})`,
        })
        .from(bids)
        .where(inArray(bids.auctionId, auctionIds))
        .groupBy(bids.auctionId, bids.userId);
      // For each auction, find the userId with the highest bid
      const auctionMaxBid = new Map<number, number>(); // auctionId -> maxBid
      for (const row of topBids) {
        if (row.auctionId === null) continue;
        const bid = parseFloat(row.maxBid);
        const existing = auctionMaxBid.get(row.auctionId);
        if (existing === undefined || bid > existing) {
          auctionMaxBid.set(row.auctionId, bid);
          winnerMap.set(row.auctionId, row.userId);
        }
      }
    }

    // Group by auctionId, preserving insertion order (newest bid first per group)
    const groupMap = new Map<number, {
      auctionId: number;
      auctionTitle: string | null;
      auctionStatus: string | null;
      auctionEndTime: number | null;
      auctionCurrency: string | null;
      latestBid: number;
      latestBidAt: Date | null;
      totalBids: number;
      isWinner: boolean;
      bids: Array<{ id: number; bidAmount: number; createdAt: Date | null }>;
    }>();

    for (const row of rows) {
      const key = row.auctionId ?? 0;
      if (!groupMap.has(key)) {
        // isWinner: auction ended AND this user is the highest bidder
        const auctionEnded = (row.auctionStatus === 'ended') ||
          (row.auctionEndTime !== null && row.auctionEndTime < Date.now());
        const isWinner = auctionEnded && winnerMap.get(key) === userId;
        groupMap.set(key, {
          auctionId: key,
          auctionTitle: row.auctionTitle ?? null,
          auctionStatus: row.auctionStatus ?? null,
          auctionEndTime: row.auctionEndTime ?? null,
          auctionCurrency: row.auctionCurrency ?? null,
          latestBid: row.bidAmount ?? 0,
          latestBidAt: row.createdAt ?? null,
          totalBids: 0,
          isWinner,
          bids: [],
        });
      }
      const group = groupMap.get(key)!;
      group.totalBids++;
      group.bids.push({ id: row.id, bidAmount: row.bidAmount ?? 0, createdAt: row.createdAt ?? null });
    }

    // Return as array sorted by latestBidAt descending
    return Array.from(groupMap.values()).sort(
      (a, b) => (b.latestBidAt?.getTime() ?? 0) - (a.latestBidAt?.getTime() ?? 0)
    );
  } catch (error) {
    console.error('[Database] Failed to get grouped user bids:', error);
    return [];
  }
}

export async function createAuction(data: InsertAuction) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    await db.insert(auctions).values(data);
    const insertedAuction = await db.select().from(auctions).where(eq(auctions.title, data.title)).orderBy(desc(auctions.createdAt)).limit(1);
    if (!insertedAuction[0]) {
      throw new Error('Failed to retrieve created auction');
    }
    // Fire-and-forget: 通知 FB 抓 OG cache（避免 first-share 空白卡）
    try { pingAuctionOg(insertedAuction[0].id); } catch {}
    return insertedAuction[0];
  } catch (error) {
    console.error('[Database] Failed to create auction:', error);
    throw error;
  }
}

export async function updateAuction(id: number, data: Partial<InsertAuction>) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const result = await db
      .update(auctions)
      .set(data)
      .where(eq(auctions.id, id));
    return result;
  } catch (error) {
    console.error('[Database] Failed to update auction:', error);
    throw error;
  }
}

export async function deleteAuction(id: number) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    // 清理拍賣相關資料，避免永久刪除後留下孤兒出價、收藏、留言或聊天室。
    const rooms = await db.select({ id: auctionChatRooms.id })
      .from(auctionChatRooms)
      .where(eq(auctionChatRooms.auctionId, id));
    if (rooms.length > 0) {
      const roomIds = rooms.map((room) => room.id);
      await db.delete(auctionChatMessageReactions).where(inArray(auctionChatMessageReactions.roomId, roomIds));
      await db.delete(auctionChatMessages).where(inArray(auctionChatMessages.roomId, roomIds));
      await db.delete(auctionChatRooms).where(inArray(auctionChatRooms.id, roomIds));
    }
    await db.delete(auctionComments).where(eq(auctionComments.auctionId, id));
    await db.delete(proxyBidLogs).where(eq(proxyBidLogs.auctionId, id));
    await db.delete(proxyBids).where(eq(proxyBids.auctionId, id));
    await db.delete(favorites).where(eq(favorites.auctionId, id));
    await db.delete(merchantAuctionSessionItems).where(eq(merchantAuctionSessionItems.auctionId, id));
    await db.delete(auctionImages).where(eq(auctionImages.auctionId, id));
    await db.delete(bids).where(eq(bids.auctionId, id));
    const result = await db.delete(auctions).where(eq(auctions.id, id));
    return result;
  } catch (error) {
    console.error('[Database] Failed to delete auction:', error);
    throw error;
  }
}

export async function addAuctionImage(data: InsertAuctionImage) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const result = await db.insert(auctionImages).values(data);
    return result;
  } catch (error) {
    console.error('[Database] Failed to add auction image:', error);
    throw error;
  }
}

/** Return any one existing auction image URL from the DB (used for seeding test listings) */
export async function getAnyExistingImageUrl(): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const rows = await db.select({ imageUrl: auctionImages.imageUrl })
      .from(auctionImages)
      .limit(1);
    return rows[0]?.imageUrl ?? null;
  } catch {
    return null;
  }
}

export async function deleteAuctionImage(imageId: number) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const result = await db.delete(auctionImages).where(eq(auctionImages.id, imageId));
    return result;
  } catch (error) {
    console.error('[Database] Failed to delete auction image:', error);
    throw error;
  }
}

export async function placeBid(data: InsertBid) {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const result = await db.insert(bids).values(data);
    return result;
  } catch (error) {
    console.error('[Database] Failed to place bid:', error);
    throw error;
  }
}

export async function getAuctionsByCreator(userId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: auctions.id,
        title: auctions.title,
        description: auctions.description,
        startingPrice: auctions.startingPrice,
        currentPrice: auctions.currentPrice,
        highestBidderId: auctions.highestBidderId,
        highestBidderName: users.name,
        highestBidderIsAnonymous: sql<number>`COALESCE((SELECT isAnonymous FROM bids WHERE auctionId = ${auctions.id} AND userId = ${auctions.highestBidderId} ORDER BY id DESC LIMIT 1), 0)`,
        endTime: auctions.endTime,
        status: auctions.status,
        fbPostUrl: auctions.fbPostUrl,
        bidIncrement: auctions.bidIncrement,
        currency: auctions.currency,
        createdBy: auctions.createdBy,
        createdAt: auctions.createdAt,
        updatedAt: auctions.updatedAt,
        relistSourceId: auctions.relistSourceId,
        category: auctions.category,
        antiSnipeEnabled: auctions.antiSnipeEnabled,
        antiSnipeMinutes: auctions.antiSnipeMinutes,
        extendMinutes: auctions.extendMinutes,
        videoUrl: auctions.videoUrl,
        privateNote: auctions.privateNote,
        displayMode: auctions.displayMode,
        reservePrice: auctions.reservePrice,
        isDisplayOnly: auctions.isDisplayOnly,
        externalUrl: auctions.externalUrl,
        leaderName: auctions.leaderName,
        nextBid: auctions.nextBid,
        displayStatus: auctions.displayStatus,
        finalPrice: auctions.finalPrice,
        bidCount: sql<number>`(SELECT COUNT(*) FROM bids WHERE bids.auctionId = ${auctions.id})`,
      })
      .from(auctions)
      .leftJoin(users, eq(auctions.highestBidderId, users.id))
      .where(and(eq(auctions.createdBy, userId), or(eq(auctions.archived, 0), isNull(auctions.archived))))
      .orderBy(
        sql`CASE WHEN ${auctions.status} = 'active' THEN 0 ELSE 1 END`,
        sql`CASE WHEN ${auctions.status} = 'active' THEN ${auctions.endTime} ELSE NULL END`,
        desc(auctions.createdAt)
      );
    return result;
  } catch (error) {
    console.error('[Database] Failed to get auctions by creator:', error);
    return [];
  }
}

const ARCHIVED_SELECT = {
  id: auctions.id,
  title: auctions.title,
  description: auctions.description,
  startingPrice: auctions.startingPrice,
  currentPrice: auctions.currentPrice,
  highestBidderId: auctions.highestBidderId,
  highestBidderName: users.name,
  highestBidderIsAnonymous: sql<number>`COALESCE((SELECT isAnonymous FROM bids WHERE auctionId = ${auctions.id} AND userId = ${auctions.highestBidderId} ORDER BY id DESC LIMIT 1), 0)`,
  endTime: auctions.endTime,
  status: auctions.status,
  fbPostUrl: auctions.fbPostUrl,
  bidIncrement: auctions.bidIncrement,
  currency: auctions.currency,
  category: auctions.category,
  createdBy: auctions.createdBy,
  createdAt: auctions.createdAt,
  updatedAt: auctions.updatedAt,
  archivedAt: auctions.archivedAt,
  relistSourceId: auctions.relistSourceId,
  archived: auctions.archived,
  videoUrl: auctions.videoUrl,
} as const;

export async function getArchivedAuctions() {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select(ARCHIVED_SELECT)
      .from(auctions)
      .leftJoin(users, eq(auctions.highestBidderId, users.id))
      .where(eq(auctions.archived, 1))
      .orderBy(desc(auctions.archivedAt), desc(auctions.updatedAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get archived auctions:', error);
    return [];
  }
}

export type ArchivedFilter = {
  // Accept string so callers don't need to cast to the narrow enum type
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  category?: any;
  dateFrom?: Date;
  dateTo?: Date;
};

export async function getArchivedAuctionsFiltered(filter: ArchivedFilter) {
  const db = await getDb();
  if (!db) return [];

  try {
    const conditions = [eq(auctions.archived, 1)];
    if (filter.category) {
      conditions.push(sql`${auctions.category} = ${filter.category}`);
    }
    if (filter.dateFrom) {
      conditions.push(gte(auctions.archivedAt, filter.dateFrom));
    }
    if (filter.dateTo) {
      // include the whole day of dateTo
      const endOfDay = new Date(filter.dateTo);
      endOfDay.setHours(23, 59, 59, 999);
      conditions.push(lte(auctions.archivedAt, endOfDay));
    }

    const result = await db
      .select(ARCHIVED_SELECT)
      .from(auctions)
      .leftJoin(users, eq(auctions.highestBidderId, users.id))
      .where(and(...conditions))
      .orderBy(desc(auctions.archivedAt), desc(auctions.updatedAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get filtered archived auctions:', error);
    return [];
  }
}

export async function getDraftAuctions() {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select()
      .from(auctions)
      .where(eq(auctions.status, 'draft'))
      .orderBy(desc(auctions.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get draft auctions:', error);
    return [];
  }
}

// ── Proxy Bids ──────────────────────────────────────────────────────────────

/**
 * Set or update a user's proxy bid for an auction.
 * Uses INSERT ... ON DUPLICATE KEY UPDATE to upsert.
 */
export async function setProxyBid(auctionId: number, userId: number, maxAmount: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  try {
    await db
      .insert(proxyBids)
      .values({ auctionId, userId, maxAmount: maxAmount.toString(), isActive: 1 })
      .onDuplicateKeyUpdate({ set: { maxAmount: maxAmount.toString(), isActive: 1, updatedAt: new Date() } });
    return { success: true };
  } catch (error) {
    console.error("[Database] Failed to set proxy bid:", error);
    throw error;
  }
}

/**
 * Get a user's active proxy bid for a specific auction.
 */
export async function getProxyBid(auctionId: number, userId: number) {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db
      .select()
      .from(proxyBids)
      .where(and(eq(proxyBids.auctionId, auctionId), eq(proxyBids.userId, userId), eq(proxyBids.isActive, 1)))
      .limit(1);
    return result[0] ?? null;
  } catch (error) {
    console.error("[Database] Failed to get proxy bid:", error);
    return null;
  }
}

/**
 * Get all active proxy bids for an auction, ordered by maxAmount descending.
 * Excludes the current highest bidder to find competing proxies.
 */
export async function getActiveProxiesForAuction(auctionId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select()
      .from(proxyBids)
      .where(and(eq(proxyBids.auctionId, auctionId), eq(proxyBids.isActive, 1)))
      .orderBy(desc(proxyBids.maxAmount));
    return result;
  } catch (error) {
    console.error("[Database] Failed to get active proxies:", error);
    return [];
  }
}

/**
 * Deactivate a user's proxy bid (e.g. when auction ends or user cancels).
 */
export async function deactivateProxyBid(auctionId: number, userId: number) {
  const db = await getDb();
  if (!db) return;

  try {
    await db
      .update(proxyBids)
      .set({ isActive: 0 })
      .where(and(eq(proxyBids.auctionId, auctionId), eq(proxyBids.userId, userId)));
  } catch (error) {
    console.error("[Database] Failed to deactivate proxy bid:", error);
  }
}

// ── Proxy Bid Logs ──────────────────────────────────────────────────────────

/**
 * Insert a proxy bid log entry when the engine fires an automatic bid.
 */
export async function insertProxyBidLog(entry: {
  auctionId: number;
  round: number;
  triggerUserId: number;
  triggerAmount: number;
  proxyUserId: number;
  proxyAmount: number;
}) {
  const db = await getDb();
  if (!db) return;

  try {
    await db.insert(proxyBidLogs).values({
      auctionId: entry.auctionId,
      round: entry.round,
      triggerUserId: entry.triggerUserId,
      triggerAmount: entry.triggerAmount.toString(),
      proxyUserId: entry.proxyUserId,
      proxyAmount: entry.proxyAmount.toString(),
    });
  } catch (error) {
    console.error("[Database] Failed to insert proxy bid log:", error);
  }
}

/**
 * Get all proxy bid logs for an auction, joined with user names.
 */
export async function getProxyBidLogs(auctionId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const triggerUser = { id: users.id, name: users.name };
    // Use two separate queries and join in memory to avoid complex alias issues
    const logs = await db
      .select({
        id: proxyBidLogs.id,
        auctionId: proxyBidLogs.auctionId,
        round: proxyBidLogs.round,
        triggerUserId: proxyBidLogs.triggerUserId,
        triggerAmount: proxyBidLogs.triggerAmount,
        proxyUserId: proxyBidLogs.proxyUserId,
        proxyAmount: proxyBidLogs.proxyAmount,
        createdAt: proxyBidLogs.createdAt,
      })
      .from(proxyBidLogs)
      .where(eq(proxyBidLogs.auctionId, auctionId))
      .orderBy(desc(proxyBidLogs.createdAt));

    if (logs.length === 0) return [];

    // Collect unique user IDs and fetch names
    const allUserIds = logs.flatMap((l: { triggerUserId: number; proxyUserId: number }) => [l.triggerUserId, l.proxyUserId]);
    const userIds = Array.from(new Set(allUserIds));

    // Guard: avoid IN () which causes SQL error
    if (userIds.length === 0) return logs.map((log: { triggerUserId: number; proxyUserId: number; id: number; auctionId: number; round: number; triggerAmount: string; proxyAmount: string; createdAt: Date }) => ({
      ...log,
      triggerUserName: `用戶 ${log.triggerUserId}`,
      proxyUserName: `用戶 ${log.proxyUserId}`,
    }));
    const userRows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(sql`${users.id} IN (${sql.join(userIds.map(id => sql`${id}`), sql`, `)})`);

    const userMap = new Map(userRows.map((u: { id: number; name: string | null }) => [u.id, u.name ?? `用戶 ${u.id}`]));

    return logs.map((log: { triggerUserId: number; proxyUserId: number; id: number; auctionId: number; round: number; triggerAmount: string; proxyAmount: string; createdAt: Date }) => ({
      ...log,
      triggerUserName: userMap.get(log.triggerUserId) ?? `用戶 ${log.triggerUserId}`,
      proxyUserName: userMap.get(log.proxyUserId) ?? `用戶 ${log.proxyUserId}`,
    }));
  } catch (error) {
    console.error("[Database] Failed to get proxy bid logs:", error);
    return [];
  }
}

// ─── Notification Settings ────────────────────────────────────────────────────

export async function getNotificationSettings(): Promise<NotificationSettings | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db.select().from(notificationSettings).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error("[Database] Failed to get notification settings:", error);
    return null;
  }
}

export async function upsertNotificationSettings(data: Partial<Omit<NotificationSettings, "id" | "updatedAt">>): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    // Always operate on row id=1 (single-row config)
    await db
      .insert(notificationSettings)
      .values({ id: 1, senderName: "hongxcollections", senderEmail: "ywkyee@gmail.com", ...data })
      .onDuplicateKeyUpdate({ set: data });
    return true;
  } catch (error) {
    console.error("[Database] Failed to upsert notification settings:", error);
    return false;
  }
}

// ─── Bidders for auction (for ending-soon notifications) ─────────────────────

export async function getBiddersForAuction(auctionId: number): Promise<{ userId: number; email: string | null; name: string | null }[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const rows = await db
      .selectDistinct({ userId: bids.userId, email: users.email, name: users.name })
      .from(bids)
      .innerJoin(users, eq(bids.userId, users.id))
      .where(eq(bids.auctionId, auctionId));
    return rows;
  } catch (error) {
    console.error("[Database] Failed to get bidders for auction:", error);
    return [];
  }
}

export async function updateUserEmail(userId: number, email: string): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    // 空字串代表清除電郵
    const value = email.trim() === '' ? null : email.trim();
    await db.update(users).set({ email: value } as Record<string, unknown>).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error("[Database] Failed to update user email:", error);
    return false;
  }
}

export async function updateUserName(userId: number, name: string): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await db.update(users).set({ name }).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error("[Database] Failed to update user name:", error);
    return false;
  }
}

export async function updateUserPhotoUrl(userId: number, photoUrl: string | null): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await db.update(users).set({ photoUrl }).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error("[Database] Failed to update user photoUrl:", error);
    return false;
  }
}

/**
 * Get all active auctions that are ending within the given number of minutes.
 * Used by the scheduler to trigger ending-soon notifications.
 */
export async function getActiveAuctionsEndingSoon(withinMinutes: number): Promise<{ id: number; title: string }[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const now = new Date();
    const threshold = new Date(now.getTime() + withinMinutes * 60 * 1000);
    const rows = await db
      .select({ id: auctions.id, title: auctions.title })
      .from(auctions)
      .where(
        and(
          eq(auctions.status, 'active'),
          eq(auctions.archived, 0),
          lte(auctions.endTime, threshold),
          gt(auctions.endTime, now)
        )
      );
    return rows;
  } catch (error) {
    console.error("[Database] Failed to get auctions ending soon:", error);
    return [];
  }
}

export async function getUserPublicStats(userId: number) {
  const db = await getDb();
  if (!db) return null;

  try {
    // Get user basic info + merchantIcon fallback for merchants without photoUrl
    const userRows = await db.execute(
      sql`SELECT u.id, u.name, u.createdAt,
            COALESCE(NULLIF(TRIM(u.photoUrl),''), NULLIF(TRIM(ma.merchantIcon),'')) AS photoUrl
          FROM users u
          LEFT JOIN merchantApplications ma ON ma.userId = u.id AND ma.status = 'approved'
          WHERE u.id = ${userId}
          LIMIT 1`
    );
    const rawRows = (Array.isArray(userRows) ? userRows[0] : userRows) as any[];
    if (!rawRows || rawRows.length === 0) return null;
    const user = rawRows[0];

    // Count distinct auctions the user has bid on
    const bidCountRows = await db
      .select({ count: sql<number>`COUNT(DISTINCT ${bids.auctionId})` })
      .from(bids)
      .where(eq(bids.userId, userId));
    const auctionsParticipated = Number(bidCountRows[0]?.count ?? 0);

    // Count auctions won (ended auctions where user is highest bidder)
    const wonRows = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(auctions)
      .where(
        and(
          eq(auctions.highestBidderId, userId),
          eq(auctions.status, 'ended')
        )
      );
    const auctionsWon = Number(wonRows[0]?.count ?? 0);

    return {
      id: user.id,
      name: user.name,
      createdAt: user.createdAt,
      photoUrl: user.photoUrl ?? null,
      memberLevel: (user.memberLevel ?? "bronze") as string,
      auctionsParticipated,
      auctionsWon,
    };
  } catch (error) {
    console.error('[Database] Failed to get user public stats:', error);
    return null;
  }
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        memberLevel: users.memberLevel,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get all users:', error);
    return [];
  }
}

export async function getRecentRegistrations(daysWindow: number, page: number, pageSize: number) {
  const db = await getDb();
  if (!db) return { rows: [], total: 0 };
  const safeDays = Math.max(1, Math.min(30, Math.floor(daysWindow)));
  const safePage = Math.max(1, Math.floor(page));
  const safeSize = Math.max(1, Math.min(100, Math.floor(pageSize)));
  const offset = (safePage - 1) * safeSize;
  try {
    const rows = await db.execute(sql`
      SELECT
        u.id,
        u.name,
        u.email,
        u.phone,
        u.role,
        u.memberLevel,
        u.createdAt,
        (SELECT ma.status FROM merchantApplications ma WHERE ma.userId = u.id ORDER BY ma.createdAt DESC LIMIT 1) AS merchantStatus,
        (SELECT ma.merchantName FROM merchantApplications ma WHERE ma.userId = u.id ORDER BY ma.createdAt DESC LIMIT 1) AS merchantName,
        (SELECT sp.name FROM user_subscriptions us LEFT JOIN subscription_plans sp ON sp.id = us.planId WHERE us.userId = u.id AND us.status = 'active' ORDER BY us.createdAt DESC LIMIT 1) AS planName,
        (SELECT sd.balance FROM seller_deposits sd WHERE sd.userId = u.id LIMIT 1) AS depositBalance
      FROM users u
      WHERE u.createdAt >= DATE_SUB(NOW(), INTERVAL ${safeDays} DAY)
      ORDER BY u.createdAt DESC
      LIMIT ${safeSize} OFFSET ${offset}
    `);
    const totalRes = await db.execute(sql`
      SELECT COUNT(*) AS cnt FROM users WHERE createdAt >= DATE_SUB(NOW(), INTERVAL ${safeDays} DAY)
    `);
    const data = (rows as unknown as [Array<Record<string, unknown>>])[0] ?? [];
    const totalArr = (totalRes as unknown as [Array<{ cnt: number | string }>])[0] ?? [];
    const total = Number(totalArr[0]?.cnt ?? 0);
    return { rows: data, total };
  } catch (error) {
    console.error('[Database] Failed to get recent registrations:', error);
    return { rows: [], total: 0 };
  }
}

export async function setUserMemberLevel(userId: number, memberLevel: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.update(users).set({ memberLevel } as Record<string, unknown>).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error('[Database] Failed to set member level:', error);
    return false;
  }
}

/**
 * 自動 VIP 升級檢查：當商戶同時符合以下三個條件，自動升級為 VIP：
 * 1. 商戶申請已批准（merchantApplication.status = 'approved'）
 * 2. 保證金有餘額（sellerDeposit.balance > 0）
 * 3. 有有效訂閱（userSubscription.status = 'active'）
 */
export async function checkAndUpgradeToVip(userId: number): Promise<boolean> {
  try {
    // 條件 1：商戶申請已批准
    const app = await getMerchantApplicationByUser(userId);
    if (!app || app.status !== 'approved') return false;

    // 條件 2：保證金餘額 > 0
    const deposit = await getOrCreateSellerDeposit(userId);
    const balance = deposit ? parseFloat(String(deposit.balance)) : 0;
    if (balance <= 0) return false;

    // 條件 3：有有效訂閱
    const sub = await getUserActiveSubscription(userId);
    if (!sub) return false;

    // 三個條件全部符合 → 升 VIP
    await setUserMemberLevel(userId, 'vip');
    console.log(`[VIP] 用戶 ${userId} 已自動升級為 VIP（三個條件全部達成）`);
    return true;
  } catch (err) {
    console.error('[VIP] checkAndUpgradeToVip 發生錯誤:', err);
    return false;
  }
}

export async function getAnonymousBids(options?: { page?: number; pageSize?: number }) {
  const db = await getDb();
  if (!db) return { bids: [], total: 0 };

  const page = options?.page ?? 1;
  const pageSize = options?.pageSize ?? 50;
  const offset = (page - 1) * pageSize;

  try {
    const result = await db
      .select({
        id: bids.id,
        auctionId: bids.auctionId,
        auctionTitle: auctions.title,
        userId: bids.userId,
        username: users.name,
        userEmail: users.email,
        memberLevel: users.memberLevel,
        bidAmount: bids.bidAmount,
        createdAt: bids.createdAt,
        isAnonymous: bids.isAnonymous,
      })
      .from(bids)
      .leftJoin(users, eq(bids.userId, users.id))
      .leftJoin(auctions, eq(bids.auctionId, auctions.id))
      .where(eq(bids.isAnonymous, 1))
      .orderBy(desc(bids.createdAt))
      .limit(pageSize)
      .offset(offset);

    // Count total
    const countResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(bids)
      .where(eq(bids.isAnonymous, 1));
    const total = Number((countResult[0] as { count: unknown })?.count ?? 0);

    return { bids: result, total };
  } catch (error) {
    console.error('[Database] Failed to get anonymous bids:', error);
    return { bids: [], total: 0 };
  }
}

/** Close expired auctions: set status='ended' for all active auctions past endTime.
 *  Returns the list of auction IDs that were just closed. */
export async function closeExpiredAuctions(): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const now = new Date();
    // Find active auctions whose endTime has passed
    const expired = await db
      .select({ id: auctions.id })
      .from(auctions)
      .where(
        and(
          eq(auctions.status, 'active'),
          eq(auctions.isDisplayOnly, 0),
          sql`${auctions.endTime} <= ${now}`
        )
      );
    if (expired.length === 0) return [];

    const ids = expired.map((a: { id: number }) => a.id);
    await db
      .update(auctions)
      .set({ status: 'ended', updatedAt: now })
      .where(inArray(auctions.id, ids));

    return ids;
  } catch (error) {
    console.error('[Database] Failed to close expired auctions:', error);
    return [];
  }
}

/** Insert winner auto-reply comment immediately when auction ends.
 *  Uses atomic claim (winnerAutoReplySentAt) to prevent duplicates. */
export async function sendWinnerAutoReply(auctionId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    const claimResult: any = await db.execute(sql`
      UPDATE auctions SET winnerAutoReplySentAt = NOW()
      WHERE id = ${auctionId}
        AND status = 'ended'
        AND highestBidderId IS NOT NULL
        AND winnerAutoReplySentAt IS NULL
    `);
    const affected = claimResult?.[0]?.affectedRows ?? claimResult?.affectedRows ?? 0;
    if (Number(affected) === 0) return;
    const rows: any = await db.execute(sql.raw(`
      SELECT a.createdBy, a.highestBidderId,
        (SELECT b.id FROM bids b WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC LIMIT 1) AS winnerBidId
      FROM auctions a WHERE a.id = ${auctionId} LIMIT 1
    `));
    const a = Array.isArray(rows[0]) ? rows[0][0] : (Array.isArray(rows) ? rows[0] : null);
    if (!a || !a.createdBy) return;
    const settings = await getMerchantSettings(Number(a.createdBy));
    const message = (settings as any).winnerAutoReplyMessage?.trim() || '恭喜成功得標！請聯繫商戶確認交收事宜🤝';
    const winnerBidId = a.winnerBidId != null ? Number(a.winnerBidId) : null;
    const { auctionComments } = await import('../drizzle/schema');
    await db.insert(auctionComments).values({
      auctionId,
      userId: Number(a.createdBy),
      content: message,
      ...(winnerBidId ? { replyToBidId: winnerBidId } : {}),
    });
  } catch (e) {
    console.error(`[WinnerAutoReply] auctionId=${auctionId} error:`, e);
  }
}

/** Dashboard statistics for admin panel */
export async function getDashboardStats() {
  const db = await getDb();
  if (!db) return null;

  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Active auctions count
    const activeResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(auctions)
      .where(and(eq(auctions.status, 'active'), sql`${auctions.endTime} > ${now}`));
    const activeCount = Number((activeResult[0] as { count: unknown })?.count ?? 0);

    // Total ended auctions
    const endedResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(auctions)
      .where(eq(auctions.status, 'ended'));
    const endedCount = Number((endedResult[0] as { count: unknown })?.count ?? 0);

    // Total bids count
    const bidCountResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(bids);
    const totalBids = Number((bidCountResult[0] as { count: unknown })?.count ?? 0);

    // Total users
    const userCountResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(users);
    const totalUsers = Number((userCountResult[0] as { count: unknown })?.count ?? 0);

    // Bids in last 7 days
    const recentBidsResult = await db
      .select({ count: sql`COUNT(*)` })
      .from(bids)
      .where(sql`${bids.createdAt} >= ${sevenDaysAgo}`);
    const recentBids = Number((recentBidsResult[0] as { count: unknown })?.count ?? 0);

    // Total transaction value (sum of currentPrice for ended auctions)
    const totalValueResult = await db
      .select({ total: sql`COALESCE(SUM(${auctions.currentPrice}), 0)` })
      .from(auctions)
      .where(eq(auctions.status, 'ended'));
    const totalValue = Number((totalValueResult[0] as { total: unknown })?.total ?? 0);

    // Recent 7-day transaction value
    const recentValueResult = await db
      .select({ total: sql`COALESCE(SUM(${auctions.currentPrice}), 0)` })
      .from(auctions)
      .where(and(eq(auctions.status, 'ended'), sql`${auctions.updatedAt} >= ${sevenDaysAgo}`));
    const recentValue = Number((recentValueResult[0] as { total: unknown })?.total ?? 0);

    // Top 5 most-bid auctions
    const topAuctions = await db
      .select({
        id: auctions.id,
        title: auctions.title,
        currentPrice: auctions.currentPrice,
        status: auctions.status,
        bidCount: sql`COUNT(${bids.id})`,
      })
      .from(auctions)
      .leftJoin(bids, eq(bids.auctionId, auctions.id))
      .groupBy(auctions.id)
      .orderBy(desc(sql`COUNT(${bids.id})`))
      .limit(5);

    // Bids per day for last 7 days
    const bidsPerDay = await db
      .select({
        day: sql`DATE(${bids.createdAt})`,
        count: sql`COUNT(*)`,
      })
      .from(bids)
      .where(sql`${bids.createdAt} >= ${sevenDaysAgo}`)
      .groupBy(sql`DATE(${bids.createdAt})`)
      .orderBy(sql`DATE(${bids.createdAt})`);

    return {
      activeCount,
      endedCount,
      totalBids,
      totalUsers,
      recentBids,
      totalValue,
      recentValue,
      topAuctions,
      bidsPerDay,
    };
  } catch (error) {
    console.error('[Database] Failed to get dashboard stats:', error);
    return null;
  }
}

// ── Favorites ──────────────────────────────────────────────────────────────

export async function toggleFavorite(userId: number, auctionId: number): Promise<{ isFavorited: boolean }> {
  const db = await getDb();
  if (!db) return { isFavorited: false };
  try {
    const existing = await db
      .select({ id: favorites.id })
      .from(favorites)
      .where(and(eq(favorites.userId, userId), eq(favorites.auctionId, auctionId)))
      .limit(1);
    if (existing.length > 0) {
      await db.delete(favorites).where(and(eq(favorites.userId, userId), eq(favorites.auctionId, auctionId)));
      return { isFavorited: false };
    } else {
      await db.insert(favorites).values({ userId, auctionId });
      return { isFavorited: true };
    }
  } catch (error) {
    console.error('[Database] Failed to toggle favorite:', error);
    return { isFavorited: false };
  }
}

export async function getUserFavorites(userId: number) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({
        id: auctions.id,
        title: auctions.title,
        currentPrice: auctions.currentPrice,
        endTime: auctions.endTime,
        status: auctions.status,
        currency: auctions.currency,
        category: auctions.category,
        favoritedAt: favorites.createdAt,
      })
      .from(favorites)
      .innerJoin(auctions, eq(favorites.auctionId, auctions.id))
      .where(eq(favorites.userId, userId))
      .orderBy(desc(favorites.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get user favorites:', error);
    return [];
  }
}

export async function getFavoriteIds(userId: number): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({ auctionId: favorites.auctionId })
      .from(favorites)
      .where(eq(favorites.userId, userId));
    return result.map((r: { auctionId: number }) => r.auctionId);
  } catch (error) {
    console.error('[Database] Failed to get favorite ids:', error);
    return [];
  }
}

// 查詢用戶得標記錄（已結束且自己是最高出價者）
export async function getMyWonAuctions(userId: number) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db.execute(sql`
      SELECT
        a.id,
        a.title,
        a.currency,
        a.currentPrice AS winningAmount,
        a.endTime,
        a.category,
        a.paymentStatus,
        (SELECT COUNT(*) FROM bids b WHERE b.auctionId = a.id) AS bidCount,
        (SELECT u.name FROM users u WHERE u.id = a.createdBy LIMIT 1) AS sellerName,
        (SELECT ma.whatsapp FROM merchantApplications ma WHERE ma.userId = a.createdBy AND ma.status = 'approved' LIMIT 1) AS sellerWhatsapp,
        (SELECT ma.facebook FROM merchantApplications ma WHERE ma.userId = a.createdBy AND ma.status = 'approved' LIMIT 1) AS sellerFacebook
      FROM auctions a
      WHERE a.status = 'ended'
        AND (SELECT b.userId FROM bids b WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) = ${userId}
      ORDER BY a.endTime DESC
    `);
    const rawRows = result as unknown as [Array<Record<string, unknown>>, unknown];
    const rows = Array.isArray(rawRows[0]) ? rawRows[0] : (rawRows as unknown as Array<Record<string, unknown>>);
    return rows.map(r => ({
      id: Number(r.id),
      title: String(r.title ?? ''),
      currency: String(r.currency ?? 'HKD'),
      winningAmount: r.winningAmount != null ? String(r.winningAmount) : '0',
      endTime: r.endTime,
      category: r.category != null ? String(r.category) : null,
      paymentStatus: r.paymentStatus != null ? String(r.paymentStatus) : null,
      bidCount: Number(r.bidCount ?? 0),
      sellerName: r.sellerName != null ? String(r.sellerName) : null,
      sellerWhatsapp: r.sellerWhatsapp != null ? String(r.sellerWhatsapp) : null,
      sellerFacebook: r.sellerFacebook != null ? String(r.sellerFacebook) : null,
    }));
  } catch (error) {
    console.error('[Database] Failed to get won auctions:', error);
    return [];
  }
}

// 匯出指定拍賣的所有出價記錄（管理員用）
export async function getAllBidsForExport(auctionId?: number) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({
        bidId: bids.id,
        auctionId: bids.auctionId,
        auctionTitle: auctions.title,
        userId: bids.userId,
        username: users.name,
        bidAmount: bids.bidAmount,
        currency: auctions.currency,
        isAnonymous: bids.isAnonymous,
        createdAt: bids.createdAt,
      })
      .from(bids)
      .innerJoin(auctions, eq(bids.auctionId, auctions.id))
      .innerJoin(users, eq(bids.userId, users.id))
      .where(auctionId ? eq(bids.auctionId, auctionId) : sql`1=1`)
      .orderBy(desc(bids.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to export bids:', error);
    return [];
  }
}

// ── Site Settings ──────────────────────────────────────────────────────────
export async function getSiteSetting(key: string): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db.select().from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
    return result.length > 0 ? result[0].value : null;
  } catch (error) {
    console.error('[Database] Failed to get site setting:', error);
    return null;
  }
}

export async function setSiteSetting(key: string, value: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.insert(siteSettings).values({ key, value }).onDuplicateKeyUpdate({ set: { value } });
    return true;
  } catch (error) {
    console.error('[Database] Failed to set site setting:', error);
    return false;
  }
}

export async function getAllSiteSettings(): Promise<Record<string, string>> {
  const db = await getDb();
  if (!db) return {};
  try {
    const rows = await db.select().from(siteSettings);
    return Object.fromEntries(rows.map((r: { key: string; value: string }) => [r.key, r.value]));
  } catch (error) {
    console.error('[Database] Failed to get all site settings:', error);
    return {};
  }
}

// 商戶查看自己拍賣的得標訂單
export async function getWonOrdersByCreator(creatorId: number) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db.execute(sql`
      SELECT
        a.id,
        a.title,
        a.currentPrice,
        a.currency,
        a.endTime,
        a.paymentStatus,
        (SELECT u.name FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) AS winnerName,
        (SELECT u.openId FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) AS winnerOpenId,
        (SELECT u.phone FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) AS winnerPhone,
        (SELECT b.bidAmount FROM bids b WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) AS winningAmount
      FROM auctions a
      WHERE a.status = 'ended'
        AND a.createdBy = ${creatorId}
        AND (a.archived = 0 OR a.archived IS NULL)
      ORDER BY a.endTime DESC
    `);
    const rawRows = result as unknown as [Array<Record<string, unknown>>, unknown];
    const rows = Array.isArray(rawRows[0]) ? rawRows[0] : (rawRows as unknown as Array<Record<string, unknown>>);
    console.log(`[myOrders] creatorId=${creatorId} → ${rows.length} orders found`);
    return rows.map(r => ({
      id: Number(r.id),
      title: String(r.title ?? ''),
      currentPrice: String(r.currentPrice ?? '0'),
      currency: String(r.currency ?? 'HKD'),
      endTime: r.endTime,
      paymentStatus: r.paymentStatus != null ? String(r.paymentStatus) : null,
      winnerName: r.winnerName != null ? String(r.winnerName) : null,
      winnerOpenId: r.winnerOpenId != null ? String(r.winnerOpenId) : null,
      winnerPhone: r.winnerPhone != null ? String(r.winnerPhone) : null,
      winningAmount: r.winningAmount != null ? String(r.winningAmount) : null,
    }));
  } catch (error) {
    console.error('[Database] Failed to get won orders by creator:', error);
    return [];
  }
}

// 管理員查看所有得標訂單
export async function getWonOrders() {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({
        id: auctions.id,
        title: auctions.title,
        currentPrice: auctions.currentPrice,
        currency: auctions.currency,
        endTime: auctions.endTime,
        paymentStatus: auctions.paymentStatus,
        winnerName: sql<string>`(SELECT u.name FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = ${auctions.id} ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1)`,
        winnerOpenId: sql<string>`(SELECT u.openId FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = ${auctions.id} ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1)`,
        winningAmount: sql<string>`(SELECT b.bidAmount FROM bids b WHERE b.auctionId = ${auctions.id} ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1)`,
      })
      .from(auctions)
      .where(eq(auctions.status, 'ended'))
      .orderBy(desc(auctions.endTime));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get won orders:', error);
    return [];
  }
}

// 更新付款狀態
export async function updatePaymentStatus(
  auctionId: number,
  status: 'pending_payment' | 'paid' | 'delivered',
  userId: number,
  isAdmin: boolean
): Promise<{ success: boolean; error?: string }> {
  const db = await getDb();
  if (!db) return { success: false, error: 'Database unavailable' };
  try {
    // 取得拍賣資料
    const [auction] = await db.select({
      id: auctions.id,
      status: auctions.status,
      paymentStatus: auctions.paymentStatus,
      highestBidderId: auctions.highestBidderId,
    }).from(auctions).where(eq(auctions.id, auctionId)).limit(1);

    if (!auction) return { success: false, error: '拍賣不存在' };
    if (auction.status !== 'ended') return { success: false, error: '拍賣尚未結束' };

    // 確認得標者
    const [topBid] = await db.select({ userId: bids.userId })
      .from(bids)
      .where(eq(bids.auctionId, auctionId))
      .orderBy(desc(bids.bidAmount), asc(bids.createdAt))
      .limit(1);

    if (!topBid) return { success: false, error: '找不到得標記錄' };

    // 權限控制：買家只能標記 pending_payment → paid，管理員可設定任何狀態
    if (!isAdmin) {
      if (topBid.userId !== userId) return { success: false, error: '您不是此拍賣的得標者' };
      if (status !== 'paid') return { success: false, error: '買家只能標記「已付款」' };
      if (auction.paymentStatus === 'delivered') return { success: false, error: '訂單已完成，無法修改' };
    }

    await db.update(auctions).set({ paymentStatus: status }).where(eq(auctions.id, auctionId));
    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to update payment status:', error);
    return { success: false, error: '更新失敗，請稍後再試' };
  }
}

// ── Seller Deposits (保證金) ──────────────────────────────────────────────

/**
 * Auto-create tables for seller deposits if they don't exist.
 * Called once on first access.
 */
let _depositTablesChecked = false;
async function ensureDepositTables() {
  if (_depositTablesChecked) return;
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS seller_deposits (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL UNIQUE,
        balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        requiredDeposit DECIMAL(12,2) NOT NULL DEFAULT 500.00,
        commissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500,
        isActive INT NOT NULL DEFAULT 1,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS deposit_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        depositId INT NOT NULL,
        userId INT NOT NULL,
        type ENUM('top_up','commission','refund','adjustment','promo_subscription') NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        balanceAfter DECIMAL(12,2) NOT NULL,
        description TEXT,
        relatedAuctionId INT,
        createdBy INT,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Ensure promo_subscription is in the enum for existing DBs that were created before this value was added
    try { await db.execute(sql`ALTER TABLE deposit_transactions MODIFY COLUMN type ENUM('top_up','commission','refund','adjustment','promo_subscription') NOT NULL`); } catch {}
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS depositTierPresets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        maintenancePct DECIMAL(5,2) NOT NULL DEFAULT 80.00,
        warningPct DECIMAL(5,2) NOT NULL DEFAULT 60.00,
        commissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500,
        description TEXT,
        isActive INT NOT NULL DEFAULT 1,
        sortOrder INT NOT NULL DEFAULT 0,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    // Safely add new columns to existing tables (ignore duplicate column errors)
    try { await db.execute(sql`ALTER TABLE depositTierPresets ADD COLUMN commissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500`); } catch {}
    try { await db.execute(sql`ALTER TABLE depositTierPresets ADD COLUMN productCommissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500`); } catch {}
    try { await db.execute(sql`ALTER TABLE seller_deposits ADD COLUMN productCommissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500`); } catch {}
    try { await db.execute(sql`ALTER TABLE seller_deposits ADD COLUMN currentTierId INT`); } catch {}
    try { await db.execute(sql`ALTER TABLE depositTopUpRequests ADD COLUMN tierId INT`); } catch {}
    // 商戶轉保證金套餐申請表
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS depositTierChangeRequests (
          id INT AUTO_INCREMENT PRIMARY KEY,
          userId INT NOT NULL,
          fromTierId INT NULL,
          toTierId INT NOT NULL,
          diffAmount DECIMAL(12,2) NOT NULL,
          paymentMethod VARCHAR(50) NULL,
          paymentReference VARCHAR(100) NULL,
          receiptUrl VARCHAR(500) NULL,
          note TEXT NULL,
          status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
          adminNote TEXT NULL,
          reviewedBy INT NULL,
          reviewedAt TIMESTAMP NULL,
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_dtcr_user (userId),
          INDEX idx_dtcr_status (status)
        )
      `);
    } catch {}
    try { await db.execute(sql`ALTER TABLE merchantApplications ADD COLUMN facebook VARCHAR(500)`); } catch {}
    try { await db.execute(sql`ALTER TABLE merchantApplications ADD COLUMN auctionClosingMessage TEXT`); } catch {}
    // ── Knowledge base articles table ──────────────────────────────────────────
    try {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS articles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(200) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        excerpt TEXT,
        content TEXT NOT NULL,
        imageUrl VARCHAR(500),
        category VARCHAR(50),
        isPublished INT NOT NULL DEFAULT 0,
        publishedAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT NOW(),
        updatedAt TIMESTAMP NOT NULL DEFAULT NOW() ON UPDATE NOW()
      )`);
    } catch {}
    try { await db.execute(sql`ALTER TABLE articles ADD COLUMN imageUrl VARCHAR(500) NULL`); } catch {}
    // Seed reviewed editorial articles. INSERT IGNORE keeps hand-edited records intact
    // while allowing existing installations to receive new knowledge-base content.
    try {
      const pool = await getRawPool();
      const seedArticles = [
          {
            slug: 'coin-collecting-guide',
            title: '香港錢幣收藏入門指南',
            category: '入門',
            excerpt: '踏入錢幣收藏世界的第一步——了解基本知識、選擇方向、建立自己的藏品系列。',
            content: `錢幣收藏（Numismatics）是香港歷史最悠久的收藏愛好之一，吸引了數以萬計的本地藏家。無論你是剛入門的新手，還是希望系統化整理藏品的資深玩家，本文都能為你提供實用的入門指引。

## 為什麼收藏錢幣？

錢幣是歷史的縮影。一枚小小的銀元，可能記載著清朝末年的政治變遷；一張香港舊紙幣，承載着殖民地時代的集體記憶。收藏錢幣不單是興趣，更是一種對歷史文化的保存與傳承。

## 選擇你的收藏方向

新手最常見的錯誤，是什麼都想收，結果什麼都不精。建議先選定一個方向：

- **香港本地錢幣**：港元硬幣、匯豐鈔票、渣打舊鈔，貼近本地歷史，容易入手
- **民國銀元**：袁大頭、孫小頭、龍洋，存世量大，市場流通性高
- **評級幣（PCGS / NGC）**：經第三方評級機構鑑定，品相有保障，適合投資導向的藏家
- **外國錢幣**：英國、法國、日本等歷史銀幣，品相優良者升值潛力大

## 入手第一枚錢幣

建議從信譽良好的平台或商戶購入，避免在不明來源渠道買到贋品。購買前需留意：

1. **品相（Grade）**：UNC（未流通）品相最高，EF（極美品）次之，VF（美品）再次，以此類推
2. **真偽**：新手建議選擇已評級的錢幣，降低買到假貨的風險
3. **市場價格**：多參考拍賣成交記錄，了解合理市場價

## 保存與整理

錢幣保存需避免潮濕、氧化及人手直接接觸。建議使用專用塑料幣盒或硬幣冊，並存放於乾燥環境。定期整理藏品，記錄每枚錢幣的來源、購入價及品相，有助日後管理及轉讓。

## 加入社群

錢幣收藏是一項需要交流的愛好。加入本地收藏社群，可以交流心得、互通消息，甚至以物易物。hongxcollections.com 提供安全透明的拍賣及交流平台，歡迎所有藏家參與。`,
          },
          {
            slug: 'pcgs-ngc-grading-guide',
            title: 'PCGS 與 NGC 評級幣完全攻略',
            category: '評級',
            excerpt: '評級幣是現代錢幣市場的主流。本文詳解 PCGS 和 NGC 兩大評級機構的評分制度，助你讀懂每一個分數。',
            content: `評級幣（Slabbed Coin）是指經過第三方專業評級機構鑑定、封裝於透明硬盒（Slab）內的錢幣。對於注重品相保障和投資價值的藏家而言，評級幣是最理想的選擇。

## 兩大主要評級機構

### PCGS（Professional Coin Grading Service）
成立於 1986 年，是全球規模最大、最具公信力的錢幣評級機構之一，總部位於美國加州。PCGS 評級的錢幣會封裝於藍色邊框的透明幣盒，正面印有評分及錢幣資料。

### NGC（Numismatic Guaranty Corporation）
成立於 1987 年，同樣是國際頂級評級機構，總部位於美國佛羅里達州。NGC 以黃色標籤作識別，在亞洲市場同樣廣受認可。

## 評分制度（Sheldon Scale）

兩大機構均採用由 0 至 70 的 Sheldon Scale 評分制度：

| 分數 | 等級 | 描述 |
|------|------|------|
| 70 | Perfect Uncirculated | 完美無瑕，極稀有 |
| 65-69 | Gem Uncirculated | 頂級未流通，細節完美 |
| 60-64 | Uncirculated (MS/PR) | 未流通，可能有輕微瑕疵 |
| 55-58 | About Uncirculated | 接近未流通，輕微流通痕跡 |
| 45-50 | Extremely Fine (EF/XF) | 極美品，細節清晰 |
| 30-40 | Very Fine (VF) | 美品，主要圖案清晰 |
| 20-25 | Fine (F) | 中品，主要細節可見 |
| 1-15 | Poor to Good | 低品相，識別用途 |

## 如何讀懂幣盒資料

以一枚典型評級幣為例，幣盒上會顯示：
- **評級機構標誌**（PCGS / NGC）
- **年份及發行地**（如：China 1934）
- **面值或類型**（如：Dollar / Yuan）
- **MS 65** 或 **PR 68**（MS = Mint State 未流通；PR = Proof 精製）
- **認證號碼**（可在官方網站核實真偽）

## 買評級幣的注意事項

1. **核實認證號碼**：登入 PCGS.com 或 NGC.com，輸入認證號碼確認記錄相符
2. **留意幣盒完整性**：幣盒不可有破裂、開膠或明顯人工開啟痕跡
3. **了解評級的局限性**：評級反映品相，不代表錢幣一定具高價值，仍需考慮錢幣本身的稀有度及市場需求

## 香港評級幣市場

香港是亞洲重要的評級幣集散地，PCGS 及 NGC 均設有亞洲辦事處。本地藏家可透過 hongxcollections.com 等平台，購買或出售評級幣，享受安全透明的競投體驗。`,
          },
          {
            slug: 'proxy-bidding-guide',
            title: '代理投標詳解：如何在網上拍賣中安全出價',
            category: '拍賣',
            excerpt: '代理投標（Proxy Bid）讓你設定心理價位上限，系統自動代你出價，無需守在螢幕前。本文詳細解釋運作原理。',
            content: `網上錢幣拍賣日益普及，但很多新手不明白如何善用「代理投標」功能，結果要時刻守在螢幕前，或因手慢而錯失心頭好。本文將詳細解釋代理投標的運作原理及使用技巧。

## 什麼是代理投標？

代理投標（Proxy Bid / Automatic Bid）是一種自動出價機制。你只需設定願意支付的最高金額，系統便會在競投過程中，以最低增幅自動代你出價，直至達到你的上限為止。

**舉例說明：**
- 拍賣底價：HKD $100
- 你設定代理投標上限：HKD $300
- 另一位買家出價 $150
- 系統自動代你出價 $180（視乎每口加價幅度）
- 對方繼續出價至 $250，系統自動加至 $280
- 對方出價 $320，超出你的上限，你的代理投標停止

## 代理投標的優勢

1. **無需守候**：設定後可放心離開，系統全程代勞
2. **理性出價**：預先決定上限，避免在競投熱情中衝動超出預算
3. **防截標保護**：配合「防截標機制」，在拍賣最後數分鐘內若有新出價，系統會自動延長時間，確保公平競投

## 防截標機制（Anti-Snipe）

正規的拍賣平台設有防截標功能。當拍賣在最後幾分鐘（通常 3-5 分鐘）內收到新出價，系統會自動將結標時間延長同等分鐘數，避免有人在最後一刻「截標」。

在 hongxcollections.com 上，防截標機制默認啟用，延長時間由商戶設定，確保每位競投者均有機會回應。

## 使用代理投標的注意事項

- **設定前三思**：代理投標一旦設定，系統即視為有效出價，請確保金額在自己的承受範圍內
- **了解加價幅度**：每個拍賣的每口加價幅度（Bid Increment）不同，影響最終成交價
- **確認網絡連線**：雖然代理投標無需守候，但建議在拍賣結束前確認系統正常運作
- **留意結標通知**：得標後商戶會透過平台或 WhatsApp 聯絡，請確保聯絡資料正確

## 在 hongxcollections.com 競投

本平台支援代理投標功能，所有拍賣均設有防截標保護。登記帳號後即可參與競投，系統全程保護你的出價記錄，交收安排由商戶直接聯絡協調。`,
          },
          {
            slug: 'coin-storage-guide',
            title: '錢幣正確保存方法：清潔、收納與防潮',
            category: '保養',
            excerpt: '一枚品相完好的錢幣，價值可比同款低品相者高出數倍。正確的保存方法，是每位藏家必須掌握的基本功。',
            content: `錢幣收藏最大的敵人，是時間與環境。氧化、潮濕、人手油脂，都能在短時間內令一枚完美銀幣失去光澤，大幅降低其收藏價值。本文將介紹正確的錢幣保存技巧，助你守護每一件珍貴藏品。

## 絕對不要做的事

在介紹正確方法前，先列出最常見的錯誤：

- ❌ **用手直接觸碰幣面**：手指油脂會在幣面留下指紋，長期會導致腐蝕
- ❌ **用布或紙隨意擦拭**：摩擦會在幣面留下肉眼難以察覺的細微刮痕，影響品相
- ❌ **用清潔劑或酸性物品清洗**：化學物質會永久損壞幣面光澤，評級機構可輕易鑑別
- ❌ **拋光或打磨**：任何人工拋光均會被評級機構判定為「Cleaned」，大幅降低評分

## 正確的拿取方式

拿取錢幣時，應以拇指和食指捏住錢幣邊緣（Edge），避免接觸幣面（Obverse 正面及 Reverse 背面）。如需長時間把玩，建議戴上白色棉質手套。

## 存放工具

### 幣盒（Coin Capsule / Slab）
硬質透明幣盒是保存單枚珍貴錢幣的最佳選擇，可防止幣面受外力損傷及空氣氧化。市面上有多種尺寸，購買時需根據錢幣直徑選擇合適型號。

### 幣冊（Coin Album）
適合收納系列性藏品，如年份套裝或國家系列。選擇時注意幣冊夾頁需為 PVC-free（不含 PVC 材質），否則長期接觸會令錢幣產生化學反應。

### 防潮箱
對於高價值藏品，建議投資一個防潮箱，將濕度維持在 40-50%RH 之間。香港潮濕氣候下，這一步尤為重要。

## 環境要求

| 條件 | 建議範圍 |
|------|---------|
| 溫度 | 18-22°C |
| 濕度 | 40-50% RH |
| 光線 | 避免直射陽光 |
| 空氣 | 通風，避免硫化物環境 |

## 銀幣的特別注意

銀幣特別容易氧化變黑（硫化銀反應）。存放銀幣時，可在幣盒內放置小量防氧化劑，或使用防硫化的專用收納袋。已出現輕微彩虹色（Toning）的銀幣，在藏家圈中反而可能被視為自然包漿，切勿嘗試人工去除。

## 定期查驗

建議每半年檢查一次藏品狀況，確認無潮濕、氧化或蟲害問題。發現異常應盡快採取適當措施，避免損失擴大。`,
          },
          {
            slug: 'republican-silver-coins-guide',
            title: '民國銀元辨偽指南：袁大頭與孫小頭',
            category: '知識',
            excerpt: '民國銀元是香港錢幣市場的熱門品種，但市面上贋品極多。本文教你從重量、聲音、圖案細節等多方面辨別真偽。',
            content: `民國銀元，尤其是「袁大頭」（袁世凱像銀圓）和「孫小頭」（孫中山像銀圓），是香港及兩岸三地最受歡迎的錢幣收藏品種之一。然而，正因需求龐大，市面上的高仿贋品數量驚人，令不少新手蒙受損失。本文從多個角度教你辨別真偽。

## 袁大頭簡介

袁大頭是民國三至九年（1914-1920年）鑄造的銀圓，以正面鑄有袁世凱側面像而得名。標準規格為直徑 39mm，重量 26.86 克，含銀量 89%。主要版別包括民國三年、八年、九年及十年，其中三年版存世量較多，市場流通性最高。

## 孫小頭簡介

孫小頭是民國二十一至二十三年（1932-1934年）鑄造的銀圓，正面為孫中山側面像，背面為雙帆船圖案，又稱「船洋」。標準規格直徑 39mm，重量 26.7 克，含銀量 88%。

## 辨偽方法

### 1. 重量測試
使用精密電子磅，真品重量誤差不超過 0.3 克。重量明顯偏輕（如 24 克以下）幾乎可斷定為鉛芯或鋅合金仿製品。

### 2. 聲音測試（銀聲）
將銀圓平放在手指尖，以另一枚銀幣輕敲，真品發出清脆悠長的「叮」聲，餘音持續 2-3 秒；假幣聲音沉悶短促，如「噹」聲。

### 3. 圖案細節
- **袁大頭**：真品袁世凱像的衣領及勳章細節清晰，頭髮絲絲分明；高仿品雖然外觀相似，但在放大鏡下可見細節模糊、線條不流暢
- **孫小頭**：真品帆船的帆繩細節清晰，波浪線條自然；假品帆繩常有斷線或粗細不均的問題

### 4. 邊齒（Reeding）
真品邊齒均勻，深淺一致，邊緣線條清晰；假品邊齒常見粗細不均、深淺不一的問題。

### 5. 包漿與氧化
真品經歷百年流通，表面自然包漿層次豐富，顏色變化自然；人工做舊的假品，包漿顏色往往過於均勻或在細節處積聚異常。

## 建議做法

對於新手，最穩妥的方法是選購已通過 PCGS 或 NGC 評級的民國銀元。雖然價格較市場散貨略高，但真偽有保障，品相有記錄，轉讓時也更具說服力。

在 hongxcollections.com 購買時，可查看賣家的歷史評價及商戶認證狀態，並優先選擇提供退換保證的商戶。如對真偽有疑問，歡迎在平台內向商戶查詢。`,
          },
          {
            slug: 'first-coin-purchase-checklist',
            title: '買第一枚收藏幣前：新手實用檢查清單',
            category: '入門',
            imageUrl: '/guides/coin-collecting-guide.svg',
            excerpt: '把預算、規格、來源和退出方案逐項寫下，讓第一次購買成為有根據的開始，而不是衝動交易。',
            content: `第一次買收藏幣，最容易被「只差一點就錯過」的氣氛推動。真正適合長期收藏的第一枚錢幣，未必是最罕有或最昂貴的一枚，而是你知道自己為甚麼買、看過哪些資料、可以安心保管的一枚。以下清單可在看貨、出價和收貨三個階段使用。

## 購買前：先為自己定下範圍

先寫下一個可承受的總預算，並預留運費、手續費、幣盒及可能的鑑定費。然後只選一個小題目，例如某一版香港流通硬幣、某個年份的紀念幣，或一枚已評級的常見銀元。題目越清楚，越容易比較同類品相和成交價。

- **收藏目標**：是為歷史、設計、完整年份套裝，還是流通性？答案會影響你對品相和認證的取捨。
- **可接受狀態**：列出不能接受的問題，例如清洗、鑲補、嚴重刮痕、鏽蝕或不明修補。
- **資料來源**：至少看兩個來源，包括公開拍賣成交紀錄、專業目錄、可信賣家的詳細照片或第三方評級查詢。

## 看貨時：把「描述」變成可核對的事實

不要只看正面主圖。要求或尋找正、背、邊齒和不同角度的清晰照片；對於有膠盒的評級幣，也要看盒身有否裂痕、標籤資料是否完整。將年份、版別、面值、材質、重量和直徑逐項記下，再與可靠目錄比對。

| 項目 | 要問的問題 | 有用的證據 |
|------|------------|------------|
| 身份 | 年份、版別、鑄造地是否一致？ | 目錄編號、標籤、清晰局部圖 |
| 品相 | 磨損在哪裡？有否清洗或修補？ | 斜光照片、放大細節 |
| 真偽 | 來源是否可追溯？ | 收據、評級查詢、退貨條款 |
| 價格 | 比的是同版、近似品相嗎？ | 多筆成交紀錄，而非單一叫價 |

## 出價前：把上限寫好

拍賣的真正成本不是落槌價。加上買家佣金、運費、保險、匯率和可能的進口費後，才是你實際支付的數字。出價前寫下「最高總成本」，競投時只依這個數字行事。若資料不足或照片看不清，放棄不是失敗；下一次機會通常比想像中快出現。

## 收貨後：立即建立第一筆藏品紀錄

開箱時保留包裝、收據和原始照片，並在自然光下拍攝正反面。建立一張紀錄卡：購入日期、來源、價格、描述、已知瑕疵和儲存位置。這份紀錄日後有助保險、轉讓、核對來源，也讓你看到自己的收藏方向是否越來越清晰。

## 延伸閱讀

了解評級標籤和分數，可閱讀「PCGS 與 NGC 評級幣完全攻略」；若你正準備參與競投，請再看「錢幣拍賣出價前的七個準備」。保存方面，請參考「錢幣保存與防潮實作指南」。`,
          },
          {
            slug: 'coin-authenticity-workflow',
            title: '收藏幣真偽判讀流程：由規格、工藝到來源',
            category: '評級',
            imageUrl: '/guides/authenticity-grading-guide.svg',
            excerpt: '辨偽不是單靠磁鐵、聲音或一張照片；用可重複的檢查流程，才知道何時應停止交易並尋求專業意見。',
            content: `錢幣辨偽最重要的原則，是不要讓任何一項測試單獨決定結果。重量接近標準不代表一定真，膠盒存在亦不等於標籤和內容物從未被動過。收藏者可以先做非破壞性的基礎檢查，再把有疑問的錢幣交給有經驗的鑑定人士或合適的評級服務。

## 第一步：確認你手上「應該是甚麼」

先從可信目錄或博物館、學會資料找出該幣的年份、面值、材質、標準重量、直徑和邊部形式。相同主題的錢幣可能有不同版別，不能以「看起來像」作比較。記下參考資料的版本和圖片來源，避免把另一版的規格套用到手上的錢幣。

## 第二步：做不傷幣的實測

使用校準過的電子磅和游標卡尺，測量重量及直徑；測量時不要磨邊、刮表面或使用酸性試劑。把量度結果視為範圍而非絕對值：正常流通、輕微磨損或官方容差都會帶來差異，但明顯偏離是需要停下來查證的訊號。

- **圖文與工藝**：字體筆畫、珠圈、邊齒、圖案高點和模具裂紋是否與同版真品一致。
- **表面狀態**：自然包漿通常在高低處有層次；均一、發黑的覆蓋物或露出新金屬的凹位，都值得提高警覺。
- **邊部**：除了看齒是否均勻，也要看有否接縫、重壓、修補或不合理的磨損。
- **磁性與密度**：可作初步排除，不能代替完整鑑定；有些真幣本來具磁性，有些贋品也可模仿重量。

## 第三步：把來源納入判斷

問清楚錢幣來自哪裡、賣家是否可提供購入紀錄、是否容許在合理時間內檢驗和退貨。來源完整不是真偽保證，卻能降低資料斷裂的風險。對於已評級幣，應以評級機構官方查詢頁核對編號、幣種、分數和影像；如資料不符、標籤有異常或盒身有被開啟痕跡，先不要付款。

## 何時應尋求專業協助？

若金額超出你可承受的學費、版別罕見、照片無法判讀，或不同檢查結果互相矛盾，最好的決定是暫緩交易。請專家檢視不是軟弱，而是把不確定性轉化為成本可控的程序。不要自行清洗、打磨或做酸測，因為即使最終是真品，也可能因此永久失去表面和收藏價值。

## 延伸閱讀

想理解第三方評級在交易中的角色，可閱讀「PCGS 與 NGC 評級幣完全攻略」；初次買幣可先完成「買第一枚收藏幣前：新手實用檢查清單」。`,
          },
          {
            slug: 'coin-storage-practical-guide',
            title: '錢幣保存與防潮實作指南：從幣套到收納紀錄',
            category: '保養',
            imageUrl: '/guides/coin-storage-guide.svg',
            excerpt: '香港潮濕環境下，正確保護比清潔更重要：選材、濕度、拿取方式和定期檢查都要有一致程序。',
            content: `收藏幣的保存目標不是令它「看起來更新」，而是減慢環境、人手和不當包裝造成的變化。很多無法挽回的損害，來自好意的清洗、普通膠袋的揮發物，或把硬幣長期放在忽冷忽熱的地方。建立簡單、穩定的保存程序，比購買昂貴器材更重要。

## 先選對接觸錢幣的材料

未評級幣可使用標明不含 PVC 的硬幣套、紙套、硬殼或密封膠囊；不同大小要配合硬幣直徑，過緊會刮邊，過鬆會令硬幣在內部磨擦。評級幣保持在原裝幣盒內即可，額外套袋的作用是防刮盒身，而不是把它壓在不透氣的包裝中。

- **適合**：無 PVC 收納套、惰性塑膠膠囊、無酸紙材、專用收藏盒。
- **避免**：軟身不明膠套、橡筋、膠紙、含硫紙張、木盒內直接接觸硬幣。
- **拿取**：洗淨及完全抹乾雙手後，只拿邊緣；處理高價值或鏡面幣時可用不掉毛手套或軟頭夾。

## 控制環境，而不是密封一切

香港的季節濕度變化明顯。收納櫃應遠離廚房、浴室、窗邊和日照位置；如藏品量較多，可使用可讀取濕度的防潮箱或密封收納箱配合可再生乾燥劑。重點是穩定，而不是一味追求極低濕度。乾燥劑顏色改變或讀數長期異常，就應按產品指示更換或再生。

| 項目 | 實作做法 |
|------|----------|
| 濕度 | 以約 40–50% RH 為常見起點，並觀察藏品與盒材狀況 |
| 溫度 | 避免長期高溫和急劇升降，不要把收藏盒留在車內 |
| 光線 | 避免直射陽光和強燈長時間照射紙鈔、彩色包裝或標籤 |
| 檢查 | 每 3–6 個月查看一次，不必頻繁翻動或擦拭 |

## 面對氧化、污漬和舊包漿

銀幣、銅幣的自然變色並不一定是問題；對某些收藏者而言，原始表面和自然包漿反而是價值的一部分。看到變色時先拍照、記錄日期，判斷是否屬於活性鏽蝕、黏性殘留或快速擴散的問題。不要用牙膏、銀布、化學浸液或金屬刷自行處理。對高價值錢幣，先向具經驗的保育人士或評級服務諮詢。

## 用紀錄保護藏品

每枚幣建立一筆紀錄：照片、尺寸、材質、購入來源、包裝種類、儲存位置和最近檢查日期。若日後要出售、投保或搬遷，這份資料比記憶可靠。保存完成後，請繼續閱讀「買第一枚收藏幣前：新手實用檢查清單」，建立一致的購入紀錄。`,
          },
          {
            slug: 'auction-bidding-preparation',
            title: '錢幣拍賣出價前的七個準備',
            category: '拍賣',
            imageUrl: '/guides/auction-buying-guide.svg',
            excerpt: '從閱讀圖錄、計算總成本到設定止損價，七個步驟幫你在競投時保持判斷，而非被倒數牽着走。',
            content: `拍賣提供了接觸不同錢幣的機會，也把時間壓力、競爭和費用放在同一個畫面。成功競投不等於每次都贏到標的，而是在你贏得時，仍知道實際成本、風險和下一步安排。以下步驟適用於網上與現場拍賣。

## 1. 讀完整圖錄，不只看封面照片

把錢幣的年份、版別、重量、尺寸、評級、來源、瑕疵註記和退貨條款抄下。圖錄形容詞如「漂亮」、「罕見」可作參考，不能代替你對同版資料和照片的核對。影像不足時，先提出問題或放棄出價。

## 2. 核實出價單位與費用

不同平台可能以港元、外幣或不同最小加價幅度計算。落槌後的買家佣金、支付手續費、運費、保險和匯兌成本，會令總額明顯高於螢幕數字。出價前用下面公式估算，並以較高的匯率或運費作緩衝。

**最高總成本 = 最高落槌價 + 買家佣金 + 付款／匯兌費 + 運送與保險 + 稅費預留**

## 3. 只比較可比的成交

成交紀錄必須同時接近：同一版別、相近品相、相同是否已評級、相近拍賣時間和近似市場。把一枚罕見高分幣的價格套在普通流通品，或以零售標價代替成交價，都會把估值帶偏。詳情可參考「如何閱讀錢幣拍賣成交紀錄」。

## 4. 寫下最高落槌價

先從總成本倒推最高落槌價，寫在紙上或備忘錄中。代理出價可以幫你守住上限，但前提是上限已經過計算；它不是用來追價的工具。若有多個標的，要把總預算分配好，避免前幾項已耗盡後面真正想要的錢幣。

## 5. 檢查賣方與拍賣規則

確認付款期限、是否可合併運送、退貨或爭議流程、跨境寄送限制，以及得標後由誰負責保險。任何承諾都應以平台條款和文字紀錄為準。遇到要求站外付款、急促私訊或不願提供基本資料的情況，停止交易並使用平台正式渠道查詢。

## 6. 競投時保持節奏

最後數分鐘最容易被情緒帶動。若你已達上限，不要因為「只多一次」而改變規則；下一枚同類幣未必完全一樣，卻往往仍有機會。保持網絡、付款方式和收件資料預先準備好，減少得標後的混亂。

## 7. 得標後立即整理

保存圖錄截圖、成交頁、付款紀錄、包裝照片和收據；收貨時核對標的、評級編號和描述。把資料加進你的藏品紀錄，再決定是否需要更換合適的保存套或防潮位置。`,
          },
          {
            slug: 'hong-kong-coins-collecting-guide',
            title: '香港流通硬幣收藏導讀：從年份、設計到套裝',
            category: '知識',
            imageUrl: '/guides/hong-kong-coins-guide.svg',
            excerpt: '以日常港幣硬幣作起點，認識年份、君主肖像、面值和發行包裝如何形成可研究的香港收藏主題。',
            content: `香港流通硬幣是很適合入門的本地收藏題目：資料相對容易找到、面值系統清楚，而且每枚硬幣都連結到不同時期的公共生活。它不必從稀有年份或高價版別開始；一套自己親手整理、來源清楚的常見年份，也可以帶來完整的研究樂趣。

## 先建立「面值 × 年份」的收藏框架

把目標拆成一張表：先列出你想收藏的面值，再列年份和設計類型。香港硬幣曾出現不同君主肖像及多次設計調整；同一面值在不同時期亦可能有材質、直徑或邊部差異。使用香港金融管理局、博物館或可靠目錄的資料，為每個格子留下來源註記，而不是憑印象填寫。

| 收藏方法 | 適合誰 | 注意事項 |
|----------|--------|----------|
| 年份套裝 | 喜歡完成感的新手 | 先決定是否包括所有面值、紀念發行及不同設計 |
| 設計主題 | 對肖像、植物或紋章有興趣 | 應分辨流通版、紀念版與樣幣資料 |
| 未流通套裝 | 重視原裝包裝與品相 | 觀察外包裝、封條和硬幣是否受潮變質 |
| 錯版研究 | 已熟悉正常版別的收藏者 | 必須以可驗證資料排除人為損傷 |

## 看懂「常見」與「難找」的差別

年份較早不必然罕有，發行量少也不必然價格高。實際可得性、保存狀態、是否有大量存貨釋出，以及本地需求都會影響市場。比較時要分清散幣、原卷、官方套裝和已評級品；同一日期的硬幣，在這些狀態下並不是同一種商品。

## 從找零開始的正確做法

日常找零可以是有趣的來源，但不要用清潔劑、拋光布或硬物把舊幣「翻新」。先放入無 PVC 的紙套或小容器，記下取得日期和大概來源；有趣的年份、明顯不同的設計或疑似錯版，才另外拍照研究。若打算從流通品升級至未流通或評級品，請先閱讀「買第一枚收藏幣前：新手實用檢查清單」。

## 讓收藏保持可驗證

每次補一枚幣時，記下：面值、年份、設計、材質、狀態、來源、價格和照片。這能幫你避免重複購買，也能在看到「罕見錯版」時回到資料而非跟隨宣傳。香港錢幣收藏的價值不只在價格，而在於你能否說清楚每一枚在整個系列中的位置。`,
          },
          {
            slug: 'reading-coin-auction-records',
            title: '如何閱讀錢幣拍賣成交紀錄：把價格放回脈絡',
            category: '拍賣',
            imageUrl: '/guides/auction-records-guide.svg',
            excerpt: '成交價是有用的市場訊號，但必須連同品相、佣金、時間和來源閱讀，才不會把單一數字誤當估值答案。',
            content: `拍賣成交紀錄能幫助收藏者理解市場，不過它回答的是「某一枚具體錢幣在某個時間、某個場次以多少價格成交」，不是「所有同名錢幣都值多少」。正確閱讀成交紀錄，重點在於找出可比性和成本，而不是收集最高價截圖。

## 先辨認紀錄中的四個價格

同一成交頁可能同時出現估價、起拍價、落槌價和含佣成交價。估價是拍賣方的預期範圍；落槌價是競投停止時的數字；含佣成交價才較接近買方在該場次支付的價格。若你要比較不同拍賣行或不同平台，必須確認各自是否已包括買家佣金、稅項或其他費用。

## 找到真正可比的標的

建立自己的比較欄位，而不只是保存連結。最少包括幣種、年份、版別、材質、評級／品相、是否有清洗或修補、拍賣日期、落槌價和含佣價。只選擇相近的紀錄，寧可少而準；相隔多年、不同版別或品相跨度很大的價格，最多只能作背景參考。

| 檢查欄位 | 為何重要 |
|----------|----------|
| 版別與細節 | 同一年份可能有截然不同的稀有度與需求 |
| 品相與表面 | 分數相近也可能因清洗、彩虹包漿或刮痕而差異很大 |
| 來源與證書 | 有清楚來源、舊藏標籤或認證資料的錢幣，市場反應可能不同 |
| 時間與地點 | 匯率、季節、專題拍賣和買家群體都會影響一場成交 |

## 用範圍代替單一「市價」

把最接近的多筆紀錄整理成範圍，並記下中位數或常見區間；若只有一筆紀錄，誠實標示樣本不足。高價成交可能是兩位買家剛好激烈競爭，也可能反映特殊來源；低價成交也可能來自照片不足、描述保守或場次受眾較少。成交價是談判和出價的參考，不是保證日後出售一定能複製的回報。

## 把紀錄用在出價決策

在出價前，從可比成交的含佣範圍倒推你的最高落槌價，再加上自己的保存、運送和風險預留。若看不懂圖錄資料或無法找到可比紀錄，最穩妥的選擇是降低上限或暫不參與。實際競投的步驟可閱讀「錢幣拍賣出價前的七個準備」。`,
          },
        ];
      const defaultArticleImages: Record<string, string> = {
        'coin-collecting-guide': '/guides/coin-collecting-guide.svg',
        'pcgs-ngc-grading-guide': '/guides/authenticity-grading-guide.svg',
        'proxy-bidding-guide': '/guides/auction-buying-guide.svg',
        'coin-storage-guide': '/guides/coin-storage-guide.svg',
        'republican-silver-coins-guide': '/guides/authenticity-grading-guide.svg',
      };
      for (const a of seedArticles) {
        const imageUrl = a.imageUrl ?? defaultArticleImages[a.slug] ?? null;
        await pool.execute(
          `INSERT INTO articles (slug, title, excerpt, content, imageUrl, category, isPublished, publishedAt)
           VALUES (?, ?, ?, ?, ?, ?, 1, NOW())
           ON DUPLICATE KEY UPDATE imageUrl = COALESCE(imageUrl, VALUES(imageUrl))`,
          [a.slug, a.title, a.excerpt, a.content, imageUrl, a.category]
        );
      }
    } catch (e) { console.warn('[Bootstrap] articles seed skipped:', (e as Error).message); }
    // proxyBids: 加 unique constraint 防止 setProxyBid 重複插入（onDuplicateKeyUpdate 需要 unique key 才能 upsert）
    try { await db.execute(sql`ALTER TABLE proxyBids ADD UNIQUE KEY uniq_proxy_auction_user (auctionId, userId)`); } catch {}
    // auctions.category: 從 ENUM 改為 VARCHAR(500)，以支援可設定的商品分類
    try { await db.execute(sql`ALTER TABLE auctions MODIFY COLUMN category VARCHAR(500)`); } catch {}
    try { await db.execute(sql`ALTER TABLE auctions ADD COLUMN videoUrl VARCHAR(500)`); } catch {}
    // auctions.category: 清除舊 ENUM 值（古幣/紀念幣/外幣/銀幣/金幣/其他），改為 null，商戶重新選取
    try {
      await db.execute(sql`UPDATE auctions SET category = NULL WHERE category IN ('古幣','紀念幣','外幣','銀幣','金幣','其他')`);
    } catch {}
    // Web Push 訂閱表
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS pushSubscriptions (
          id INT AUTO_INCREMENT PRIMARY KEY,
          userId INT NOT NULL,
          endpoint VARCHAR(500) NOT NULL UNIQUE,
          p256dh VARCHAR(255) NOT NULL,
          auth VARCHAR(100) NOT NULL,
          userAgent VARCHAR(255),
          createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_pushsub_user (userId)
        )
      `);
    } catch {}
    _depositTablesChecked = true;
  } catch (error) {
    console.error('[Database] Failed to ensure deposit tables:', error);
  }
}

/**
 * Get or create a seller deposit record for a user.
 */
export async function getOrCreateSellerDeposit(userId: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return null;

  try {
    const existing = await db.select().from(sellerDeposits).where(eq(sellerDeposits.userId, userId)).limit(1);
    if (existing.length > 0) return existing[0];

    // Create new deposit record (warningDeposit = requiredDeposit × 2 by default)
    await db.insert(sellerDeposits).values({ userId, balance: "0.00", requiredDeposit: "500.00", warningDeposit: "1000.00", commissionRate: "0.0500", isActive: 1 });
    const created = await db.select().from(sellerDeposits).where(eq(sellerDeposits.userId, userId)).limit(1);
    return created[0] ?? null;
  } catch (error) {
    console.error('[Database] Failed to get/create seller deposit:', error);
    return null;
  }
}

/**
 * Get all seller deposits (admin view).
 */
export async function getAllSellerDeposits() {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: sellerDeposits.id,
        userId: sellerDeposits.userId,
        userName: users.name,
        userEmail: users.email,
        balance: sellerDeposits.balance,
        requiredDeposit: sellerDeposits.requiredDeposit,
        warningDeposit: sellerDeposits.warningDeposit,
        commissionRate: sellerDeposits.commissionRate,
        isActive: sellerDeposits.isActive,
        createdAt: sellerDeposits.createdAt,
        updatedAt: sellerDeposits.updatedAt,
      })
      .from(sellerDeposits)
      .leftJoin(users, eq(sellerDeposits.userId, users.id))
      .where(sql`EXISTS (SELECT 1 FROM merchantApplications WHERE userId = ${sellerDeposits.userId} AND status = 'approved')`)
      .orderBy(desc(sellerDeposits.updatedAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get all seller deposits:', error);
    return [];
  }
}

/**
 * Top up a seller's deposit balance.
 */
export async function topUpDeposit(userId: number, amount: number, description: string, adminId: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) throw new Error('Failed to get deposit record');

    const currentBalance = parseFloat(deposit.balance.toString());
    const newBalance = currentBalance + amount;

    await db.update(sellerDeposits).set({ balance: newBalance.toFixed(2) }).where(eq(sellerDeposits.userId, userId));

    // Auto-restore isActive if merchant was auto-suspended and balance now meets required threshold
    const required = parseFloat(deposit.requiredDeposit.toString());
    if (!deposit.isActive && newBalance >= required) {
      await db.update(sellerDeposits).set({ isActive: 1 }).where(eq(sellerDeposits.userId, userId));
      console.log(`[Deposit] Merchant ${userId} balance $${newBalance.toFixed(2)} >= required $${required} after top-up — listing automatically re-enabled`);
    }

    await db.insert(depositTransactions).values({
      depositId: deposit.id,
      userId,
      type: 'top_up',
      amount: amount.toFixed(2),
      balanceAfter: newBalance.toFixed(2),
      description: description || `充值 $${amount.toFixed(2)}`,
      createdBy: adminId,
    });

    return { success: true, newBalance };
  } catch (error) {
    console.error('[Database] Failed to top up deposit:', error);
    throw error;
  }
}

/**
 * Deduct commission from a seller's deposit.
 */
export async function deductCommission(userId: number, amount: number, auctionId: number, description: string, adminId?: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) throw new Error('Failed to get deposit record');

    const currentBalance = parseFloat(deposit.balance.toString());
    const newBalance = currentBalance - amount;

    await db.update(sellerDeposits).set({ balance: newBalance.toFixed(2) }).where(eq(sellerDeposits.userId, userId));

    await db.insert(depositTransactions).values({
      depositId: deposit.id,
      userId,
      type: 'commission',
      amount: (-amount).toFixed(2),
      balanceAfter: newBalance.toFixed(2),
      description: description || `佣金扣除 $${amount.toFixed(2)}`,
      relatedAuctionId: auctionId,
      createdBy: adminId ?? null,
    });

    return { success: true, newBalance };
  } catch (error) {
    console.error('[Database] Failed to deduct commission:', error);
    throw error;
  }
}

/**
 * Refund commission to a seller's deposit.
 */
export async function refundCommission(userId: number, amount: number, auctionId: number, description: string, adminId: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) throw new Error('Failed to get deposit record');

    const currentBalance = parseFloat(deposit.balance.toString());
    const newBalance = currentBalance + amount;

    await db.update(sellerDeposits).set({ balance: newBalance.toFixed(2) }).where(eq(sellerDeposits.userId, userId));

    await db.insert(depositTransactions).values({
      depositId: deposit.id,
      userId,
      type: 'refund',
      amount: amount.toFixed(2),
      balanceAfter: newBalance.toFixed(2),
      description: description || `佣金退還 $${amount.toFixed(2)}`,
      relatedAuctionId: auctionId,
      createdBy: adminId,
    });

    return { success: true, newBalance };
  } catch (error) {
    console.error('[Database] Failed to refund commission:', error);
    throw error;
  }
}

/**
 * Update seller deposit settings (required deposit, commission rate, active status).
 */
export async function updateSellerDepositSettings(
  userId: number,
  settings: { requiredDeposit?: number; warningDeposit?: number; commissionRate?: number; productCommissionRate?: number; isActive?: number }
) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return false;

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) return false;

    const updateData: Record<string, unknown> = {};
    if (settings.requiredDeposit !== undefined) updateData.requiredDeposit = settings.requiredDeposit.toFixed(2);
    if (settings.warningDeposit !== undefined) updateData.warningDeposit = settings.warningDeposit.toFixed(2);
    if (settings.commissionRate !== undefined) updateData.commissionRate = settings.commissionRate.toFixed(4);
    if (settings.productCommissionRate !== undefined) updateData.productCommissionRate = settings.productCommissionRate.toFixed(4);
    if (settings.isActive !== undefined) updateData.isActive = settings.isActive;

    if (Object.keys(updateData).length > 0) {
      await db.update(sellerDeposits).set(updateData).where(eq(sellerDeposits.userId, userId));
    }
    return true;
  } catch (error) {
    console.error('[Database] Failed to update deposit settings:', error);
    return false;
  }
}

/**
 * Get deposit transactions for a specific user.
 */
export async function getDepositTransactions(
  userId: number,
  limit = 50,
  offset = 0,
  fromDate?: Date,
  toDate?: Date,
) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];

  try {
    const conditions = [eq(depositTransactions.userId, userId)];
    if (fromDate) conditions.push(gte(depositTransactions.createdAt, fromDate));
    if (toDate) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      conditions.push(lte(depositTransactions.createdAt, end));
    }

    const result = await db
      .select({
        id: depositTransactions.id,
        type: depositTransactions.type,
        amount: depositTransactions.amount,
        balanceAfter: depositTransactions.balanceAfter,
        description: depositTransactions.description,
        relatedAuctionId: depositTransactions.relatedAuctionId,
        relatedGroupAuctionRoundId: depositTransactions.relatedGroupAuctionRoundId,
        createdAt: depositTransactions.createdAt,
        auctionTitle: auctions.title,
        auctionCurrentPrice: sql<string>`(SELECT b.bidAmount FROM bids b WHERE b.auctionId = ${auctions.id} ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1)`,
        auctionWinnerName: sql<string>`(SELECT u.name FROM users u INNER JOIN bids b ON b.userId = u.id WHERE b.auctionId = ${auctions.id} ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1)`,
        groupAuctionRoundTitle: groupAuctionRounds.title,
      })
      .from(depositTransactions)
      .leftJoin(auctions, eq(depositTransactions.relatedAuctionId, auctions.id))
      .leftJoin(groupAuctionRounds, eq(depositTransactions.relatedGroupAuctionRoundId, groupAuctionRounds.id))
      .where(and(...conditions))
      .orderBy(desc(depositTransactions.createdAt))
      .limit(limit)
      .offset(offset);
    return result;
  } catch (error) {
    console.error('[Database] Failed to get deposit transactions:', error);
    return [];
  }
}

/**
 * Get all deposit transactions (admin view).
 */
export async function getAllDepositTransactions(limit = 100, offset = 0) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: depositTransactions.id,
        userId: depositTransactions.userId,
        userName: users.name,
        type: depositTransactions.type,
        amount: depositTransactions.amount,
        balanceAfter: depositTransactions.balanceAfter,
        description: depositTransactions.description,
        relatedAuctionId: depositTransactions.relatedAuctionId,
        createdAt: depositTransactions.createdAt,
      })
      .from(depositTransactions)
      .leftJoin(users, eq(depositTransactions.userId, users.id))
      .orderBy(desc(depositTransactions.createdAt))
      .limit(limit)
      .offset(offset);
    return result;
  } catch (error) {
    console.error('[Database] Failed to get all deposit transactions:', error);
    return [];
  }
}

/**
 * Check if a seller can list (has sufficient deposit balance).
 */
export async function canSellerList(userId: number): Promise<{ canList: boolean; reason?: string; balance?: number; required?: number }> {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return { canList: false, reason: 'Database not available' };

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) return { canList: false, reason: '無法取得保證金記錄' };

    if (!deposit.isActive) {
      return { canList: false, reason: '商戶帳戶已被停用', balance: parseFloat(deposit.balance.toString()), required: parseFloat(deposit.requiredDeposit.toString()) };
    }

    const balance = parseFloat(deposit.balance.toString());
    const required = parseFloat(deposit.requiredDeposit.toString());

    if (balance < required) {
      return { canList: false, reason: `保證金不足（餘額 $${balance.toFixed(2)}，需要 $${required.toFixed(2)}）`, balance, required };
    }

    return { canList: true, balance, required };
  } catch (error) {
    console.error('[Database] Failed to check seller listing permission:', error);
    return { canList: false, reason: '檢查保證金時發生錯誤' };
  }
}

/**
 * Admin adjustment (manual balance correction).
 */
export async function adjustDeposit(userId: number, amount: number, description: string, adminId: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  try {
    const deposit = await getOrCreateSellerDeposit(userId);
    if (!deposit) throw new Error('Failed to get deposit record');

    const currentBalance = parseFloat(deposit.balance.toString());
    const newBalance = currentBalance + amount;

    await db.update(sellerDeposits).set({ balance: newBalance.toFixed(2) }).where(eq(sellerDeposits.userId, userId));

    // Auto-restore isActive if merchant was auto-suspended and balance now meets required threshold
    const required = parseFloat(deposit.requiredDeposit.toString());
    if (!deposit.isActive && newBalance >= required) {
      await db.update(sellerDeposits).set({ isActive: 1 }).where(eq(sellerDeposits.userId, userId));
      console.log(`[Deposit] Merchant ${userId} balance $${newBalance.toFixed(2)} >= required $${required} after adjustment — listing automatically re-enabled`);
    }

    await db.insert(depositTransactions).values({
      depositId: deposit.id,
      userId,
      type: 'adjustment',
      amount: amount.toFixed(2),
      balanceAfter: newBalance.toFixed(2),
      description: description || `管理員調整 ${amount >= 0 ? '+' : ''}$${amount.toFixed(2)}`,
      createdBy: adminId,
    });

    return { success: true, newBalance };
  } catch (error) {
    console.error('[Database] Failed to adjust deposit:', error);
    throw error;
  }
}

// ── Subscription Plans & User Subscriptions (訂閱分級) ──────────────────────

let _subscriptionTablesChecked = false;
async function ensureSubscriptionTables() {
  if (_subscriptionTablesChecked) return;
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS subscription_plans (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        memberLevel ENUM('bronze','silver','gold','vip') NOT NULL,
        monthlyPrice DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        yearlyPrice DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        maxListings INT NOT NULL DEFAULT 0,
        commissionDiscount DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
        description TEXT,
        benefits TEXT,
        sortOrder INT NOT NULL DEFAULT 0,
        isActive INT NOT NULL DEFAULT 1,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS user_subscriptions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL,
        planId INT NOT NULL,
        billingCycle ENUM('monthly','yearly') NOT NULL DEFAULT 'monthly',
        status ENUM('pending','active','expired','cancelled','rejected') NOT NULL DEFAULT 'pending',
        startDate TIMESTAMP NULL,
        endDate TIMESTAMP NULL,
        paymentMethod VARCHAR(100),
        paymentReference VARCHAR(255),
        paymentProofUrl TEXT,
        adminNote TEXT,
        approvedBy INT,
        approvedAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    // T2 續期支援：bootstrap missing columns
    try { await db.execute(sql`ALTER TABLE user_subscriptions ADD COLUMN isRenewal INT NOT NULL DEFAULT 0`); } catch {}
    try { await db.execute(sql`ALTER TABLE user_subscriptions ADD COLUMN parentSubscriptionId INT NULL`); } catch {}
    try { await db.execute(sql`ALTER TABLE user_subscriptions ADD COLUMN periodMaxListings INT NOT NULL DEFAULT 0`); } catch {}
    _subscriptionTablesChecked = true;
  } catch (error) {
    console.error('[Database] Failed to ensure subscription tables:', error);
  }
}

// ── Subscription Plans CRUD ──────────────────────────────────────────────

export async function getActiveSubscriptionPlans() {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return [];
  try {
    return await db.select().from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, 1))
      .orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.id));
  } catch (error) {
    console.error('[Database] Failed to get active subscription plans:', error);
    return [];
  }
}

export async function getAllSubscriptionPlans() {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return [];
  try {
    return await db.select().from(subscriptionPlans)
      .orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.id));
  } catch (error) {
    console.error('[Database] Failed to get all subscription plans:', error);
    return [];
  }
}

export async function getSubscriptionPlanById(planId: number) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId)).limit(1);
    return result[0] ?? null;
  } catch (error) {
    console.error('[Database] Failed to get subscription plan:', error);
    return null;
  }
}

export async function createSubscriptionPlan(data: {
  name: string;
  memberLevel: 'bronze' | 'silver' | 'gold' | 'vip';
  monthlyPrice: number;
  yearlyPrice: number;
  maxListings: number;
  commissionDiscount: number;
  description?: string;
  benefits?: string;
  sortOrder?: number;
}) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    await db.insert(subscriptionPlans).values({
      name: data.name,
      memberLevel: data.memberLevel,
      monthlyPrice: data.monthlyPrice.toFixed(2),
      yearlyPrice: data.yearlyPrice.toFixed(2),
      maxListings: data.maxListings,
      commissionDiscount: data.commissionDiscount.toFixed(4),
      description: data.description ?? null,
      benefits: data.benefits ?? null,
      sortOrder: data.sortOrder ?? 0,
      isActive: 1,
    });
    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to create subscription plan:', error);
    throw error;
  }
}

export async function updateSubscriptionPlan(planId: number, data: {
  name?: string;
  memberLevel?: 'bronze' | 'silver' | 'gold' | 'vip';
  monthlyPrice?: number;
  yearlyPrice?: number;
  maxListings?: number;
  commissionDiscount?: number;
  description?: string;
  benefits?: string;
  sortOrder?: number;
  isActive?: number;
}) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.memberLevel !== undefined) updateData.memberLevel = data.memberLevel;
    if (data.monthlyPrice !== undefined) updateData.monthlyPrice = data.monthlyPrice.toFixed(2);
    if (data.yearlyPrice !== undefined) updateData.yearlyPrice = data.yearlyPrice.toFixed(2);
    if (data.maxListings !== undefined) updateData.maxListings = data.maxListings;
    if (data.commissionDiscount !== undefined) updateData.commissionDiscount = data.commissionDiscount.toFixed(4);
    if (data.description !== undefined) updateData.description = data.description;
    if (data.benefits !== undefined) updateData.benefits = data.benefits;
    if (data.sortOrder !== undefined) updateData.sortOrder = data.sortOrder;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    if (Object.keys(updateData).length > 0) {
      await db.update(subscriptionPlans).set(updateData).where(eq(subscriptionPlans.id, planId));
    }
    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to update subscription plan:', error);
    throw error;
  }
}

export async function deleteSubscriptionPlan(planId: number) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    await db.delete(subscriptionPlans).where(eq(subscriptionPlans.id, planId));
    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to delete subscription plan:', error);
    throw error;
  }
}

// ── User Subscriptions ──────────────────────────────────────────────────

export async function createUserSubscription(data: {
  userId: number;
  planId: number;
  billingCycle: 'monthly' | 'yearly';
  paymentMethod?: string;
  paymentReference?: string;
  paymentProofUrl?: string;
  isRenewal?: boolean;
  parentSubscriptionId?: number;
}) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    const result = await db.insert(userSubscriptions).values({
      userId: data.userId,
      planId: data.planId,
      billingCycle: data.billingCycle,
      status: 'pending',
      paymentMethod: data.paymentMethod ?? null,
      paymentReference: data.paymentReference ?? null,
      paymentProofUrl: data.paymentProofUrl ?? null,
      isRenewal: data.isRenewal ? 1 : 0,
      parentSubscriptionId: data.parentSubscriptionId ?? null,
    });
    const id = (result as any)?.insertId
      ?? ((Array.isArray(result) ? (result[0] as any)?.insertId : null))
      ?? 0;
    return { success: true, id: Number(id) };
  } catch (error) {
    console.error('[Database] Failed to create user subscription:', error);
    throw error;
  }
}

export async function getUserActiveSubscription(userId: number) {
  await ensureSubscriptionTables();
  await expireOverdueSubscriptions();
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db
      .select({
        id: userSubscriptions.id,
        userId: userSubscriptions.userId,
        planId: userSubscriptions.planId,
        planName: subscriptionPlans.name,
        memberLevel: subscriptionPlans.memberLevel,
        billingCycle: userSubscriptions.billingCycle,
        status: userSubscriptions.status,
        startDate: userSubscriptions.startDate,
        endDate: userSubscriptions.endDate,
        paymentMethod: userSubscriptions.paymentMethod,
      })
      .from(userSubscriptions)
      .leftJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
      .where(and(
        eq(userSubscriptions.userId, userId),
        eq(userSubscriptions.status, 'active'),
        // 排除「未到生效日」嘅 future-start renewal row，避免新批准嘅續期搶 parent quota
        lte(userSubscriptions.startDate, new Date())
      ))
      .orderBy(desc(userSubscriptions.createdAt))
      .limit(1);
    return result[0] ?? null;
  } catch (error) {
    console.error('[Database] Failed to get user active subscription:', error);
    return null;
  }
}

export async function getUserSubscriptions(userId: number) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return [];
  try {
    return await db
      .select({
        id: userSubscriptions.id,
        planId: userSubscriptions.planId,
        planName: subscriptionPlans.name,
        memberLevel: subscriptionPlans.memberLevel,
        billingCycle: userSubscriptions.billingCycle,
        status: userSubscriptions.status,
        startDate: userSubscriptions.startDate,
        endDate: userSubscriptions.endDate,
        paymentMethod: userSubscriptions.paymentMethod,
        paymentReference: userSubscriptions.paymentReference,
        isRenewal: userSubscriptions.isRenewal,
        parentSubscriptionId: userSubscriptions.parentSubscriptionId,
        createdAt: userSubscriptions.createdAt,
      })
      .from(userSubscriptions)
      .leftJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
      .where(eq(userSubscriptions.userId, userId))
      .orderBy(desc(userSubscriptions.createdAt));
  } catch (error) {
    console.error('[Database] Failed to get user subscriptions:', error);
    return [];
  }
}

export async function getAllUserSubscriptions(statusFilter?: string) {
  await ensureSubscriptionTables();
  await expireOverdueSubscriptions();
  const db = await getDb();
  if (!db) return [];
  try {
    const conditions = statusFilter
      ? [eq(userSubscriptions.status, statusFilter as any)]
      : [];

    return await db
      .select({
        id: userSubscriptions.id,
        userId: userSubscriptions.userId,
        userName: users.name,
        userEmail: users.email,
        merchantName: sql<string | null>`(SELECT merchantName FROM merchantApplications WHERE userId = ${userSubscriptions.userId} AND status = 'approved' ORDER BY createdAt DESC LIMIT 1)`,
        planId: userSubscriptions.planId,
        planName: subscriptionPlans.name,
        memberLevel: subscriptionPlans.memberLevel,
        maxListings: subscriptionPlans.maxListings,
        remainingQuota: userSubscriptions.remainingQuota,
        billingCycle: userSubscriptions.billingCycle,
        status: userSubscriptions.status,
        startDate: userSubscriptions.startDate,
        endDate: userSubscriptions.endDate,
        paymentMethod: userSubscriptions.paymentMethod,
        paymentReference: userSubscriptions.paymentReference,
        paymentProofUrl: userSubscriptions.paymentProofUrl,
        adminNote: userSubscriptions.adminNote,
        isRenewal: userSubscriptions.isRenewal,
        parentSubscriptionId: userSubscriptions.parentSubscriptionId,
        createdAt: userSubscriptions.createdAt,
      })
      .from(userSubscriptions)
      .leftJoin(users, eq(userSubscriptions.userId, users.id))
      .leftJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(userSubscriptions.createdAt));
  } catch (error) {
    console.error('[Database] Failed to get all user subscriptions:', error);
    return [];
  }
}

export async function approveSubscription(subscriptionId: number, adminId: number, adminNote?: string) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    // Get the subscription
    const subs = await db.select().from(userSubscriptions).where(eq(userSubscriptions.id, subscriptionId)).limit(1);
    if (!subs[0]) throw new Error('找不到訂閱記錄');
    const sub = subs[0];
    if (sub.status !== 'pending') throw new Error('此訂閱不在待審核狀態');

    // Get the plan
    const plans = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId)).limit(1);
    if (!plans[0]) throw new Error('找不到訂閱計劃');
    const plan = plans[0];

    // Calculate dates
    // 續期 (carry-over 模式)：
    //   - startDate = now（即時生效）
    //   - endDate = (parent.endDate 仲未過期 ? parent.endDate : now) + 一個 cycle，保留 parent 未用嘅日數
    //   - parent 即時 mark 'expired'，parent.remainingQuota 落入 carryOver
    const now = new Date();
    const isRenewal = (sub as { isRenewal?: number }).isRenewal === 1;
    const parentSubId = (sub as { parentSubscriptionId?: number | null }).parentSubscriptionId ?? null;
    let startDate = now;
    let extendBaseDate = now; // endDate 由邊個基準加 cycle
    let parentRow: { id: number; endDate: Date | null; remainingQuota: number | null; status: string } | null = null;
    if (isRenewal && parentSubId) {
      try {
        const [p] = await db.select().from(userSubscriptions)
          .where(eq(userSubscriptions.id, parentSubId)).limit(1);
        if (p) {
          parentRow = {
            id: p.id,
            endDate: p.endDate,
            remainingQuota: p.remainingQuota,
            status: p.status,
          };
          if (p.endDate && new Date(p.endDate) > now) {
            extendBaseDate = new Date(p.endDate);
          }
        }
      } catch {}
    }
    const endDate = new Date(extendBaseDate);
    if (sub.billingCycle === 'yearly') {
      endDate.setFullYear(endDate.getFullYear() + 1);
    } else {
      endDate.setMonth(endDate.getMonth() + 1);
    }

    // 累積上一張（或更早幾張）未用完嘅公佈額度 ─ 只有當新計劃為「有限額」時先累積
    // 新計劃 unlimited (maxListings === 0) → 直接設 0，無需累積
    // Carry-over 模式：所有舊 sub（包括續期 parent）嘅 remainingQuota 都加埋落新一期，舊 row 即時清零並 mark expired
    let carryOver = 0;
    if (plan.maxListings > 0) {
      const prevSubs = await db.select({
        id: userSubscriptions.id,
        status: userSubscriptions.status,
        endDate: userSubscriptions.endDate,
        remainingQuota: userSubscriptions.remainingQuota,
      })
        .from(userSubscriptions)
        .where(and(
          eq(userSubscriptions.userId, sub.userId),
          ne(userSubscriptions.id, subscriptionId),
        ));
      for (const p of prevSubs) {
        const r = Number(p.remainingQuota ?? 0);
        if (r > 0) {
          carryOver += r;
          // 將舊嘅 remainingQuota 歸零，避免下次重複累積
          await db.update(userSubscriptions)
            .set({ remainingQuota: 0 })
            .where(eq(userSubscriptions.id, p.id));
        }
      }
    }

    // 續期：parent 即時 mark 'expired'，避免兩張 active sub 同時存在
    if (isRenewal && parentRow && parentRow.status === 'active') {
      await db.update(userSubscriptions)
        .set({ status: 'expired' })
        .where(eq(userSubscriptions.id, parentRow.id));
    }

    const newRemainingQuota = plan.maxListings === 0
      ? 0  // unlimited
      : plan.maxListings + carryOver;

    // Update subscription — also initialise remainingQuota from plan.maxListings (+ carryOver)
    // periodMaxListings 記錄本期總限額（含 carry-over），用於 UI 顯示「分母」
    await db.update(userSubscriptions).set({
      status: 'active',
      startDate: startDate,
      endDate: endDate,
      approvedBy: adminId,
      approvedAt: now,
      adminNote: adminNote ?? null,
      remainingQuota: newRemainingQuota,
      periodMaxListings: plan.maxListings === 0 ? 0 : newRemainingQuota,
    }).where(eq(userSubscriptions.id, subscriptionId));

    // Update user's member level (subscription plan level)
    await db.update(users).set({
      memberLevel: plan.memberLevel,
    }).where(eq(users.id, sub.userId));

    // 訂閱批准後，額外檢查是否符合 VIP 三個條件（商戶 + 保證金 + 訂閱）
    const upgradedToVip = await checkAndUpgradeToVip(sub.userId).catch(() => false);

    return { success: true, memberLevel: upgradedToVip ? 'vip' : plan.memberLevel };
  } catch (error) {
    console.error('[Database] Failed to approve subscription:', error);
    throw error;
  }
}

export async function rejectSubscription(subscriptionId: number, adminId: number, adminNote?: string) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    const subs = await db.select().from(userSubscriptions).where(eq(userSubscriptions.id, subscriptionId)).limit(1);
    if (!subs[0]) throw new Error('找不到訂閱記錄');
    if (subs[0].status !== 'pending') throw new Error('此訂閱不在待審核狀態');

    await db.update(userSubscriptions).set({
      status: 'rejected',
      adminNote: adminNote ?? null,
      approvedBy: adminId,
      approvedAt: new Date(),
    }).where(eq(userSubscriptions.id, subscriptionId));

    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to reject subscription:', error);
    throw error;
  }
}

export async function cancelSubscription(subscriptionId: number, adminId: number, adminNote?: string) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  try {
    const subs = await db.select().from(userSubscriptions).where(eq(userSubscriptions.id, subscriptionId)).limit(1);
    if (!subs[0]) throw new Error('找不到訂閱記錄');

    await db.update(userSubscriptions).set({
      status: 'cancelled',
      adminNote: adminNote ?? null,
    }).where(eq(userSubscriptions.id, subscriptionId));

    // Downgrade user back to bronze
    await db.update(users).set({
      memberLevel: 'bronze',
    }).where(eq(users.id, subs[0].userId));

    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to cancel subscription:', error);
    throw error;
  }
}

export async function deleteUserSubscription(subscriptionId: number) {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  const subs = await db.select({ status: userSubscriptions.status })
    .from(userSubscriptions).where(eq(userSubscriptions.id, subscriptionId)).limit(1);
  if (!subs[0]) throw new Error('找不到訂閱記錄');
  if (!['rejected', 'cancelled'].includes(subs[0].status)) {
    throw new Error('只可拆除已拒絕或已取消的訂閱記錄');
  }
  await db.delete(userSubscriptions).where(eq(userSubscriptions.id, subscriptionId));
  return { success: true };
}

/**
 * Auto-expire any active subscription whose endDate has passed.
 * Called at the start of subscription queries so over-due rows
 * are flipped from 'active' → 'expired' without needing a cron job.
 */
export async function expireOverdueSubscriptions(): Promise<number> {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return 0;
  try {
    const result: any = await db.execute(sql`
      UPDATE user_subscriptions
      SET status = 'expired'
      WHERE status = 'active'
        AND endDate IS NOT NULL
        AND endDate <= NOW()
    `);
    const affected = Number(result?.[0]?.affectedRows ?? result?.affectedRows ?? 0);
    return affected;
  } catch (error) {
    console.error('[Database] Failed to expire overdue subscriptions:', error);
    return 0;
  }
}

/**
 * Return active subscriptions whose endDate falls within the next `daysAhead` days.
 * Used by the admin dashboard to surface upcoming expirations.
 */
export async function getExpiringSoonSubscriptions(daysAhead: number = 7) {
  await ensureSubscriptionTables();
  // Run auto-expire first so anything already past endDate is excluded.
  await expireOverdueSubscriptions();
  const db = await getDb();
  if (!db) return [];
  try {
    const days = Math.max(1, Math.floor(daysAhead));
    const rows: any = await db.execute(sql`
      SELECT
        us.id, us.userId, us.planId, us.billingCycle, us.status,
        us.startDate, us.endDate, us.remainingQuota,
        u.name AS userName, u.email AS userEmail,
        sp.name AS planName, sp.memberLevel, sp.maxListings,
        DATEDIFF(us.endDate, NOW()) AS daysLeft
      FROM user_subscriptions us
      LEFT JOIN users u ON u.id = us.userId
      LEFT JOIN subscription_plans sp ON sp.id = us.planId
      WHERE us.status = 'active'
        AND us.endDate IS NOT NULL
        AND us.endDate > NOW()
        AND us.endDate <= DATE_ADD(NOW(), INTERVAL ${days} DAY)
      ORDER BY us.endDate ASC
    `);
    const list = Array.isArray(rows) ? (Array.isArray(rows[0]) ? rows[0] : rows) : [];
    return list as Array<{
      id: number; userId: number; userName: string | null; userEmail: string | null;
      planId: number; planName: string | null; memberLevel: string | null;
      maxListings: number | null; remainingQuota: number | null;
      billingCycle: string; status: string;
      startDate: Date | null; endDate: Date | null;
      daysLeft: number;
    }>;
  } catch (error) {
    console.error('[Database] Failed to get expiring subscriptions:', error);
    return [];
  }
}

export async function getSubscriptionStats() {
  await ensureSubscriptionTables();
  await expireOverdueSubscriptions();
  const db = await getDb();
  if (!db) return { total: 0, pending: 0, active: 0, expired: 0 };
  try {
    const all = await db.select({ status: userSubscriptions.status }).from(userSubscriptions);
    const total = all.length;
    const pending = all.filter((s: { status: string }) => s.status === 'pending').length;
    const active = all.filter((s: { status: string }) => s.status === 'active').length;
    const expired = all.filter((s: { status: string }) => s.status === 'expired').length;
    return { total, pending, active, expired };
  } catch (error) {
    console.error('[Database] Failed to get subscription stats:', error);
    return { total: 0, pending: 0, active: 0, expired: 0 };
  }
}

// ─────────────────────────────────────────────
// Admin User Management
// ─────────────────────────────────────────────

/**
 * Get all users with extended info: phone, loginMethod, merchant (sellerDeposit) info
 */
export async function getAllUsersExtended() {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        loginMethod: users.loginMethod,
        role: users.role,
        memberLevel: users.memberLevel,
        createdAt: users.createdAt,
        lastSignedIn: users.lastSignedIn,
        depositId: sellerDeposits.id,
        depositBalance: sellerDeposits.balance,
        requiredDeposit: sellerDeposits.requiredDeposit,
        commissionRate: sellerDeposits.commissionRate,
        depositIsActive: sellerDeposits.isActive,
        mustChangePassword: users.mustChangePassword,
        isBanned: users.isBanned,
        monthlyVideoQuota: users.monthlyVideoQuota,
        maxVideoSeconds: users.maxVideoSeconds,
        wonCount: sql<number>`(SELECT COUNT(*) FROM auctions WHERE highestBidderId = ${users.id} AND status = 'ended')`,
        activeAuctionCount: sql<number>`(SELECT COUNT(*) FROM auctions WHERE createdBy = ${users.id} AND status = 'active')`,
        activeProductCount: sql<number>`(SELECT COUNT(*) FROM merchantProducts WHERE merchantId = ${users.id} AND status = 'active')`,
        subscriptionEndDate: sql<string | null>`(SELECT endDate FROM user_subscriptions WHERE userId = ${users.id} AND status IN ('active','expired') ORDER BY endDate DESC LIMIT 1)`,
        subscriptionQuota: sql<number | null>`(SELECT remainingQuota FROM user_subscriptions WHERE userId = ${users.id} AND status IN ('active','expired') ORDER BY endDate DESC LIMIT 1)`,
        subscriptionStatus: sql<string | null>`(SELECT status FROM user_subscriptions WHERE userId = ${users.id} AND status IN ('active','expired') ORDER BY endDate DESC LIMIT 1)`,
        subscriptionId: sql<number | null>`(SELECT id FROM user_subscriptions WHERE userId = ${users.id} AND status IN ('active','expired') ORDER BY endDate DESC LIMIT 1)`,
        // 最新一次商戶申請的狀態（pending/approved/rejected/null）— 判斷是否真商戶用此欄
        merchantAppStatus: sql<string | null>`(SELECT status FROM merchantApplications WHERE userId = ${users.id} ORDER BY createdAt DESC LIMIT 1)`,
        fbRefreshPreviewEnabled: sql<number>`COALESCE((SELECT fbRefreshPreviewEnabled FROM merchant_settings WHERE userId = ${users.id} LIMIT 1), 0)`,
        allowBroadcastAll: sql<number>`COALESCE((SELECT allowBroadcastAll FROM merchant_settings WHERE userId = ${users.id} LIMIT 1), 0)`,
        virtualShopEnabled: sql<number>`COALESCE((SELECT enabled FROM virtual_shops WHERE merchantUserId = ${users.id} LIMIT 1), 0)`,
      })
      .from(users)
      .leftJoin(sellerDeposits, eq(sellerDeposits.userId, users.id))
      .orderBy(desc(users.createdAt));
    return result;
  } catch (error) {
    console.error('[Database] Failed to get all users extended:', error);
    return [];
  }
}

/**
 * Admin: get comprehensive stats for a single user — auctions, products, deposit, subscription
 */
export async function adminGetUserStats(userId: number) {
  const db = await getDb();
  if (!db) return null;

  // Helper: drizzle mysql2 execute() returns [rows, fields] tuple OR rows array directly.
  // Normalise to get the rows array regardless.
  function extractRows(result: unknown): Record<string, unknown>[] {
    const r = result as any;
    if (Array.isArray(r) && Array.isArray(r[0])) return r[0];
    if (Array.isArray(r)) return r;
    return [];
  }
  function getNum(result: unknown, key: string): number {
    const rows = extractRows(result);
    return Number(rows[0]?.[key] ?? 0);
  }

  try {
    // Run all count/sum queries in parallel
    const [
      bidAuctions, wonCount, wonAmount,
      auctionTotal, auctionActive, auctionEnded, auctionDraft, auctionRevenue,
      productTotal, productActive,
      commTx,
    ] = await Promise.all([
      db.execute(sql`SELECT COUNT(DISTINCT auctionId) AS cnt FROM bids WHERE userId = ${userId}`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM auctions WHERE highestBidderId = ${userId} AND status = 'ended'`),
      db.execute(sql`SELECT COALESCE(SUM(currentPrice),0) AS total FROM auctions WHERE highestBidderId = ${userId} AND status = 'ended'`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM auctions WHERE createdBy = ${userId}`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM auctions WHERE createdBy = ${userId} AND status = 'active'`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM auctions WHERE createdBy = ${userId} AND status = 'ended'`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM auctions WHERE createdBy = ${userId} AND status = 'draft'`),
      db.execute(sql`SELECT COALESCE(SUM(currentPrice),0) AS total FROM auctions WHERE createdBy = ${userId} AND status = 'ended' AND highestBidderId IS NOT NULL`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM merchantProducts WHERE merchantId = ${userId}`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM merchantProducts WHERE merchantId = ${userId} AND status = 'active'`),
      db.execute(sql`SELECT COUNT(*) AS cnt FROM deposit_transactions WHERE userId = ${userId}`),
    ]);

    // Product orders (table may not exist on all envs — catch safely)
    let productsSold = 0;
    let productRevenue = 0;
    try {
      const [soldRes, revRes] = await Promise.all([
        db.execute(sql`SELECT COUNT(*) AS cnt FROM productOrders WHERE merchantId = ${userId} AND status IN ('confirmed','completed')`),
        db.execute(sql`SELECT COALESCE(SUM(finalPrice),0) AS total FROM productOrders WHERE merchantId = ${userId} AND status IN ('confirmed','completed')`),
      ]);
      productsSold = getNum(soldRes, 'cnt');
      productRevenue = getNum(revRes, 'total');
    } catch { /* productOrders table might not exist */ }

    // --- Deposit ---
    const depositRows = await db.select({
      balance: sellerDeposits.balance,
      requiredDeposit: sellerDeposits.requiredDeposit,
      commissionRate: sellerDeposits.commissionRate,
      isActive: sellerDeposits.isActive,
    }).from(sellerDeposits).where(eq(sellerDeposits.userId, userId)).limit(1);
    const deposit = depositRows[0] ?? null;

    // --- Active subscription (use correct column names: monthlyPrice, billingCycle) ---
    let subscription: { planName: string; status: string; endDate: string; monthlyPrice: number; billingCycle: string; remainingQuota: number; unlimitedQuota: boolean } | null = null;
    try {
      const subRes = await db.execute(sql`
        SELECT us.status, us.endDate, us.billingCycle, us.remainingQuota, sp.name AS planName, sp.monthlyPrice, sp.yearlyPrice, sp.maxListings
        FROM user_subscriptions us
        JOIN subscription_plans sp ON sp.id = us.planId
        WHERE us.userId = ${userId} AND us.status = 'active'
        ORDER BY us.endDate DESC LIMIT 1
      `);
      const subRows = extractRows(subRes);
      const r = subRows[0];
      if (r) {
        const maxListings = Number(r.maxListings ?? 0);
        subscription = {
          planName: String(r.planName ?? ''),
          status: String(r.status ?? ''),
          endDate: r.endDate ? String(r.endDate) : '',
          monthlyPrice: Number(r.monthlyPrice ?? 0),
          billingCycle: String(r.billingCycle ?? 'monthly'),
          remainingQuota: Number(r.remainingQuota ?? 0),
          unlimitedQuota: maxListings === 0,
        };
      }
    } catch { /* subscription tables might not exist */ }

    return {
      auctionsBidOn: getNum(bidAuctions, 'cnt'),
      auctionsWon: getNum(wonCount, 'cnt'),
      auctionsWonTotal: getNum(wonAmount, 'total'),
      auctionsTotal: getNum(auctionTotal, 'cnt'),
      auctionsActive: getNum(auctionActive, 'cnt'),
      auctionsEnded: getNum(auctionEnded, 'cnt'),
      auctionsDraft: getNum(auctionDraft, 'cnt'),
      auctionRevenue: getNum(auctionRevenue, 'total'),
      productsTotal: getNum(productTotal, 'cnt'),
      productsActive: getNum(productActive, 'cnt'),
      productsSold,
      productRevenue,
      commissionTxCount: getNum(commTx, 'cnt'),
      deposit: deposit ? {
        balance: Number(deposit.balance),
        requiredDeposit: Number(deposit.requiredDeposit),
        commissionRate: Number(deposit.commissionRate),
        isActive: deposit.isActive,
      } : null,
      subscription,
    };
  } catch (error) {
    console.error('[Database] Failed to get admin user stats:', error);
    return null;
  }
}

/**
 * Get won auctions (ended + highestBidder) for a specific user — admin use
 */
export async function getWonAuctionsByUser(userId: number) {
  const db = await getDb();
  if (!db) return [];
  try {
    return await db
      .select({
        id: auctions.id,
        title: auctions.title,
        currentPrice: auctions.currentPrice,
        currency: auctions.currency,
        endTime: auctions.endTime,
        paymentStatus: auctions.paymentStatus,
      })
      .from(auctions)
      .where(and(eq(auctions.highestBidderId, userId), eq(auctions.status, 'ended')))
      .orderBy(desc(auctions.endTime));
  } catch (error) {
    console.error('[Database] Failed to get won auctions by user:', error);
    return [];
  }
}

/**
 * Admin update any user's profile (name, email, phone)
 */
/**
 * Admin: 設定指定商戶嘅「FB 重新整理預覽掣」開關（per-merchant toggle）
 * 寫入 merchant_settings.fbRefreshPreviewEnabled (0/1)
 * 若 row 唔存在會自動 INSERT 一行（保留其他 column 預設值）
 */
export async function adminSetMerchantBroadcastAll(userId: number, enabled: number): Promise<boolean> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) return false;
  try {
    const v = enabled ? 1 : 0;
    await db.execute(sql`
      INSERT INTO merchant_settings (userId, allowBroadcastAll)
      VALUES (${userId}, ${v})
      ON DUPLICATE KEY UPDATE allowBroadcastAll = ${v}
    `);
    return true;
  } catch (error) {
    console.error('[Database] adminSetMerchantBroadcastAll error:', error);
    return false;
  }
}

export async function adminSetMerchantFbRefreshPreview(userId: number, enabled: number): Promise<boolean> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) return false;
  try {
    const v = enabled ? 1 : 0;
    await db.execute(sql`
      INSERT INTO merchant_settings (userId, fbRefreshPreviewEnabled)
      VALUES (${userId}, ${v})
      ON DUPLICATE KEY UPDATE fbRefreshPreviewEnabled = ${v}
    `);
    return true;
  } catch (error) {
    console.error('[Database] adminSetMerchantFbRefreshPreview error:', error);
    return false;
  }
}

export async function adminUpdateUser(
  userId: number,
  data: { name?: string; email?: string; phone?: string; isBanned?: number; monthlyVideoQuota?: number; maxVideoSeconds?: number }
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.email !== undefined) updateData.email = data.email;
    if (data.phone !== undefined) updateData.phone = data.phone;
    if (data.isBanned !== undefined) updateData.isBanned = data.isBanned;
    if (data.monthlyVideoQuota !== undefined) updateData.monthlyVideoQuota = data.monthlyVideoQuota;
    if (data.maxVideoSeconds !== undefined) updateData.maxVideoSeconds = data.maxVideoSeconds;
    if (Object.keys(updateData).length === 0) return true;
    await db.update(users).set(updateData).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error('[Database] Failed to admin update user:', error);
    return false;
  }
}

/**
 * 統計指定用戶本月（曆月）已上傳的影片條數，用於 monthlyVideoQuota soft 限制
 * 同時計算 auctions + merchantProducts 中 videoUrl 不為空且 createdAt 在本月的記錄
 */
export async function countMerchantVideosThisMonth(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  try {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const result: any = await db.execute(sql`
      SELECT
        (SELECT COUNT(*) FROM auctions WHERE createdBy = ${userId} AND videoUrl IS NOT NULL AND videoUrl <> '' AND createdAt >= ${monthStart}) +
        (SELECT COUNT(*) FROM merchantProducts WHERE merchantId = ${userId} AND videoUrl IS NOT NULL AND videoUrl <> '' AND createdAt >= ${monthStart}) AS total
    `);
    const rows = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : (Array.isArray(result) ? result : []);
    return Number(rows?.[0]?.total ?? 0);
  } catch (error) {
    console.error('[Database] Failed to count merchant videos this month:', error);
    return 0;
  }
}

/**
 * 取得指定用戶嘅 monthlyVideoQuota
 */
export async function getUserMonthlyVideoQuota(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 5;
  try {
    const rows = await db.select({ q: users.monthlyVideoQuota }).from(users).where(eq(users.id, userId)).limit(1);
    return Number(rows[0]?.q ?? 5);
  } catch (error) {
    console.error('[Database] Failed to get monthlyVideoQuota:', error);
    return 5;
  }
}

/**
 * 取得指定用戶嘅 maxVideoSeconds（單條影片最長秒數）
 */
export async function getUserMaxVideoSeconds(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 60;
  try {
    const rows = await db.select({ s: users.maxVideoSeconds }).from(users).where(eq(users.id, userId)).limit(1);
    return Number(rows[0]?.s ?? 60);
  } catch (error) {
    console.error('[Database] Failed to get maxVideoSeconds:', error);
    return 60;
  }
}

/**
 * Admin: 設定用戶密碼（已 hash），並標記 mustChangePassword = 1
 * 密碼 hash 由呼叫方（routers.ts）負責
 */
export async function adminSetUserPassword(
  userId: number,
  hashedPassword: string
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.update(users)
      .set({ password: hashedPassword, mustChangePassword: 1 })
      .where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error('[Database] Failed to admin set user password:', error);
    return false;
  }
}

/**
 * 清除 mustChangePassword 旗標（會員成功完成強制更改後呼叫）
 */
export async function clearMustChangePassword(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.update(users).set({ mustChangePassword: 0 }).where(eq(users.id, userId));
    return true;
  } catch (error) {
    console.error('[Database] Failed to clear mustChangePassword:', error);
    return false;
  }
}

/**
 * 一次性清除孤兒資料：刪除所有在商戶相關表格中、但對應 userId 已不存在於 users 表的記錄。
 * 適用於舊有「拆除」功能未完整清理的殘留資料。
 */
export async function cleanOrphanMerchantData(): Promise<{
  success: boolean;
  deletedMerchantApplications: number;
  deletedMerchantProducts: number;
  deletedAuctions: number;
  deletedDepositTopUpRequests: number;
  deletedMerchantSettings: number;
  deletedSellerDeposits: number;
  deletedUserSubscriptions: number;
  error?: string;
}> {
  const zero = {
    success: false, deletedMerchantApplications: 0, deletedMerchantProducts: 0,
    deletedAuctions: 0, deletedDepositTopUpRequests: 0,
    deletedMerchantSettings: 0, deletedSellerDeposits: 0, deletedUserSubscriptions: 0,
  };
  const db = await getDb();
  if (!db) return { ...zero, error: 'Database not available' };

  try {
    let deletedMerchantApplications = 0, deletedMerchantProducts = 0, deletedAuctions = 0;
    let deletedDepositTopUpRequests = 0, deletedMerchantSettings = 0;
    let deletedSellerDeposits = 0, deletedUserSubscriptions = 0;

    const ORPHAN = sql`NOT IN (SELECT id FROM users)`;

    // ── 1. 孤兒拍賣及所有子資料 ──────────────────────────────────────────────
    try {
      await db.execute(sql`DELETE FROM proxyBidLogs WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] proxyBidLogs:', e); }
    try {
      await db.execute(sql`DELETE FROM proxyBids WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] proxyBids:', e); }
    try {
      await db.execute(sql`DELETE FROM bids WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] bids:', e); }
    try {
      await db.execute(sql`DELETE FROM auctionImages WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] auctionImages:', e); }
    try {
      await db.execute(sql`DELETE FROM favorites WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] favorites:', e); }
    try {
      await db.execute(sql`DELETE FROM deposit_transactions WHERE relatedAuctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] deposit_transactions:', e); }
    try {
      await db.execute(sql`DELETE FROM commissionRefundRequests WHERE auctionId IN (SELECT id FROM auctions WHERE createdBy ${ORPHAN})`);
    } catch (e) { console.error('[cleanOrphan] commissionRefundRequests:', e); }
    try {
      const [ar] = await db.execute(sql`DELETE FROM auctions WHERE createdBy ${ORPHAN}`);
      deletedAuctions = (ar as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] auctions:', e); }

    // ── 2. 商戶申請記錄（最重要：從市集移除） ────────────────────────────────
    try {
      const [ma] = await db.execute(sql`DELETE FROM merchantApplications WHERE userId ${ORPHAN}`);
      deletedMerchantApplications = (ma as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] merchantApplications:', e); }

    // ── 3. 商戶市集商品 ───────────────────────────────────────────────────────
    try {
      const [mp] = await db.execute(sql`DELETE FROM merchantProducts WHERE merchantId ${ORPHAN}`);
      deletedMerchantProducts = (mp as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] merchantProducts:', e); }

    // ── 4. 保證金充值申請 ─────────────────────────────────────────────────────
    try {
      const [dtu] = await db.execute(sql`DELETE FROM depositTopUpRequests WHERE userId ${ORPHAN}`);
      deletedDepositTopUpRequests = (dtu as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] depositTopUpRequests:', e); }

    // ── 5. 商戶版面設定 ───────────────────────────────────────────────────────
    try {
      await ensureMerchantSettingsTable();
      const [ms] = await db.execute(sql`DELETE FROM merchant_settings WHERE userId ${ORPHAN}`);
      deletedMerchantSettings = (ms as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] merchant_settings:', e); }

    // ── 6. 保證金帳戶 ─────────────────────────────────────────────────────────
    try {
      const [sd] = await db.execute(sql`DELETE FROM seller_deposits WHERE userId ${ORPHAN}`);
      deletedSellerDeposits = (sd as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] seller_deposits:', e); }

    // ── 7. 訂閱記錄 ───────────────────────────────────────────────────────────
    try {
      const [us] = await db.execute(sql`DELETE FROM user_subscriptions WHERE userId ${ORPHAN}`);
      deletedUserSubscriptions = (us as { affectedRows?: number })?.affectedRows ?? 0;
    } catch (e) { console.error('[cleanOrphan] user_subscriptions:', e); }

    console.log(`[Database] cleanOrphanMerchantData: auctions=${deletedAuctions}, apps=${deletedMerchantApplications}, products=${deletedMerchantProducts}`);
    return {
      success: true, deletedMerchantApplications, deletedMerchantProducts, deletedAuctions,
      deletedDepositTopUpRequests, deletedMerchantSettings,
      deletedSellerDeposits, deletedUserSubscriptions,
    };
  } catch (error) {
    console.error('[Database] cleanOrphanMerchantData failed:', error);
    return { ...zero, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Purge all auction-related data for a merchant:
 * 1. All auctions created by them + every child record (bids, images, proxy bids/logs, favorites, deposit txns, refund requests)
 * 2. All bids placed BY this user on other auctions, and reset those auctions' highestBidderId where needed
 */
export async function purgeMerchantAuctionData(merchantUserId: number): Promise<{
  success: boolean;
  deletedAuctions: number;
  deletedBids: number;
  deletedImages: number;
  deletedProxyBids: number;
  deletedFavorites: number;
  deletedDepositTxns: number;
  deletedRefundRequests: number;
  deletedExternalBids: number;
  error?: string;
}> {
  const db = await getDb();
  const zero = { success: false, deletedAuctions: 0, deletedBids: 0, deletedImages: 0, deletedProxyBids: 0, deletedFavorites: 0, deletedDepositTxns: 0, deletedRefundRequests: 0, deletedExternalBids: 0 };
  if (!db) return { ...zero, error: 'Database not available' };

  try {
    // ── 1. Get all auction IDs created by this merchant ──────────────────────
    const ownAuctions = await db
      .select({ id: auctions.id })
      .from(auctions)
      .where(eq(auctions.createdBy, merchantUserId));
    const ownAuctionIds = ownAuctions.map(a => a.id);

    let deletedBids = 0, deletedImages = 0, deletedProxyBids = 0, deletedFavorites = 0;
    let deletedDepositTxns = 0, deletedRefundRequests = 0;

    if (ownAuctionIds.length > 0) {
      // Delete in dependency order (children first)
      const [plr] = await db.delete(proxyBidLogs).where(inArray(proxyBidLogs.auctionId, ownAuctionIds));
      const [pbr] = await db.delete(proxyBids).where(inArray(proxyBids.auctionId, ownAuctionIds));
      const [br] = await db.delete(bids).where(inArray(bids.auctionId, ownAuctionIds));
      const [ir] = await db.delete(auctionImages).where(inArray(auctionImages.auctionId, ownAuctionIds));
      const [fr] = await db.delete(favorites).where(inArray(favorites.auctionId, ownAuctionIds));
      const [dtr] = await db.delete(depositTransactions).where(inArray(depositTransactions.relatedAuctionId, ownAuctionIds));
      const [crr] = await db.delete(commissionRefundRequests).where(inArray(commissionRefundRequests.auctionId, ownAuctionIds));

      deletedBids = (br as { affectedRows?: number })?.affectedRows ?? 0;
      deletedImages = (ir as { affectedRows?: number })?.affectedRows ?? 0;
      deletedProxyBids = ((plr as { affectedRows?: number })?.affectedRows ?? 0) + ((pbr as { affectedRows?: number })?.affectedRows ?? 0);
      deletedFavorites = (fr as { affectedRows?: number })?.affectedRows ?? 0;
      deletedDepositTxns = (dtr as { affectedRows?: number })?.affectedRows ?? 0;
      deletedRefundRequests = (crr as { affectedRows?: number })?.affectedRows ?? 0;
    }

    // ── 2. Bids placed BY this user on OTHER auctions ────────────────────────
    // Reset highestBidderId on any auction (not created by this user) where this user was the winner
    await db.update(auctions)
      .set({ highestBidderId: null, paymentStatus: null } as Record<string, unknown>)
      .where(eq(auctions.highestBidderId, merchantUserId));

    // Delete remaining bids placed BY this user (on other auctions)
    const [ebr] = await db.delete(bids).where(eq(bids.userId, merchantUserId));
    const deletedExternalBids = (ebr as { affectedRows?: number })?.affectedRows ?? 0;

    // Delete remaining proxy bids/logs by this user on other auctions
    await db.delete(proxyBids).where(eq(proxyBids.userId, merchantUserId));
    await db.delete(proxyBidLogs).where(eq(proxyBidLogs.proxyUserId, merchantUserId));
    await db.delete(proxyBidLogs).where(eq(proxyBidLogs.triggerUserId, merchantUserId));

    // ── 3. Delete the auctions themselves ────────────────────────────────────
    const deletedAuctions = ownAuctionIds.length;
    if (ownAuctionIds.length > 0) {
      await db.delete(auctions).where(inArray(auctions.id, ownAuctionIds));
    }

    console.log(`[PurgeMerchant] userId=${merchantUserId}: auctions=${deletedAuctions}, bids=${deletedBids}, images=${deletedImages}, extBids=${deletedExternalBids}`);

    return { success: true, deletedAuctions, deletedBids, deletedImages, deletedProxyBids, deletedFavorites, deletedDepositTxns, deletedRefundRequests, deletedExternalBids };
  } catch (error) {
    console.error('[Database] purgeMerchantAuctionData failed:', error);
    return { ...zero, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export async function deleteUserAndData(userId: number): Promise<{ success: boolean; error?: string }> {
  const db = await getDb();
  if (!db) return { success: false, error: 'Database not available' };
  try {
    // ── 1. 清除商戶拍賣相關資料（含拍賣本身、出價、競拍記錄、圖片等） ──
    try { await purgeMerchantAuctionData(userId); } catch {}

    // ── 2. 商戶市集出售商品 ──
    try { await db.delete(merchantProducts).where(eq(merchantProducts.merchantId, userId)); } catch {}

    // ── 3. 商戶申請記錄（含 approved 記錄，確保不再出現在商戶市集） ──
    try { await db.delete(merchantApplications).where(eq(merchantApplications.userId, userId)); } catch {}

    // ── 4. 保證金充值申請 ──
    try { await db.delete(depositTopUpRequests).where(eq(depositTopUpRequests.userId, userId)); } catch {}

    // ── 6. 商戶版面設定（raw SQL，無 Drizzle ORM 表） ──
    try { await db.execute(sql`DELETE FROM merchant_settings WHERE userId = ${userId}`); } catch {}

    // ── 7. 其他競拍活動（作為買家） ──
    // Nullify highest bidder on any live auctions
    await db.update(auctions)
      .set({ highestBidderId: null } as Record<string, unknown>)
      .where(eq(auctions.highestBidderId, userId));

    // Delete proxy bid logs (as buyer)
    try {
      await db.delete(proxyBidLogs).where(eq(proxyBidLogs.proxyUserId, userId));
      await db.delete(proxyBidLogs).where(eq(proxyBidLogs.triggerUserId, userId));
    } catch {}

    // Delete proxy bids (as buyer)
    try { await db.delete(proxyBids).where(eq(proxyBids.userId, userId)); } catch {}

    // Delete bids (as buyer)
    try { await db.delete(bids).where(eq(bids.userId, userId)); } catch {}

    // Delete favorites (as buyer)
    try { await db.delete(favorites).where(eq(favorites.userId, userId)); } catch {}

    // ── 8. 訂閱 ──
    try { await db.delete(userSubscriptions).where(eq(userSubscriptions.userId, userId)); } catch {}

    // ── 9. 保證金交易記錄及保證金帳戶 ──
    try {
      await db.delete(depositTransactions).where(eq(depositTransactions.userId, userId));
      await db.delete(sellerDeposits).where(eq(sellerDeposits.userId, userId));
    } catch {}

    // ── 10. 最後刪除用戶本身 ──
    await db.delete(users).where(eq(users.id, userId));

    return { success: true };
  } catch (error) {
    console.error('[Database] Failed to delete user and data:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

// ─── Merchant Applications ────────────────────────────────────────────────────

export async function createMerchantApplication(data: InsertMerchantApplication) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const [result] = await db.insert(merchantApplications).values(data);
  return result;
}

export async function updateMerchantProfile(
  userId: number,
  data: { merchantName: string; selfIntro: string; whatsapp: string; facebook?: string | null; merchantIcon?: string | null; auctionClosingMessage?: string | null }
) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.update(merchantApplications)
    .set({
      merchantName: data.merchantName,
      selfIntro: data.selfIntro,
      whatsapp: data.whatsapp,
      ...(data.facebook !== undefined ? { facebook: data.facebook } : {}),
      ...(data.merchantIcon !== undefined ? { merchantIcon: data.merchantIcon } : {}),
      ...(data.auctionClosingMessage !== undefined ? { auctionClosingMessage: data.auctionClosingMessage } : {}),
    })
    .where(and(eq(merchantApplications.userId, userId), eq(merchantApplications.status, 'approved')));
}

export async function getMerchantApplicationByUser(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(merchantApplications)
    .where(eq(merchantApplications.userId, userId))
    .orderBy(desc(merchantApplications.createdAt))
    .limit(1);
  return result[0];
}

export async function getAllMerchantApplications() {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: merchantApplications.id,
    userId: merchantApplications.userId,
    contactName: merchantApplications.contactName,
    merchantName: merchantApplications.merchantName,
    selfIntro: merchantApplications.selfIntro,
    whatsapp: merchantApplications.whatsapp,
    yearsExperience: merchantApplications.yearsExperience,
    merchantIcon: merchantApplications.merchantIcon,
    categories: merchantApplications.categories,
    samplePhotos: merchantApplications.samplePhotos,
    status: merchantApplications.status,
    adminNote: merchantApplications.adminNote,
    // ── 3-in-1 onboarding fields ──
    chosenPlanId: merchantApplications.chosenPlanId,
    chosenPeriod: merchantApplications.chosenPeriod,
    chosenDepositTierId: merchantApplications.chosenDepositTierId,
    totalAmount: merchantApplications.totalAmount,
    paymentReference: merchantApplications.paymentReference,
    paymentProofUrl: merchantApplications.paymentProofUrl,
    chosenPlanName: sql<string | null>`(SELECT name FROM subscription_plans WHERE id = ${merchantApplications.chosenPlanId})`,
    chosenTierName: sql<string | null>`(SELECT name FROM depositTierPresets WHERE id = ${merchantApplications.chosenDepositTierId})`,
    chosenTierAmount: sql<string | null>`(SELECT amount FROM depositTierPresets WHERE id = ${merchantApplications.chosenDepositTierId})`,
    createdAt: merchantApplications.createdAt,
    updatedAt: merchantApplications.updatedAt,
    applicantName: sql<string | null>`(SELECT name FROM users WHERE id = ${merchantApplications.userId})`,
    applicantEmail: sql<string | null>`(SELECT email FROM users WHERE id = ${merchantApplications.userId})`,
    applicantPhone: sql<string | null>`(SELECT phone FROM users WHERE id = ${merchantApplications.userId})`,
  })
  .from(merchantApplications)
  .orderBy(desc(merchantApplications.createdAt));
}

// ── Merchant Settings ─────────────────────────────────────────────────────────

let _merchantSettingsTableChecked = false;
async function ensureMerchantSettingsTable() {
  if (_merchantSettingsTableChecked) return;
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS merchant_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL UNIQUE,
        defaultEndDayOffset INT NOT NULL DEFAULT 7,
        defaultEndTime VARCHAR(5) NOT NULL DEFAULT '23:00',
        defaultStartingPrice DECIMAL(10,2) NOT NULL DEFAULT 0,
        defaultBidIncrement INT NOT NULL DEFAULT 30,
        defaultAntiSnipeEnabled INT NOT NULL DEFAULT 1,
        defaultAntiSnipeMinutes INT NOT NULL DEFAULT 3,
        defaultExtendMinutes INT NOT NULL DEFAULT 3,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    // Add defaultStartingPrice column if missing (migration for existing tables)
    const colCheck = await db.execute(sql`
      SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'merchant_settings'
        AND COLUMN_NAME = 'defaultStartingPrice'
    `);
    const colRows = colCheck as unknown as [Array<Record<string, unknown>>, unknown];
    const colRow = Array.isArray(colRows[0]) ? colRows[0][0] : (colRows as unknown as Array<Record<string, unknown>>)[0];
    if (colRow && Number(colRow.cnt) === 0) {
      await db.execute(sql`
        ALTER TABLE merchant_settings
          ADD COLUMN defaultStartingPrice DECIMAL(10,2) NOT NULL DEFAULT 0
      `);
    }
    // Add defaultBidIncrement column if missing
    const bidColCheck = await db.execute(sql`
      SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'merchant_settings'
        AND COLUMN_NAME = 'defaultBidIncrement'
    `);
    const bidColRows = bidColCheck as unknown as [Array<Record<string, unknown>>, unknown];
    const bidColRow = Array.isArray(bidColRows[0]) ? bidColRows[0][0] : (bidColRows as unknown as Array<Record<string, unknown>>)[0];
    if (bidColRow && Number(bidColRow.cnt) === 0) {
      await db.execute(sql`
        ALTER TABLE merchant_settings
          ADD COLUMN defaultBidIncrement INT NOT NULL DEFAULT 30
      `);
    }
    // Add antiSnipe default columns if missing
    for (const [colName, colDef] of [
      ['defaultAntiSnipeEnabled', 'INT NOT NULL DEFAULT 1'],
      ['defaultAntiSnipeMinutes', 'INT NOT NULL DEFAULT 3'],
      ['defaultExtendMinutes', 'INT NOT NULL DEFAULT 3'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    // Add listingLayout column if missing
    const layoutColCheck = await db.execute(sql`
      SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'merchant_settings'
        AND COLUMN_NAME = 'listingLayout'
    `);
    const layoutColRows = layoutColCheck as unknown as [Array<Record<string, unknown>>, unknown];
    const layoutColRow = Array.isArray(layoutColRows[0]) ? layoutColRows[0][0] : (layoutColRows as unknown as Array<Record<string, unknown>>)[0];
    if (layoutColRow && Number(layoutColRow.cnt) === 0) {
      await db.execute(sql`ALTER TABLE merchant_settings ADD COLUMN listingLayout VARCHAR(10) NOT NULL DEFAULT 'grid2'`);
    }
    // Add paymentInstructions and deliveryInfo columns if missing
    for (const [colName, colDef] of [
      ['paymentInstructions', 'TEXT NULL'],
      ['deliveryInfo', 'TEXT NULL'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    // Add fbShareTemplate / fbShareTemplateProduct / fbGroups columns if missing
    for (const [colName, colDef] of [
      ['fbShareTemplate', 'TEXT NULL'],
      ['fbShareTemplateProduct', 'TEXT NULL'],
      ['fbGroups', 'TEXT NULL'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    // Add auctionsPerPage / productsPerPage / showSoldProducts columns if missing
    for (const [colName, colDef] of [
      ['auctionsPerPage', 'INT NOT NULL DEFAULT 10'],
      ['productsPerPage', 'INT NOT NULL DEFAULT 10'],
      ['showSoldProducts', 'TINYINT NOT NULL DEFAULT 1'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    // Add fbRefreshPreviewEnabled column if missing (admin per-merchant toggle, default 0 = off)
    for (const [colName, colDef] of [
      ['fbRefreshPreviewEnabled', 'TINYINT NOT NULL DEFAULT 0'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    // Add watermark + chat auto-reply columns if missing
    for (const [colName, colDef] of [
      ['watermarkEnabled', 'INT NOT NULL DEFAULT 1'],
      ['watermarkText', 'VARCHAR(100) NULL'],
      ['watermarkOpacity', 'INT NOT NULL DEFAULT 45'],
      ['watermarkShadow', 'INT NOT NULL DEFAULT 1'],
      ['watermarkPosition', "VARCHAR(30) NOT NULL DEFAULT 'center-diagonal'"],
      ['watermarkSize', 'INT NOT NULL DEFAULT 12'],
      ['chatAutoReplyEnabled', 'INT NOT NULL DEFAULT 0'],
      ['chatAutoReplyMessage', 'TEXT NULL'],
      ['offersGloballyEnabled', 'TINYINT NOT NULL DEFAULT 1'],
      ['offerWindowDays', 'INT NOT NULL DEFAULT 7'],
      ['offerMaxPerWindow', 'INT NOT NULL DEFAULT 3'],
      ['autoGenerateCover', 'TINYINT NOT NULL DEFAULT 0'],
      ['autoGenerateProductCover', 'TINYINT NOT NULL DEFAULT 0'],
      ['productCategories', 'TEXT NULL'],
      ['showEndedAuctions', 'TINYINT NOT NULL DEFAULT 0'],
      ['hideEndedAfterDays', 'INT NOT NULL DEFAULT 7'],
    ] as [string, string][]) {
      const chk = await db.execute(sql`
        SELECT COUNT(*) as cnt FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'merchant_settings'
          AND COLUMN_NAME = ${colName}
      `);
      const chkRows = chk as unknown as [Array<Record<string, unknown>>, unknown];
      const chkRow = Array.isArray(chkRows[0]) ? chkRows[0][0] : (chkRows as unknown as Array<Record<string, unknown>>)[0];
      if (chkRow && Number(chkRow.cnt) === 0) {
        await db.execute(sql.raw(`ALTER TABLE merchant_settings ADD COLUMN ${colName} ${colDef}`));
      }
    }
    _merchantSettingsTableChecked = true;
  } catch (error) {
    console.error('[Database] Failed to ensure merchant_settings table:', error);
  }
}

const MERCHANT_SETTINGS_DEFAULTS = {
  defaultEndDayOffset: 7,
  defaultEndTime: '23:00',
  defaultStartingPrice: 0,
  defaultBidIncrement: 30,
  defaultAntiSnipeEnabled: 1,
  defaultAntiSnipeMinutes: 3,
  defaultExtendMinutes: 3,
  listingLayout: 'grid2',
  paymentInstructions: null as string | null,
  deliveryInfo: null as string | null,
  watermarkEnabled: 1,
  watermarkText: null as string | null,
  watermarkOpacity: 45,
  watermarkShadow: 1,
  watermarkPosition: 'center-diagonal',
  watermarkSize: 12,
  fbShareTemplate: null as string | null,
  fbShareTemplateProduct: null as string | null,
  fbGroups: null as string | null,
  auctionsPerPage: 10,
  productsPerPage: 10,
  showSoldProducts: 1,
  fbRefreshPreviewEnabled: 0,
  chatAutoReplyEnabled: 0,
  chatAutoReplyMessage: null as string | null,
  winnerAutoReplyMessage: null as string | null,
  offersGloballyEnabled: 1,
  offerWindowDays: 7,
  offerMaxPerWindow: 3,
  failureLockThreshold: 3,
  failureLockDays: 3,
  failureLockEnabled: 0,
  autoGenerateCover: 0,
  autoGenerateProductCover: 0,
  productCategories: null as string | null,
  showEndedAuctions: 0,
  hideEndedAfterDays: 7,
  showEndedOnMainPage: 1,
  mainPageEndedDays: 7,
  showUnsoldEnded: 0,
  allowBroadcastAll: 0,
};
export async function getMerchantSettings(userId: number): Promise<typeof MERCHANT_SETTINGS_DEFAULTS> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) return { ...MERCHANT_SETTINGS_DEFAULTS };
  try {
    const result = await db.execute(sql`SELECT defaultEndDayOffset, defaultEndTime, defaultStartingPrice, defaultBidIncrement, defaultAntiSnipeEnabled, defaultAntiSnipeMinutes, defaultExtendMinutes, listingLayout, paymentInstructions, deliveryInfo, watermarkEnabled, watermarkText, watermarkOpacity, watermarkShadow, watermarkPosition, watermarkSize, fbShareTemplate, fbShareTemplateProduct, fbGroups, auctionsPerPage, productsPerPage, showSoldProducts, fbRefreshPreviewEnabled, chatAutoReplyEnabled, chatAutoReplyMessage, winnerAutoReplyMessage, offersGloballyEnabled, offerWindowDays, offerMaxPerWindow, failureLockThreshold, failureLockDays, failureLockEnabled, autoGenerateCover, autoGenerateProductCover, productCategories, showEndedAuctions, hideEndedAfterDays FROM merchant_settings WHERE userId = ${userId} LIMIT 1`);
    const rawRows = result as unknown as [Array<Record<string, unknown>>, unknown];
    let row: Record<string, unknown> | null = null;
    if (Array.isArray(rawRows[0])) {
      row = rawRows[0][0] ?? null;
    } else if (Array.isArray(rawRows)) {
      row = (rawRows as unknown as Array<Record<string, unknown>>)[0] ?? null;
    }
    if (row && typeof row === 'object') {
      // Fetch new columns separately with fallback — guards against columns not yet existing on older DBs
      let showEndedOnMainPage = 1;
      let mainPageEndedDays = 7;
      let showUnsoldEnded = 0;
      let allowBroadcastAll = 0;
      try {
        const r2 = await db.execute(sql`SELECT showEndedOnMainPage, mainPageEndedDays, showUnsoldEnded, allowBroadcastAll FROM merchant_settings WHERE userId = ${userId} LIMIT 1`);
        const r2rows = r2 as unknown as [Array<Record<string, unknown>>, unknown];
        const r2row = Array.isArray(r2rows[0]) ? r2rows[0][0] : (Array.isArray(r2rows) ? (r2rows as unknown as Array<Record<string, unknown>>)[0] : null);
        if (r2row) {
          showEndedOnMainPage = Number(r2row.showEndedOnMainPage ?? 1);
          mainPageEndedDays = Number(r2row.mainPageEndedDays ?? 2);
          showUnsoldEnded = Number(r2row.showUnsoldEnded ?? 0);
          allowBroadcastAll = Number(r2row.allowBroadcastAll ?? 0);
        }
      } catch { /* columns may not exist yet on this DB — use defaults above */ }
      return {
        defaultEndDayOffset: Number(row.defaultEndDayOffset ?? 7),
        defaultEndTime: String(row.defaultEndTime ?? '23:00'),
        defaultStartingPrice: Number(row.defaultStartingPrice ?? 0),
        defaultBidIncrement: Number(row.defaultBidIncrement ?? 30),
        defaultAntiSnipeEnabled: Number(row.defaultAntiSnipeEnabled ?? 1),
        defaultAntiSnipeMinutes: Number(row.defaultAntiSnipeMinutes ?? 3),
        defaultExtendMinutes: Number(row.defaultExtendMinutes ?? 3),
        listingLayout: String(row.listingLayout ?? 'grid2'),
        paymentInstructions: row.paymentInstructions != null ? String(row.paymentInstructions) : null,
        deliveryInfo: row.deliveryInfo != null ? String(row.deliveryInfo) : null,
        watermarkEnabled: Number(row.watermarkEnabled ?? 1),
        watermarkText: row.watermarkText != null ? String(row.watermarkText) : null,
        watermarkOpacity: Number(row.watermarkOpacity ?? 45),
        watermarkShadow: Number(row.watermarkShadow ?? 1),
        watermarkPosition: String(row.watermarkPosition ?? 'center-diagonal'),
        watermarkSize: Number(row.watermarkSize ?? 12),
        fbShareTemplate: row.fbShareTemplate != null ? String(row.fbShareTemplate) : null,
        fbShareTemplateProduct: row.fbShareTemplateProduct != null ? String(row.fbShareTemplateProduct) : null,
        fbGroups: row.fbGroups != null ? String(row.fbGroups) : null,
        auctionsPerPage: Number(row.auctionsPerPage ?? 10),
        productsPerPage: Number(row.productsPerPage ?? 10),
        showSoldProducts: Number(row.showSoldProducts ?? 1),
        fbRefreshPreviewEnabled: Number(row.fbRefreshPreviewEnabled ?? 0),
        chatAutoReplyEnabled: Number(row.chatAutoReplyEnabled ?? 0),
        chatAutoReplyMessage: row.chatAutoReplyMessage != null ? String(row.chatAutoReplyMessage) : null,
        winnerAutoReplyMessage: row.winnerAutoReplyMessage != null ? String(row.winnerAutoReplyMessage) : null,
        offersGloballyEnabled: Number(row.offersGloballyEnabled ?? 1),
        offerWindowDays: Number(row.offerWindowDays ?? 7),
        offerMaxPerWindow: Number(row.offerMaxPerWindow ?? 3),
        failureLockThreshold: Number(row.failureLockThreshold ?? 3),
        failureLockDays: Number(row.failureLockDays ?? 3),
        failureLockEnabled: Number(row.failureLockEnabled ?? 0),
        autoGenerateCover: Number(row.autoGenerateCover ?? 0),
        autoGenerateProductCover: Number(row.autoGenerateProductCover ?? 0),
        productCategories: row.productCategories != null ? String(row.productCategories) : null,
        showEndedAuctions: Number(row.showEndedAuctions ?? 0),
        hideEndedAfterDays: Number(row.hideEndedAfterDays ?? 7),
        showEndedOnMainPage,
        mainPageEndedDays,
        showUnsoldEnded,
        allowBroadcastAll,
      };
    }
    return { ...MERCHANT_SETTINGS_DEFAULTS };
  } catch (error) {
    console.error('[Database] getMerchantSettings error:', error);
    return { ...MERCHANT_SETTINGS_DEFAULTS };
  }
}

export async function setMerchantPageSizes(userId: number, auctionsPerPage: number, productsPerPage: number, showSoldProducts: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, auctionsPerPage, productsPerPage, showSoldProducts)
    VALUES (${userId}, ${auctionsPerPage}, ${productsPerPage}, ${showSoldProducts})
    ON DUPLICATE KEY UPDATE auctionsPerPage = ${auctionsPerPage}, productsPerPage = ${productsPerPage}, showSoldProducts = ${showSoldProducts}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function upsertWatermarkSettings(userId: number, enabled: number, text: string | null, opacity: number, shadow: number, position: string, size: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, watermarkEnabled, watermarkText, watermarkOpacity, watermarkShadow, watermarkPosition, watermarkSize)
    VALUES (${userId}, ${enabled}, ${text}, ${opacity}, ${shadow}, ${position}, ${size})
    ON DUPLICATE KEY UPDATE
      watermarkEnabled = ${enabled},
      watermarkText = ${text},
      watermarkOpacity = ${opacity},
      watermarkShadow = ${shadow},
      watermarkPosition = ${position},
      watermarkSize = ${size},
      updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function upsertMerchantFbGroups(userId: number, fbGroups: string | null): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, fbGroups)
    VALUES (${userId}, ${fbGroups})
    ON DUPLICATE KEY UPDATE fbGroups = ${fbGroups}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMerchantEndedAuctionVisibility(userId: number, showEndedAuctions: number, hideEndedAfterDays: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, showEndedAuctions, hideEndedAfterDays)
    VALUES (${userId}, ${showEndedAuctions}, ${hideEndedAfterDays})
    ON DUPLICATE KEY UPDATE showEndedAuctions = ${showEndedAuctions}, hideEndedAfterDays = ${hideEndedAfterDays}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function getEndedAuctionsByMerchant(merchantId: number, hideAfterDays: number, showUnsoldEnded = 0) {
  const db = await getDb();
  if (!db) return [];
  try {
    const { users: usersTable } = await import('../drizzle/schema');
    const conds = [
      eq(auctions.createdBy, merchantId),
      sql`${auctions.status} = 'ended'`,
      sql`(${auctions.archived} = 0 OR ${auctions.archived} IS NULL)`,
    ] as Parameters<typeof and>;
    if (hideAfterDays > 0) {
      const cutoff = new Date(Date.now() - hideAfterDays * 24 * 60 * 60 * 1000);
      conds.push(gte(auctions.endTime, cutoff));
    }
    if (!showUnsoldEnded) {
      conds.push(isNotNull(auctions.highestBidderId));
    }
    const rows = await db.select({
      id: auctions.id,
      title: auctions.title,
      currentPrice: auctions.currentPrice,
      startingPrice: auctions.startingPrice,
      endTime: auctions.endTime,
      status: auctions.status,
      currency: auctions.currency,
      category: auctions.category,
      bidIncrement: auctions.bidIncrement,
      createdBy: auctions.createdBy,
      highestBidderId: auctions.highestBidderId,
      highestBidderName: usersTable.name,
      highestBidderIsAnonymous: sql<number>`COALESCE((SELECT isAnonymous FROM bids WHERE auctionId = ${auctions.id} AND userId = ${auctions.highestBidderId} ORDER BY id DESC LIMIT 1), 0)`,
      bidCount: sql<number>`(SELECT COUNT(*) FROM bids WHERE auctionId = ${auctions.id})`,
      createdAt: auctions.createdAt,
      antiSnipeEnabled: auctions.antiSnipeEnabled,
      antiSnipeMinutes: auctions.antiSnipeMinutes,
      extendMinutes: auctions.extendMinutes,
      displayMode: auctions.displayMode,
      sellerName: sql<string | null>`(SELECT name FROM users WHERE id = ${auctions.createdBy})`,
      sellerPhotoUrl: sql<string | null>`(SELECT COALESCE(NULLIF(TRIM(ma.merchantIcon),''), NULLIF(TRIM(u.photoUrl),'')) FROM users u LEFT JOIN merchantApplications ma ON ma.userId = u.id AND ma.status = 'approved' WHERE u.id = ${auctions.createdBy} LIMIT 1)`,
      fbShareTemplate: sql<string | null>`(SELECT fbShareTemplate FROM merchant_settings WHERE userId = ${auctions.createdBy} LIMIT 1)`,
    }).from(auctions)
      .leftJoin(usersTable, eq(auctions.highestBidderId, usersTable.id))
      .where(and(...conds))
      .orderBy(desc(auctions.endTime));
    return await Promise.all(rows.map(async (row) => {
      const imgs = await getAuctionImages(row.id);
      const highestBidderName = row.highestBidderIsAnonymous === 1 ? '🕵️ 匿名買家' : (row.highestBidderName ?? null);
      return { ...row, coverImage: imgs[0]?.imageUrl ?? null, images: imgs, highestBidderName };
    }));
  } catch (err) {
    console.error('[getEndedAuctionsByMerchant] error:', err);
    return [];
  }
}

export async function getRecentlyEndedForMainPage(): Promise<Array<{
  id: number; title: string; endTime: Date | string; createdBy: number;
  currency: string | null; sellerName: string | null; coverImage: string | null;
}>> {
  // Use raw pool directly — db.execute() result structure varies across MySQL/TiDB versions
  const pool = await getRawPool();
  if (!pool) return [];

  const mapRow = (r: Record<string, unknown>) => ({
    id: Number(r.id),
    title: String(r.title ?? ''),
    endTime: r.endTime as Date | string,
    createdBy: Number(r.createdBy),
    currency: r.currency != null ? String(r.currency) : null,
    sellerName: r.sellerName != null ? String(r.sellerName) : null,
    coverImage: r.coverImage != null ? String(r.coverImage) : null,
  });

  // Try full query with per-merchant settings (showEndedOnMainPage, mainPageEndedDays, showUnsoldEnded)
  try {
    const [rows] = await pool.execute(
      `SELECT
        a.id, a.title, a.endTime, a.createdBy, a.currency,
        (SELECT name FROM users WHERE id = a.createdBy LIMIT 1) AS sellerName,
        (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY id ASC LIMIT 1) AS coverImage
      FROM auctions a
      WHERE a.status = 'ended'
        AND (a.archived = 0 OR a.archived IS NULL)
        AND COALESCE((SELECT showEndedOnMainPage FROM merchant_settings WHERE userId = a.createdBy LIMIT 1), 1) = 1
        AND a.endTime >= DATE_SUB(NOW(), INTERVAL LEAST(COALESCE(
          (SELECT mainPageEndedDays FROM merchant_settings WHERE userId = a.createdBy LIMIT 1), 7
        ), 30) DAY)
        AND NOT (a.highestBidderId IS NULL AND COALESCE((SELECT showUnsoldEnded FROM merchant_settings WHERE userId = a.createdBy LIMIT 1), 0) = 0)
      ORDER BY a.endTime DESC
      LIMIT 200`
    );
    const result = (rows as Array<Record<string, unknown>>).map(mapRow);
    console.log('[getRecentlyEndedForMainPage] full query returned', result.length, 'rows');
    return result;
  } catch (err1) {
    console.warn('[getRecentlyEndedForMainPage] full query failed, trying fallback:', (err1 as Error).message);
    // Fallback: columns may not exist yet on this DB
    try {
      const [rows] = await pool.execute(
        `SELECT
          a.id, a.title, a.endTime, a.createdBy, a.currency,
          (SELECT name FROM users WHERE id = a.createdBy LIMIT 1) AS sellerName,
          (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY id ASC LIMIT 1) AS coverImage
        FROM auctions a
        WHERE a.status = 'ended'
          AND (a.archived = 0 OR a.archived IS NULL)
          AND a.endTime >= DATE_SUB(NOW(), INTERVAL 2 DAY)
          AND a.highestBidderId IS NOT NULL
        ORDER BY a.endTime DESC
        LIMIT 200`
      );
      const result = (rows as Array<Record<string, unknown>>).map(mapRow);
      console.log('[getRecentlyEndedForMainPage] fallback query returned', result.length, 'rows');
      return result;
    } catch (err2) {
      console.error('[getRecentlyEndedForMainPage] both queries failed:', (err2 as Error).message);
      return [];
    }
  }
}

export async function setShowUnsoldEnded(userId: number, showUnsoldEnded: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, showUnsoldEnded)
    VALUES (${userId}, ${showUnsoldEnded})
    ON DUPLICATE KEY UPDATE showUnsoldEnded = ${showUnsoldEnded}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMainPageEndedDisplay(userId: number, showEndedOnMainPage: number, mainPageEndedDays: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, showEndedOnMainPage, mainPageEndedDays)
    VALUES (${userId}, ${showEndedOnMainPage}, ${mainPageEndedDays})
    ON DUPLICATE KEY UPDATE showEndedOnMainPage = ${showEndedOnMainPage}, mainPageEndedDays = ${mainPageEndedDays}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMerchantListingLayout(userId: number, listingLayout: string): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, listingLayout)
    VALUES (${userId}, ${listingLayout})
    ON DUPLICATE KEY UPDATE listingLayout = ${listingLayout}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setAutoGenerateCover(userId: number, enabled: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, autoGenerateCover)
    VALUES (${userId}, ${enabled})
    ON DUPLICATE KEY UPDATE autoGenerateCover = ${enabled}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setAutoGenerateProductCover(userId: number, enabled: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, autoGenerateProductCover)
    VALUES (${userId}, ${enabled})
    ON DUPLICATE KEY UPDATE autoGenerateProductCover = ${enabled}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMerchantCategories(userId: number, categories: string[]): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const json = JSON.stringify(categories);
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, productCategories)
    VALUES (${userId}, ${json})
    ON DUPLICATE KEY UPDATE productCategories = ${json}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMerchantOffersEnabled(userId: number, enabled: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, offersGloballyEnabled)
    VALUES (${userId}, ${enabled})
    ON DUPLICATE KEY UPDATE offersGloballyEnabled = ${enabled}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function setMerchantFailureLock(userId: number, threshold: number, days: number, enabled?: boolean): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const t = Math.max(1, Math.min(20, Math.floor(threshold)));
  const d = Math.max(1, Math.min(60, Math.floor(days)));
  const en = enabled === true ? 1 : 0;
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, failureLockThreshold, failureLockDays, failureLockEnabled)
    VALUES (${userId}, ${t}, ${d}, ${en})
    ON DUPLICATE KEY UPDATE failureLockThreshold = ${t}, failureLockDays = ${d}, failureLockEnabled = ${en}, updatedAt = CURRENT_TIMESTAMP
  `);
}

/**
 * 計算買家對某商戶嘅封鎖狀況：
 * - 過去 30 日內被該商戶 cancel 並標記失約嘅次數 >= threshold → 由最後一次失約計起 lockDays 日內凍結
 * 回傳 { locked, lockedUntil, failureCount, threshold, lockDays, lastFailureAt, merchantName }
 */
export async function getBuyerLockFromMerchant(buyerId: number, merchantId: number): Promise<{
  locked: boolean;
  lockedUntil: Date | null;
  failureCount: number;
  threshold: number;
  lockDays: number;
  lastFailureAt: Date | null;
  merchantName: string | null;
  enabled: boolean;
}> {
  const settings = await getMerchantSettings(merchantId);
  const threshold = Math.max(1, Number(settings.failureLockThreshold ?? 3));
  const lockDays = Math.max(1, Number(settings.failureLockDays ?? 3));
  const enabled = Number(settings.failureLockEnabled ?? 0) === 1;
  // 商戶關閉「買家失約封鎖」總開關時，完全跳過任何查詢／檢查
  if (!enabled) {
    return { locked: false, lockedUntil: null, failureCount: 0, threshold, lockDays, lastFailureAt: null, merchantName: null, enabled };
  }
  const db = await getDb();
  if (!db) return { locked: false, lockedUntil: null, failureCount: 0, threshold, lockDays, lastFailureAt: null, merchantName: null, enabled };
  try {
    const rows: any = await db.execute(sql`
      SELECT COUNT(*) AS cnt, MAX(cancelledAt) AS lastFailure
      FROM productOrders
      WHERE buyerId = ${buyerId}
        AND merchantId = ${merchantId}
        AND status = 'cancelled'
        AND markedAsBuyerFailure = 1
        AND cancelledAt IS NOT NULL
        AND cancelledAt > (NOW() - INTERVAL 30 DAY)
    `);
    const row: any = (rows[0] as any[])[0] ?? {};
    const failureCount = Number(row.cnt ?? 0);
    const lastFailureAt = row.lastFailure ? new Date(row.lastFailure) : null;
    let lockedUntil: Date | null = null;
    if (enabled && failureCount >= threshold && lastFailureAt) {
      lockedUntil = new Date(lastFailureAt.getTime() + lockDays * 24 * 60 * 60 * 1000);
    }
    const locked = enabled && !!(lockedUntil && lockedUntil.getTime() > Date.now());
    let merchantName: string | null = null;
    try {
      const m: any = await db.execute(sql`SELECT merchantName FROM merchantApplications WHERE userId = ${merchantId} AND status = 'approved' LIMIT 1`);
      merchantName = (m[0] as any[])[0]?.merchantName ?? null;
    } catch {}
    return { locked, lockedUntil, failureCount, threshold, lockDays, lastFailureAt, merchantName, enabled };
  } catch (e) {
    console.error('[getBuyerLockFromMerchant] error', e);
    return { locked: false, lockedUntil: null, failureCount: 0, threshold, lockDays, lastFailureAt: null, merchantName: null, enabled };
  }
}

export async function assertBuyerNotLockedFromMerchant(buyerId: number, merchantId: number, action: '落單' | '出價' | '排價' = '落單'): Promise<void> {
  if (buyerId === merchantId) return;
  const lock = await getBuyerLockFromMerchant(buyerId, merchantId);
  if (lock.locked && lock.lockedUntil) {
    const untilStr = lock.lockedUntil.toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const merchantLabel = lock.merchantName ? `「${lock.merchantName}」` : '此商戶';
    throw new Error(`你因失約 ${lock.failureCount} 次，已被${merchantLabel}暫停${action}權限至 ${untilStr}（HKT）。`);
  }
}

export async function setMerchantOfferLimits(userId: number, windowDays: number, maxPerWindow: number): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const wd = Math.max(1, Math.min(365, Math.floor(windowDays)));
  const mx = Math.max(1, Math.min(20, Math.floor(maxPerWindow)));
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, offerWindowDays, offerMaxPerWindow)
    VALUES (${userId}, ${wd}, ${mx})
    ON DUPLICATE KEY UPDATE offerWindowDays = ${wd}, offerMaxPerWindow = ${mx}, updatedAt = CURRENT_TIMESTAMP
  `);
}

export async function upsertMerchantSettings(userId: number, defaultEndDayOffset: number, defaultEndTime: string, defaultStartingPrice: number, defaultBidIncrement: number, defaultAntiSnipeEnabled: number, defaultAntiSnipeMinutes: number, defaultExtendMinutes: number, paymentInstructions?: string | null, deliveryInfo?: string | null, fbShareTemplate?: string | null, fbShareTemplateProduct?: string | null, winnerAutoReplyMessage?: string | null): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const pi = paymentInstructions ?? null;
  const di = deliveryInfo ?? null;
  const fst = fbShareTemplate ?? null;
  const fstp = fbShareTemplateProduct ?? null;
  const warm = winnerAutoReplyMessage ?? null;
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, defaultEndDayOffset, defaultEndTime, defaultStartingPrice, defaultBidIncrement, defaultAntiSnipeEnabled, defaultAntiSnipeMinutes, defaultExtendMinutes, paymentInstructions, deliveryInfo, fbShareTemplate, fbShareTemplateProduct, winnerAutoReplyMessage)
    VALUES (${userId}, ${defaultEndDayOffset}, ${defaultEndTime}, ${defaultStartingPrice}, ${defaultBidIncrement}, ${defaultAntiSnipeEnabled}, ${defaultAntiSnipeMinutes}, ${defaultExtendMinutes}, ${pi}, ${di}, ${fst}, ${fstp}, ${warm})
    ON DUPLICATE KEY UPDATE
      defaultEndDayOffset = ${defaultEndDayOffset},
      defaultEndTime = ${defaultEndTime},
      defaultStartingPrice = ${defaultStartingPrice},
      defaultBidIncrement = ${defaultBidIncrement},
      defaultAntiSnipeEnabled = ${defaultAntiSnipeEnabled},
      defaultAntiSnipeMinutes = ${defaultAntiSnipeMinutes},
      defaultExtendMinutes = ${defaultExtendMinutes},
      paymentInstructions = ${pi},
      deliveryInfo = ${di},
      fbShareTemplate = ${fst},
      fbShareTemplateProduct = ${fstp},
      winnerAutoReplyMessage = ${warm},
      updatedAt = CURRENT_TIMESTAMP
  `);
}

/** 撤銷商戶資格：把申請狀態改為 rejected + 刪除市集商品（保留用戶帳號及保證金帳戶） */
export async function revokeMerchantStatus(userId: number): Promise<{ success: boolean; error?: string }> {
  const db = await getDb();
  if (!db) return { success: false, error: 'DB unavailable' };
  try {
    // 1. 找出該用戶的商戶申請記錄
    const app = await getMerchantApplicationByUser(userId);
    if (!app) return { success: false, error: '找不到商戶申請記錄' };
    // 2. 把申請狀態改為 rejected（從市集消失）
    await db.update(merchantApplications)
      .set({ status: 'rejected', adminNote: '管理員撤銷商戶資格' })
      .where(eq(merchantApplications.id, app.id));
    // 3. 刪除市集出售商品
    await db.delete(merchantProducts).where(eq(merchantProducts.merchantId, userId));
    return { success: true };
  } catch (error) {
    console.error('[Database] revokeMerchantStatus failed:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export async function reviewMerchantApplication(
  id: number,
  status: 'approved' | 'rejected',
  adminNote?: string
) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  // Get the application to find the userId
  const [app] = await db.select({ userId: merchantApplications.userId })
    .from(merchantApplications)
    .where(eq(merchantApplications.id, id))
    .limit(1);

  await db.update(merchantApplications)
    .set({ status, adminNote: adminNote ?? null })
    .where(eq(merchantApplications.id, id));

  // When approved, auto-create seller_deposits record so user appears in merchant list
  if (status === 'approved' && app?.userId) {
    await getOrCreateSellerDeposit(app.userId);
    // 檢查是否符合 VIP 三個條件
    await checkAndUpgradeToVip(app.userId).catch(() => {});
  }
}

/**
 * T1: 一鍵批核 3-in-1 onboarding 申請。
 * 執行順序刻意設計成「副作用易回滾／可重試」：
 *   ① 預先驗證所有資料（plan、tier、payment proof / reference）→ fail-fast，merchant 仍 pending
 *   ② 建立 subscription（pending）拿 insertId
 *   ③ approveSubscription 用 insertId（無 race condition）
 *   ④ topUpDeposit + 套用 commission rate
 *   ⑤ **最後**先 reviewMerchantApplication('approved') — 之前任何一步 fail，merchant 仍 pending，admin 可重試
 *
 * 唯一需要手動處理嘅邊界：步驟 ⑤ 之後（merchant 已批）但 future 步驟 fail；目前無 future 步驟，所以安全。
 * 如果 ④ 成功 ⑤ fail（極罕見），會喺 catch 入面詳細報錯，admin 可手動撤銷或重試。
 */
export async function approveOnboardingApplication(
  applicationId: number,
  adminId: number,
  adminNote?: string
): Promise<{ success: true; subscriptionApproved: boolean; depositToppedUp: boolean; depositAmount: number }> {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const [app] = await db.select().from(merchantApplications)
    .where(eq(merchantApplications.id, applicationId)).limit(1);
  if (!app) throw new Error('找不到商戶申請');
  if (app.status !== 'pending') throw new Error('此申請已審核');

  // ── ① 預先驗證所有 onboarding 資料（fail-fast，merchant 仍 pending）──
  const hasPlan = !!app.chosenPlanId && (app.chosenPeriod === 'monthly' || app.chosenPeriod === 'yearly');
  const hasTier = !!app.chosenDepositTierId;

  let chosenTier: { id: number; name: string; amount: any; commissionRate: any; maintenancePct: any; warningPct: any; productCommissionRate?: any } | null = null;
  if (hasTier) {
    const [t] = await db.select().from(depositTierPresets)
      .where(eq(depositTierPresets.id, app.chosenDepositTierId!)).limit(1);
    if (!t) throw new Error('找不到指定保證金套餐，請改用「只批商戶」按鈕後手動處理');
    chosenTier = t;
  }

  if (hasPlan) {
    const plan = await getSubscriptionPlanById(app.chosenPlanId!);
    if (!plan) throw new Error('找不到指定訂閱計劃，請改用「只批商戶」按鈕後手動處理');
  }

  let subscriptionApproved = false;
  let depositToppedUp = false;
  let depositAmount = 0;

  // ── ② + ③ 訂閱（建立 + 立即批核）──
  if (hasPlan) {
    const created = await createUserSubscription({
      userId: app.userId,
      planId: app.chosenPlanId!,
      billingCycle: app.chosenPeriod as 'monthly' | 'yearly',
      paymentMethod: 'merchant_onboarding',
      paymentReference: app.paymentReference ?? undefined,
      paymentProofUrl: app.paymentProofUrl ?? undefined,
    });
    if (!created.id) {
      throw new Error('訂閱建立失敗（無法取得 insertId），請改用「只批商戶」按鈕後手動處理');
    }
    await approveSubscription(created.id, adminId, `[商戶 onboarding] ${adminNote ?? ''}`.trim());
    subscriptionApproved = true;
  }

  // ── ④ 保證金入帳 + 套用 tier commission rate ──
  if (hasTier && chosenTier) {
    depositAmount = parseFloat(chosenTier.amount.toString());
    try {
      await topUpDeposit(
        app.userId,
        depositAmount,
        `商戶 onboarding 保證金套餐「${chosenTier.name}」(參考號: ${app.paymentReference ?? '-'})`,
        adminId
      );
      // 同時補插一行 approved topup record，等商戶後台「過往充值記錄」見到 onboarding 嗰筆
      try {
        await db.insert(depositTopUpRequests).values({
          userId: app.userId,
          tierId: chosenTier.id,
          amount: depositAmount.toFixed(2),
          referenceNo: (app.paymentReference ?? '').slice(0, 100),
          bank: 'merchant_onboarding',
          note: `商戶 onboarding 保證金套餐「${chosenTier.name}」`,
          receiptUrl: app.paymentProofUrl ?? null,
          status: 'approved',
          adminNote: adminNote ?? null,
          reviewedBy: adminId,
          reviewedAt: new Date(),
        });
      } catch (logErr) {
        console.warn('[Onboarding] 補插 depositTopUpRequests 紀錄失敗（保證金已入帳，可手動補）:', logErr);
      }
      // 套用 tier 嘅維持水平、預警門檻、佣金率（依 tier.amount × 各自 percentage）
      const tierAmt = depositAmount;
      const mPct = chosenTier.maintenancePct ? parseFloat(chosenTier.maintenancePct.toString()) : 80;
      const wPct = chosenTier.warningPct ? parseFloat(chosenTier.warningPct.toString()) : 60;
      const settings: { requiredDeposit?: number; warningDeposit?: number; commissionRate?: number; productCommissionRate?: number } = {
        requiredDeposit: Math.round((tierAmt * mPct) / 100 * 100) / 100,
        warningDeposit: Math.round((tierAmt * wPct) / 100 * 100) / 100,
      };
      if (chosenTier.commissionRate) {
        settings.commissionRate = parseFloat(chosenTier.commissionRate.toString());
      }
      if (chosenTier.productCommissionRate) {
        settings.productCommissionRate = parseFloat(chosenTier.productCommissionRate.toString());
      }
      await updateSellerDepositSettings(app.userId, settings);
      depositToppedUp = true;
    } catch (err) {
      const detail = subscriptionApproved
        ? `訂閱已開通但保證金入帳失敗：${(err as Error).message}\n請手動入帳後再「只批商戶」`
        : `保證金入帳失敗：${(err as Error).message}`;
      throw new Error(detail);
    }
  }

  // ── ⑤ 最後先批核商戶身份（之前任何一步 fail，admin 可安全重試）──
  try {
    await reviewMerchantApplication(applicationId, 'approved', adminNote);
  } catch (err) {
    throw new Error(
      `訂閱／保證金已開通，但商戶身份批核失敗：${(err as Error).message}\n請手動將申請改為 approved`
    );
  }

  return { success: true, subscriptionApproved, depositToppedUp, depositAmount };
}

// ─── Commission Auto-Deduction ────────────────────────────────────────────────

/**
 * Idempotent: deduct commission from the auction creator's deposit when auction ends.
 * Safe to call multiple times — skips if already deducted for this auction.
 */
export async function autoDeductCommissionOnAuctionEnd(auctionId: number): Promise<{ deducted: boolean; amount?: number; newBalance?: number; belowWarning?: boolean }> {
  const db = await getDb();
  if (!db) return { deducted: false };

  // Check if commission already deducted for this auction
  const existing = await db.select({ id: depositTransactions.id })
    .from(depositTransactions)
    .where(and(eq(depositTransactions.relatedAuctionId, auctionId), eq(depositTransactions.type, 'commission')))
    .limit(1);
  if (existing.length > 0) return { deducted: false }; // already done

  // Get auction details
  const [auction] = await db.select({
    id: auctions.id,
    createdBy: auctions.createdBy,
    currentPrice: auctions.currentPrice,
    highestBidderId: auctions.highestBidderId,
    status: auctions.status,
  }).from(auctions).where(eq(auctions.id, auctionId)).limit(1);

  if (!auction || !auction.highestBidderId || !auction.currentPrice) return { deducted: false };
  if (auction.status !== 'ended') return { deducted: false };

  const finalPrice = parseFloat(String(auction.currentPrice));
  if (finalPrice <= 0) return { deducted: false };

  // Guard: skip if highest bidder is the auction creator (self-bid testing)
  if (auction.highestBidderId === auction.createdBy) {
    console.log(`[Commission] Skipped auction #${auctionId}: highest bidder is the creator (self-bid)`);
    return { deducted: false };
  }

  // Guard: skip if auction has zero real bids (passed-in / 流拍)
  const bidCountRows = await db.select({ id: bids.id }).from(bids).where(eq(bids.auctionId, auctionId)).limit(1);
  if (bidCountRows.length === 0) {
    console.log(`[Commission] Skipped auction #${auctionId}: no bids recorded (流拍)`);
    return { deducted: false };
  }

  const deposit = await getOrCreateSellerDeposit(auction.createdBy);
  if (!deposit) return { deducted: false };

  const rate = parseFloat(deposit.commissionRate.toString());
  const commission = parseFloat((finalPrice * rate).toFixed(2));
  if (commission <= 0) return { deducted: false };

  const currentBalance = parseFloat(deposit.balance.toString());
  const newBalance = parseFloat((currentBalance - commission).toFixed(2));

  await db.update(sellerDeposits).set({ balance: newBalance.toFixed(2) }).where(eq(sellerDeposits.userId, auction.createdBy));
  await db.insert(depositTransactions).values({
    depositId: deposit.id,
    userId: auction.createdBy,
    type: 'commission',
    amount: (-commission).toFixed(2),
    balanceAfter: newBalance.toFixed(2),
    description: `拍賣 #${auctionId} 成交傭金 (成交價 $${finalPrice.toFixed(0)} × ${(rate * 100).toFixed(1)}%)`,
    relatedAuctionId: auctionId,
    createdBy: null,
  });

  const warningDeposit = parseFloat(deposit.warningDeposit?.toString() ?? '1000');
  const belowWarning = newBalance < warningDeposit;

  // If balance drops below requiredDeposit, disable listing
  const required = parseFloat(deposit.requiredDeposit.toString());
  if (newBalance < required) {
    await db.update(sellerDeposits).set({ isActive: 0 }).where(eq(sellerDeposits.userId, auction.createdBy));
    console.log(`[Deposit] Merchant ${auction.createdBy} balance $${newBalance} below required $${required} — listing disabled`);
  }

  console.log(`[Commission] Auction #${auctionId}: deducted $${commission} from merchant ${auction.createdBy}, balance $${currentBalance} → $${newBalance}${belowWarning ? ' ⚠️ below warning' : ''}`);
  return { deducted: true, amount: commission, newBalance, belowWarning };
}

/**
 * 團拍場次結束後：按 buyerCommissionRate 計算成交傭金，扣入商戶保證金。
 * 冪等：同一 roundId 只扣一次（以 relatedGroupAuctionRoundId 去重）。
 */
export async function autoDeductGroupAuctionCommission(
  roundId: number
): Promise<{ deducted: boolean; totalCommission?: number }> {
  const db = await getDb();
  if (!db) return { deducted: false };

  // 冪等：已扣過就跳過
  const existing = await db
    .select({ id: depositTransactions.id })
    .from(depositTransactions)
    .where(
      and(
        eq(depositTransactions.relatedGroupAuctionRoundId, roundId),
        eq(depositTransactions.type, 'commission')
      )
    )
    .limit(1);
  if (existing.length > 0) return { deducted: false };

  // 取場次資料
  const [round] = await db
    .select({
      id: groupAuctionRounds.id,
      merchantUserId: groupAuctionRounds.merchantUserId,
      title: groupAuctionRounds.title,
      periodNumber: groupAuctionRounds.periodNumber,
      status: groupAuctionRounds.status,
      buyerCommissionRate: groupAuctionRounds.buyerCommissionRate,
    })
    .from(groupAuctionRounds)
    .where(eq(groupAuctionRounds.id, roundId))
    .limit(1);

  if (!round || round.status !== 'ended') return { deducted: false };

  // 取商戶保證金以獲得平台傭金率
  const deposit = await getOrCreateSellerDeposit(round.merchantUserId);
  if (!deposit) return { deducted: false };

  const rate = parseFloat(String(deposit.commissionRate));
  if (rate <= 0) return { deducted: false };

  // 取所有成交商品
  const soldItems = await db
    .select({ id: groupAuctionItems.id, finalPrice: groupAuctionItems.finalPrice })
    .from(groupAuctionItems)
    .where(
      and(
        eq(groupAuctionItems.roundId, roundId),
        eq(groupAuctionItems.status, 'sold')
      )
    );

  const itemsWithPrice = soldItems.filter(i => i.finalPrice && i.finalPrice > 0);
  if (itemsWithPrice.length === 0) return { deducted: false };

  const totalSales = itemsWithPrice.reduce((s, i) => s + (i.finalPrice ?? 0), 0);
  const totalCommission = parseFloat((totalSales * rate).toFixed(2));
  if (totalCommission <= 0) return { deducted: false };

  const currentBalance = parseFloat(deposit.balance.toString());
  const newBalance = parseFloat((currentBalance - totalCommission).toFixed(2));

  const periodLabel = round.periodNumber ? `第${round.periodNumber}期 ` : '';
  const desc = `平台傭金 — 團拍「${round.title}」${periodLabel}（${itemsWithPrice.length}件成交，合計 $${totalSales.toLocaleString()} × ${(rate * 100).toFixed(1)}%）`;

  await db.update(sellerDeposits)
    .set({ balance: newBalance.toFixed(2) })
    .where(eq(sellerDeposits.userId, round.merchantUserId));

  await db.insert(depositTransactions).values({
    depositId: deposit.id,
    userId: round.merchantUserId,
    type: 'commission',
    amount: (-totalCommission).toFixed(2),
    balanceAfter: newBalance.toFixed(2),
    description: desc,
    relatedAuctionId: null,
    relatedGroupAuctionRoundId: roundId,
    createdBy: null,
  });

  const required = parseFloat(deposit.requiredDeposit.toString());
  if (newBalance < required) {
    await db.update(sellerDeposits)
      .set({ isActive: 0 })
      .where(eq(sellerDeposits.userId, round.merchantUserId));
    console.log(`[GroupCommission] Merchant ${round.merchantUserId} balance $${newBalance} below required $${required} — listing disabled`);
  }

  console.log(`[GroupCommission] Round #${roundId}: deducted $${totalCommission} (${itemsWithPrice.length} items) from merchant ${round.merchantUserId}, balance $${currentBalance} → $${newBalance}`);
  return { deducted: true, totalCommission };
}

// ─── Deposit Tier Change (商戶轉保證金套餐) ───────────────────────────────────

/**
 * Apply a tier's settings to a seller deposit.
 * Updates: requiredDeposit, warningDeposit, commissionRate, productCommissionRate, currentTierId
 */
async function applyTierToSellerDeposit(userId: number, tier: { id: number; amount: string | number; maintenancePct?: string | number; warningPct?: string | number; commissionRate?: string | number; productCommissionRate?: string | number; }) {
  const tierAmt = parseFloat(String(tier.amount));
  const mPct = parseFloat(String(tier.maintenancePct ?? 80));
  const wPct = parseFloat(String(tier.warningPct ?? 60));
  const settings: { requiredDeposit?: number; warningDeposit?: number; commissionRate?: number; productCommissionRate?: number } = {};
  if (tierAmt > 0) {
    settings.requiredDeposit = Math.round((tierAmt * mPct) / 100 * 100) / 100;
    settings.warningDeposit = Math.round((tierAmt * wPct) / 100 * 100) / 100;
  }
  if (tier.commissionRate != null) settings.commissionRate = parseFloat(String(tier.commissionRate));
  if (tier.productCommissionRate != null) settings.productCommissionRate = parseFloat(String(tier.productCommissionRate));
  await updateSellerDepositSettings(userId, settings);
  const db = await getDb();
  if (db) {
    await db.update(sellerDeposits).set({ currentTierId: tier.id }).where(eq(sellerDeposits.userId, userId));
  }
}

/**
 * Compute diff amount needed for a merchant to switch to a given tier.
 * Positive = needs to top up that much (admin approval required).
 * Zero or negative = can switch immediately (no payment).
 */
export async function computeTierSwitchDiff(userId: number, toTierId: number): Promise<{
  ok: boolean;
  error?: string;
  diffAmount: number;
  fromTierId: number | null;
  fromTierName: string | null;
  toTier: { id: number; name: string; amount: number; commissionRate: number; productCommissionRate: number } | null;
  currentBalance: number;
  newRequiredDeposit: number;
}> {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return { ok: false, error: 'DB unavailable', diffAmount: 0, fromTierId: null, fromTierName: null, toTier: null, currentBalance: 0, newRequiredDeposit: 0 };

  const deposit = await getOrCreateSellerDeposit(userId);
  if (!deposit) return { ok: false, error: '保證金記錄不存在', diffAmount: 0, fromTierId: null, fromTierName: null, toTier: null, currentBalance: 0, newRequiredDeposit: 0 };

  const tiers = await listDepositTierPresets(false);
  const toTier = tiers.find(t => t.id === toTierId);
  if (!toTier) return { ok: false, error: '目標套餐不存在', diffAmount: 0, fromTierId: null, fromTierName: null, toTier: null, currentBalance: 0, newRequiredDeposit: 0 };

  const fromTierId = (deposit as { currentTierId?: number | null }).currentTierId ?? null;
  const fromTier = fromTierId ? tiers.find(t => t.id === fromTierId) : null;

  const currentBalance = parseFloat(deposit.balance.toString());
  const tierAmt = parseFloat(toTier.amount.toString());
  const mPct = parseFloat(String((toTier as any).maintenancePct ?? 80));
  const newRequired = Math.round((tierAmt * mPct) / 100 * 100) / 100;
  // 須補金額 = 新套餐要求金額 - 目前 balance（負或零代表已夠）
  const diffAmount = Math.max(0, parseFloat((tierAmt - currentBalance).toFixed(2)));

  return {
    ok: true,
    diffAmount,
    fromTierId,
    fromTierName: fromTier?.name ?? null,
    toTier: {
      id: toTier.id,
      name: toTier.name,
      amount: tierAmt,
      commissionRate: parseFloat(toTier.commissionRate.toString()),
      productCommissionRate: parseFloat(String((toTier as any).productCommissionRate ?? toTier.commissionRate)),
    },
    currentBalance,
    newRequiredDeposit: newRequired,
  };
}

/**
 * Merchant: request a tier switch. If diffAmount > 0, creates a pending request requiring admin approval + receipt.
 * If diffAmount <= 0 (balance already sufficient), applies the new tier immediately.
 */
export async function requestTierChange(userId: number, data: {
  toTierId: number;
  paymentMethod?: string;
  paymentReference?: string;
  receiptUrl?: string;
  note?: string;
}): Promise<{ applied: boolean; requestId?: number; diffAmount: number; message: string }> {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  // 檢查現存 pending 申請
  const existing = await db.select({ id: depositTierChangeRequests.id })
    .from(depositTierChangeRequests)
    .where(and(eq(depositTierChangeRequests.userId, userId), eq(depositTierChangeRequests.status, 'pending')))
    .limit(1);
  if (existing.length > 0) {
    throw new Error('已有待審核轉套餐申請，請先取消或等待批核');
  }

  const calc = await computeTierSwitchDiff(userId, data.toTierId);
  if (!calc.ok || !calc.toTier) throw new Error(calc.error ?? '計算失敗');

  // 即時應用（無需補錢）
  if (calc.diffAmount <= 0) {
    const tiers = await listDepositTierPresets(false);
    const toTier = tiers.find(t => t.id === data.toTierId);
    if (!toTier) throw new Error('目標套餐不存在');
    await applyTierToSellerDeposit(userId, toTier as any);
    console.log(`[TierChange] User ${userId} immediately switched to tier "${toTier.name}" (no payment needed, balance ${calc.currentBalance})`);
    return { applied: true, diffAmount: 0, message: `已即時轉至「${toTier.name}」套餐，新傭金率即時生效。` };
  }

  // 須補錢 → 建立 pending 申請（必須有收據）
  if (!data.receiptUrl) {
    throw new Error('需要補充保證金，請上載付款收據');
  }
  if (!data.paymentReference || data.paymentReference.trim() === '') {
    throw new Error('請填寫付款參考號');
  }

  const [result] = await db.insert(depositTierChangeRequests).values({
    userId,
    fromTierId: calc.fromTierId,
    toTierId: data.toTierId,
    diffAmount: calc.diffAmount.toFixed(2),
    paymentMethod: data.paymentMethod?.trim() || null,
    paymentReference: data.paymentReference.trim(),
    receiptUrl: data.receiptUrl.trim(),
    note: data.note?.trim() || null,
    status: 'pending',
  });
  const requestId = (result as { insertId?: number })?.insertId ?? 0;
  console.log(`[TierChange] User ${userId} submitted request #${requestId}: tier ${calc.fromTierId} → ${data.toTierId}, diff $${calc.diffAmount}`);
  return {
    applied: false,
    requestId,
    diffAmount: calc.diffAmount,
    message: `已提交申請（補 HK$${calc.diffAmount.toLocaleString()}），管理員確認收款後將自動轉套餐。`,
  };
}

export async function listMyTierChangeRequests(userId: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];
  return db.select().from(depositTierChangeRequests)
    .where(eq(depositTierChangeRequests.userId, userId))
    .orderBy(desc(depositTierChangeRequests.createdAt))
    .limit(20);
}

export async function listAllTierChangeRequests() {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: depositTierChangeRequests.id,
      userId: depositTierChangeRequests.userId,
      fromTierId: depositTierChangeRequests.fromTierId,
      toTierId: depositTierChangeRequests.toTierId,
      diffAmount: depositTierChangeRequests.diffAmount,
      paymentMethod: depositTierChangeRequests.paymentMethod,
      paymentReference: depositTierChangeRequests.paymentReference,
      receiptUrl: depositTierChangeRequests.receiptUrl,
      note: depositTierChangeRequests.note,
      status: depositTierChangeRequests.status,
      adminNote: depositTierChangeRequests.adminNote,
      reviewedBy: depositTierChangeRequests.reviewedBy,
      reviewedAt: depositTierChangeRequests.reviewedAt,
      createdAt: depositTierChangeRequests.createdAt,
      userName: users.name,
      userPhone: users.phone,
      fromTierName: sql<string | null>`(SELECT name FROM depositTierPresets WHERE id = ${depositTierChangeRequests.fromTierId})`,
      toTierName: sql<string | null>`(SELECT name FROM depositTierPresets WHERE id = ${depositTierChangeRequests.toTierId})`,
      merchantName: sql<string | null>`(SELECT merchantName FROM merchantApplications WHERE userId = ${depositTierChangeRequests.userId} AND status = 'approved' ORDER BY createdAt DESC LIMIT 1)`,
    })
    .from(depositTierChangeRequests)
    .leftJoin(users, eq(depositTierChangeRequests.userId, users.id))
    .orderBy(desc(depositTierChangeRequests.createdAt))
    .limit(200);
  return rows;
}

export async function reviewTierChangeRequest(
  id: number,
  status: 'approved' | 'rejected',
  adminNote: string | undefined,
  adminId: number,
) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const [req] = await db.select().from(depositTierChangeRequests)
    .where(eq(depositTierChangeRequests.id, id)).limit(1);
  if (!req) throw new Error('找不到申請');
  if (req.status !== 'pending') throw new Error('此申請已審核');

  await db.update(depositTierChangeRequests).set({
    status,
    adminNote: adminNote ?? null,
    reviewedBy: adminId,
    reviewedAt: new Date(),
  }).where(eq(depositTierChangeRequests.id, id));

  if (status === 'approved') {
    const diff = parseFloat(req.diffAmount.toString());
    if (diff > 0) {
      await topUpDeposit(req.userId, diff, `轉保證金套餐補差 (參考號: ${req.paymentReference ?? '—'})`, adminId);
    }
    const tiers = await listDepositTierPresets(false);
    const toTier = tiers.find(t => t.id === req.toTierId);
    if (toTier) {
      await applyTierToSellerDeposit(req.userId, toTier as any);
      console.log(`[TierChange] Approved request #${id}: user ${req.userId} → tier "${toTier.name}", diff $${diff}`);
    }
  } else {
    console.log(`[TierChange] Rejected request #${id}`);
  }
}

// ─── Listing Quota ────────────────────────────────────────────────────────────

/**
 * Get the active subscription's quota info for a merchant.
 * Returns null if no active quota-based subscription.
 */
export async function getListingQuotaInfo(userId: number): Promise<{
  subscriptionId: number;
  planName: string;
  maxListings: number;
  remainingQuota: number;
  unlimited: boolean;
  endDate: Date | null;
} | null> {
  const db = await getDb();
  if (!db) return null;
  // Auto-flip overdue subscriptions to 'expired' before reading.
  await expireOverdueSubscriptions();
  try {
    const [row] = await db.select({
      id: userSubscriptions.id,
      planName: subscriptionPlans.name,
      maxListings: subscriptionPlans.maxListings,
      periodMaxListings: userSubscriptions.periodMaxListings,
      remainingQuota: userSubscriptions.remainingQuota,
      endDate: userSubscriptions.endDate,
    })
      .from(userSubscriptions)
      .leftJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
      .where(and(
        eq(userSubscriptions.userId, userId),
        eq(userSubscriptions.status, 'active'),
        // 排除「未到生效日」嘅 future-start renewal row（避免續期搶 parent quota）
        lte(userSubscriptions.startDate, new Date())
      ))
      .orderBy(desc(userSubscriptions.createdAt))
      .limit(1);
    if (!row) return null;
    const planMax = row.maxListings ?? 0;
    // periodMaxListings 記錄本期實際總限額（含 carry-over）；如未 set（legacy）就 fall back 去 plan.maxListings
    const periodMax = row.periodMaxListings && row.periodMaxListings > 0 ? row.periodMaxListings : planMax;
    // If remainingQuota is null (legacy records before fix), treat as full quota
    const remaining = row.remainingQuota !== null && row.remainingQuota !== undefined
      ? row.remainingQuota
      : periodMax;
    return {
      subscriptionId: row.id,
      planName: row.planName ?? '',
      maxListings: periodMax,
      remainingQuota: remaining,
      unlimited: planMax === 0,
      endDate: row.endDate ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Deduct 1 listing quota from the merchant's active subscription.
 * Returns false if no quota available (subscription expired or quota exhausted).
 */
export async function deductListingQuota(userId: number): Promise<{ success: boolean; remaining?: number; unlimited?: boolean; reason?: string }> {
  const db = await getDb();
  if (!db) return { success: false, reason: '資料庫不可用' };
  const info = await getListingQuotaInfo(userId);
  if (!info) return { success: false, reason: '您的月費計劃已過期或尚未訂閱，請先續訂後才可發佈拍賣' };
  if (info.unlimited) return { success: true, unlimited: true }; // maxListings = 0 = unlimited

  if (info.remainingQuota <= 0) {
    return { success: false, reason: `發佈次數已用盡（訂閱方案：${info.planName}）` };
  }
  const newRemaining = info.remainingQuota - 1;
  await db.update(userSubscriptions)
    .set({ remainingQuota: newRemaining })
    .where(eq(userSubscriptions.id, info.subscriptionId));
  return { success: true, remaining: newRemaining };
}

/**
 * Atomically deduct N listing quotas in a single SQL UPDATE (avoids race condition in batch publish).
 * Uses remainingQuota = remainingQuota - count at the DB level so parallel calls don't clobber each other.
 */
export async function deductListingQuotaBulk(userId: number, count: number): Promise<{ success: boolean; remaining?: number; unlimited?: boolean; reason?: string }> {
  if (count <= 0) return { success: true, remaining: undefined };
  const db = await getDb();
  if (!db) return { success: false, reason: '資料庫不可用' };
  const info = await getListingQuotaInfo(userId);
  if (!info) return { success: false, reason: '您的月費計劃已過期或尚未訂閱，請先續訂' };
  if (info.unlimited) return { success: true, unlimited: true };
  if (info.remainingQuota < count) {
    return { success: false, reason: `發佈次數不足（剩餘 ${info.remainingQuota}，需要 ${count}）` };
  }
  // Single atomic UPDATE using Drizzle ORM (handles table/column naming automatically)
  // remainingQuota = remainingQuota - count, only if remainingQuota >= count
  await db.update(userSubscriptions)
    .set({ remainingQuota: sql`${userSubscriptions.remainingQuota} - ${count}` })
    .where(and(eq(userSubscriptions.id, info.subscriptionId), gte(userSubscriptions.remainingQuota, count)));
  const newRemaining = info.remainingQuota - count;
  return { success: true, remaining: newRemaining };
}

/**
 * Admin: 直接修改某用戶當前 active 訂閱嘅到期日 (endDate)。
 * - 若新 endDate 喺未來：保持/設回 status='active'
 * - 若新 endDate <= NOW()：自動標記為 'expired'
 * - 若用戶冇 active 訂閱（包括最近 expired 嘅），會搵最新一張嚟改；冇任何訂閱記錄則回傳 success:false
 */
export async function adminUpdateSubscriptionEndDate(
  userId: number,
  endDate: Date
): Promise<{ success: boolean; subscriptionId?: number; status?: string; reason?: string }> {
  await ensureSubscriptionTables();
  const db = await getDb();
  if (!db) return { success: false, reason: '資料庫不可用' };
  try {
    // 優先搵 active，如果冇就搵最近一張（避免管理員想延長已過期嘅訂閱無從入手）
    const [active] = await db.select({ id: userSubscriptions.id })
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.createdAt))
      .limit(1);
    let targetId = active?.id;
    if (!targetId) {
      const [latest] = await db.select({ id: userSubscriptions.id })
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, userId))
        .orderBy(desc(userSubscriptions.createdAt))
        .limit(1);
      targetId = latest?.id;
    }
    if (!targetId) return { success: false, reason: '此用戶無任何訂閱記錄' };

    const now = new Date();
    const newStatus: 'active' | 'expired' = endDate.getTime() > now.getTime() ? 'active' : 'expired';
    await db.update(userSubscriptions)
      .set({ endDate, status: newStatus })
      .where(eq(userSubscriptions.id, targetId));
    return { success: true, subscriptionId: targetId, status: newStatus };
  } catch (error) {
    console.error('[Database] Failed to admin update subscription endDate:', error);
    return { success: false, reason: '更新到期日失敗' };
  }
}

export async function adminSetSubscriptionQuota(subscriptionId: number, remainingQuota: number): Promise<{ success: boolean }> {
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  await db.update(userSubscriptions)
    .set({ remainingQuota })
    .where(eq(userSubscriptions.id, subscriptionId));
  return { success: true };
}

export async function adminSetSubscriptionEndDate(
  subscriptionId: number,
  endDate: Date
): Promise<{ success: boolean; status: 'active' | 'expired' }> {
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  const now = new Date();
  const newStatus: 'active' | 'expired' = endDate.getTime() > now.getTime() ? 'active' : 'expired';
  await db.update(userSubscriptions)
    .set({ endDate, status: newStatus })
    .where(eq(userSubscriptions.id, subscriptionId));
  return { success: true, status: newStatus };
}

// ─── Commission Refund Requests ───────────────────────────────────────────────

export async function createRefundRequest(data: {
  auctionId: number;
  userId: number;
  commissionAmount: number;
  reason: 'buyer_missing' | 'buyer_refused' | 'mutual_cancel' | 'other';
  reasonDetail?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  // Check: only one pending/approved request per auction per user
  const existing = await db.select({ id: commissionRefundRequests.id })
    .from(commissionRefundRequests)
    .where(and(eq(commissionRefundRequests.auctionId, data.auctionId), eq(commissionRefundRequests.userId, data.userId)))
    .limit(1);
  if (existing.length > 0) throw new Error('此拍賣已提交過退傭申請');

  const [result] = await db.insert(commissionRefundRequests).values({
    auctionId: data.auctionId,
    userId: data.userId,
    commissionAmount: data.commissionAmount.toFixed(2),
    reason: data.reason,
    reasonDetail: data.reasonDetail ?? null,
    status: 'pending',
  });
  return result;
}

export async function getMyRefundRequests(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: commissionRefundRequests.id,
    auctionId: commissionRefundRequests.auctionId,
    commissionAmount: commissionRefundRequests.commissionAmount,
    reason: commissionRefundRequests.reason,
    reasonDetail: commissionRefundRequests.reasonDetail,
    status: commissionRefundRequests.status,
    adminNote: commissionRefundRequests.adminNote,
    reviewedAt: commissionRefundRequests.reviewedAt,
    createdAt: commissionRefundRequests.createdAt,
    auctionTitle: sql<string | null>`(SELECT title FROM auctions WHERE id = ${commissionRefundRequests.auctionId})`,
  })
    .from(commissionRefundRequests)
    .where(eq(commissionRefundRequests.userId, userId))
    .orderBy(desc(commissionRefundRequests.createdAt));
}

export async function getAllRefundRequests() {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: commissionRefundRequests.id,
    auctionId: commissionRefundRequests.auctionId,
    userId: commissionRefundRequests.userId,
    commissionAmount: commissionRefundRequests.commissionAmount,
    reason: commissionRefundRequests.reason,
    reasonDetail: commissionRefundRequests.reasonDetail,
    status: commissionRefundRequests.status,
    adminNote: commissionRefundRequests.adminNote,
    reviewedAt: commissionRefundRequests.reviewedAt,
    createdAt: commissionRefundRequests.createdAt,
    merchantName: sql<string | null>`(SELECT name FROM users WHERE id = ${commissionRefundRequests.userId})`,
    auctionTitle: sql<string | null>`(SELECT title FROM auctions WHERE id = ${commissionRefundRequests.auctionId})`,
  })
    .from(commissionRefundRequests)
    .orderBy(desc(commissionRefundRequests.createdAt));
}

export async function reviewRefundRequest(
  id: number,
  status: 'approved' | 'rejected',
  adminNote: string | undefined,
  adminId: number
) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const [req] = await db.select().from(commissionRefundRequests)
    .where(eq(commissionRefundRequests.id, id)).limit(1);
  if (!req) throw new Error('找不到申請');
  if (req.status !== 'pending') throw new Error('此申請已審核');

  await db.update(commissionRefundRequests).set({
    status,
    adminNote: adminNote ?? null,
    reviewedBy: adminId,
    reviewedAt: new Date(),
  }).where(eq(commissionRefundRequests.id, id));

  // If approved: refund the commission back to merchant's deposit
  if (status === 'approved') {
    const amount = parseFloat(req.commissionAmount.toString());
    await refundCommission(req.userId, amount, req.auctionId, `退傭申請 #${id} 已批准`, adminId);
  }
}

// ─── Deposit Top-Up Requests ──────────────────────────────────────────────────

export async function createDepositTopUpRequest(data: {
  userId: number;
  tierId?: number;
  amount: number;
  referenceNo?: string;
  bank?: string;
  note?: string;
  receiptUrl?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const [result] = await db.insert(depositTopUpRequests).values({
    userId: data.userId,
    tierId: data.tierId ?? null,
    amount: data.amount.toFixed(2),
    referenceNo: data.referenceNo?.trim() || '',
    bank: data.bank?.trim() || null,
    note: data.note?.trim() || null,
    receiptUrl: data.receiptUrl?.trim() || null,
    status: 'pending',
  });
  return { id: (result as { insertId?: number })?.insertId ?? 0 };
}

export async function getMyDepositTopUpRequests(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(depositTopUpRequests)
    .where(eq(depositTopUpRequests.userId, userId))
    .orderBy(desc(depositTopUpRequests.createdAt))
    .limit(20);
}

export async function getAllDepositTopUpRequests() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: depositTopUpRequests.id,
      userId: depositTopUpRequests.userId,
      amount: depositTopUpRequests.amount,
      referenceNo: depositTopUpRequests.referenceNo,
      bank: depositTopUpRequests.bank,
      note: depositTopUpRequests.note,
      receiptUrl: depositTopUpRequests.receiptUrl,
      status: depositTopUpRequests.status,
      adminNote: depositTopUpRequests.adminNote,
      reviewedBy: depositTopUpRequests.reviewedBy,
      reviewedAt: depositTopUpRequests.reviewedAt,
      createdAt: depositTopUpRequests.createdAt,
      tierId: depositTopUpRequests.tierId,
      tierName: sql<string | null>`(SELECT name FROM depositTierPresets WHERE id = ${depositTopUpRequests.tierId})`,
      userName: users.name,
      userPhone: users.phone,
      merchantName: sql<string | null>`(SELECT merchantName FROM merchantApplications WHERE userId = ${depositTopUpRequests.userId} AND status = 'approved' ORDER BY createdAt DESC LIMIT 1)`,
    })
    .from(depositTopUpRequests)
    .leftJoin(users, eq(depositTopUpRequests.userId, users.id))
    .orderBy(desc(depositTopUpRequests.createdAt))
    .limit(200);
  return rows;
}

export async function reviewDepositTopUpRequest(
  id: number,
  status: 'approved' | 'rejected',
  adminNote: string | undefined,
  adminId: number
) {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const [req] = await db.select().from(depositTopUpRequests)
    .where(eq(depositTopUpRequests.id, id)).limit(1);
  if (!req) throw new Error('找不到申請');
  if (req.status !== 'pending') throw new Error('此申請已審核');

  await db.update(depositTopUpRequests).set({
    status,
    adminNote: adminNote ?? null,
    reviewedBy: adminId,
    reviewedAt: new Date(),
  }).where(eq(depositTopUpRequests.id, id));

  // If approved: top up the merchant's deposit and apply tier commission rate
  if (status === 'approved') {
    const amount = parseFloat(req.amount.toString());
    await topUpDeposit(req.userId, amount, `商戶自助申請充值 (參考號: ${req.referenceNo})`, adminId);

    // Auto-apply tier 設定（維持水平 / 預警門檻 / 佣金率）if the request was linked to a tier
    if (req.tierId) {
      try {
        const [tier] = await db.select().from(depositTierPresets)
          .where(eq(depositTierPresets.id, req.tierId)).limit(1);
        if (tier) {
          const tierAmt = tier.amount ? parseFloat(tier.amount.toString()) : 0;
          const mPct = (tier as any).maintenancePct ? parseFloat(String((tier as any).maintenancePct)) : 80;
          const wPct = (tier as any).warningPct ? parseFloat(String((tier as any).warningPct)) : 60;
          const settings: { requiredDeposit?: number; warningDeposit?: number; commissionRate?: number; productCommissionRate?: number } = {};
          if (tierAmt > 0) {
            settings.requiredDeposit = Math.round((tierAmt * mPct) / 100 * 100) / 100;
            settings.warningDeposit = Math.round((tierAmt * wPct) / 100 * 100) / 100;
          }
          if (tier.commissionRate) settings.commissionRate = parseFloat(tier.commissionRate.toString());
          if ((tier as any).productCommissionRate) settings.productCommissionRate = parseFloat(String((tier as any).productCommissionRate));
          await updateSellerDepositSettings(req.userId, settings);
          console.log(`[Deposit] Applied tier "${tier.name}" → required=${settings.requiredDeposit}, warning=${settings.warningDeposit}, commission=${settings.commissionRate} to user ${req.userId}`);
        }
      } catch (err) {
        console.error('[Deposit] Failed to apply tier settings:', err);
      }
    }

    // 保證金充值批准後，額外檢查是否符合 VIP 三個條件
    await checkAndUpgradeToVip(req.userId).catch(() => {});
  }
}

// ─── Deposit Tier Presets ─────────────────────────────────────────────────────

export async function listDepositTierPresets(onlyActive = false) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) return [];
  try {
    const rows = await db
      .select()
      .from(depositTierPresets)
      .where(onlyActive ? eq(depositTierPresets.isActive, 1) : undefined)
      .orderBy(asc(depositTierPresets.sortOrder), asc(depositTierPresets.id));
    return rows;
  } catch (error) {
    console.error('[Database] Failed to list deposit tier presets:', error);
    return [];
  }
}

export async function upsertDepositTierPreset(data: {
  id?: number;
  name: string;
  amount: number;
  maintenancePct: number;
  warningPct: number;
  commissionRate?: number;
  productCommissionRate?: number;
  description?: string | null;
  isActive?: number;
  sortOrder?: number;
}) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const payload = {
    name: data.name,
    amount: data.amount.toFixed(2),
    maintenancePct: data.maintenancePct.toFixed(2),
    warningPct: data.warningPct.toFixed(2),
    commissionRate: (data.commissionRate ?? 0.05).toFixed(4),
    productCommissionRate: (data.productCommissionRate ?? data.commissionRate ?? 0.05).toFixed(4),
    description: data.description ?? null,
    isActive: data.isActive ?? 1,
    sortOrder: data.sortOrder ?? 0,
  };
  if (data.id) {
    await db.update(depositTierPresets).set(payload).where(eq(depositTierPresets.id, data.id));
    return data.id;
  } else {
    const [result] = await db.insert(depositTierPresets).values(payload);
    return (result as any).insertId as number;
  }
}

export async function deleteDepositTierPreset(id: number) {
  await ensureDepositTables();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.delete(depositTierPresets).where(eq(depositTierPresets.id, id));
}

// ─── Merchant Products ────────────────────────────────────────────────────────

let _merchantProductsTableChecked = false;
async function ensureMerchantProductsTable() {
  if (_merchantProductsTableChecked) return;
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS merchantProducts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchantId INT NOT NULL,
      merchantName VARCHAR(100) NOT NULL,
      merchantIcon VARCHAR(500),
      whatsapp VARCHAR(30),
      title VARCHAR(200) NOT NULL,
      description TEXT,
      price DECIMAL(10,2) NOT NULL,
      currency VARCHAR(10) NOT NULL DEFAULT 'HKD',
      category VARCHAR(500),
      images TEXT,
      stock INT NOT NULL DEFAULT 1,
      status ENUM('active','sold','hidden') NOT NULL DEFAULT 'active',
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  // 升級現有 category 欄位至 VARCHAR(500)（原本 VARCHAR(50) 在多分類時會截斷）
  try {
    await db.execute(sql`ALTER TABLE merchantProducts MODIFY COLUMN category VARCHAR(500)`);
  } catch {}
  try {
    await db.execute(sql`ALTER TABLE merchantProducts ADD COLUMN videoUrl VARCHAR(500)`);
  } catch {}
  _merchantProductsTableChecked = true;
}

export async function listMerchantProducts(opts: { merchantId?: number; category?: string; status?: string } = {}): Promise<MerchantProduct[]> {
  await ensureMerchantProductsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const conditions: any[] = [];
  if (opts.merchantId) conditions.push(eq(merchantProducts.merchantId, opts.merchantId));
  if (opts.category) conditions.push(eq(merchantProducts.category, opts.category));
  if (opts.status === 'active_and_sold') {
    conditions.push(or(eq(merchantProducts.status, 'active'), eq(merchantProducts.status, 'sold'))!);
  } else if (opts.status && opts.status !== 'all') {
    conditions.push(eq(merchantProducts.status, opts.status as any));
  } else if (!opts.status) {
    conditions.push(eq(merchantProducts.status, 'active'));
  }
  const rows = await db.select().from(merchantProducts)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(merchantProducts.createdAt));
  return rows as MerchantProduct[];
}

export async function getMerchantProduct(id: number): Promise<MerchantProduct | null> {
  await ensureMerchantProductsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.select().from(merchantProducts).where(eq(merchantProducts.id, id));
  return (rows[0] as MerchantProduct) ?? null;
}

export async function createMerchantProduct(data: {
  merchantId: number; merchantName: string; merchantIcon?: string; whatsapp?: string;
  title: string; description?: string; price: number; currency?: string;
  category?: string; images?: string; videoUrl?: string | null; stock?: number;
  allowOffers?: number; privateNote?: string | null;
}): Promise<number> {
  await ensureMerchantProductsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const [result] = await db.insert(merchantProducts).values({
    merchantId: data.merchantId,
    merchantName: data.merchantName,
    merchantIcon: data.merchantIcon ?? null,
    whatsapp: data.whatsapp ?? null,
    title: data.title,
    description: data.description ?? null,
    price: data.price.toFixed(2) as any,
    currency: data.currency ?? 'HKD',
    category: data.category ?? null,
    images: data.images ?? null,
    videoUrl: data.videoUrl ?? null,
    stock: data.stock ?? 1,
    status: 'active',
  });
  const id = (result as any).insertId as number;
  // allowOffers / privateNote (raw SQL since columns added via bootstrap)
  if (typeof data.allowOffers === 'number') {
    try { await db.execute(sql`UPDATE merchantProducts SET allowOffers = ${data.allowOffers} WHERE id = ${id}`); } catch {}
  }
  if (data.privateNote !== undefined) {
    try { await db.execute(sql`UPDATE merchantProducts SET privateNote = ${data.privateNote ?? null} WHERE id = ${id}`); } catch {}
  }
  // Fire-and-forget: 通知 FB 抓 OG cache
  try { pingProductOg(id); } catch {}
  return id;
}

export async function updateMerchantProduct(id: number, merchantId: number, data: Partial<{
  title: string; description: string; price: number; currency: string;
  category: string; images: string; videoUrl: string | null; stock: number; status: string;
  allowOffers: number; privateNote: string | null;
}>): Promise<void> {
  await ensureMerchantProductsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const payload: any = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.description !== undefined) payload.description = data.description;
  if (data.price !== undefined) payload.price = data.price.toFixed(2);
  if (data.currency !== undefined) payload.currency = data.currency;
  if (data.category !== undefined) payload.category = data.category;
  if (data.images !== undefined) payload.images = data.images;
  if (data.videoUrl !== undefined) payload.videoUrl = data.videoUrl;
  if (data.stock !== undefined) payload.stock = data.stock;
  if (data.status !== undefined) payload.status = data.status;
  await db.update(merchantProducts).set(payload)
    .where(and(eq(merchantProducts.id, id), eq(merchantProducts.merchantId, merchantId)));
  if (typeof data.allowOffers === 'number') {
    try { await db.execute(sql`UPDATE merchantProducts SET allowOffers = ${data.allowOffers} WHERE id = ${id} AND merchantId = ${merchantId}`); } catch {}
  }
  if (data.privateNote !== undefined) {
    try { await db.execute(sql`UPDATE merchantProducts SET privateNote = ${data.privateNote ?? null} WHERE id = ${id} AND merchantId = ${merchantId}`); } catch {}
  }
  // 商品售出或下架時，自動處理主打刊登（queued 退費，active 過期+提升排隊）
  if (data.status === 'sold' || data.status === 'hidden') {
    await autoExpireFeaturedForProduct(id);
  }
  // Fire-and-forget: 通知 FB 重新抓 OG cache（改價/改圖/改標題後）
  try { pingProductOg(id); } catch {}
}

export async function deleteMerchantProduct(id: number, merchantId: number): Promise<void> {
  await ensureMerchantProductsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  // 刪除前先處理主打刊登（queued 退費，active 過期+提升排隊）
  await autoExpireFeaturedForProduct(id);
  await db.delete(merchantProducts)
    .where(and(eq(merchantProducts.id, id), eq(merchantProducts.merchantId, merchantId)));
}

export async function listApprovedMerchants(): Promise<Array<{
  userId: number; merchantName: string; selfIntro: string; merchantIcon: string | null; whatsapp: string; facebook: string | null; categories: string | null; listingLayout: string;
}>> {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  // Step 1: fetch approved merchants reliably via Drizzle
  const merchants = await db.select({
    userId: merchantApplications.userId,
    merchantName: merchantApplications.merchantName,
    selfIntro: merchantApplications.selfIntro,
    merchantIcon: merchantApplications.merchantIcon,
    whatsapp: merchantApplications.whatsapp,
    facebook: merchantApplications.facebook,
    categories: merchantApplications.categories,
  }).from(merchantApplications).where(eq(merchantApplications.status, 'approved'))
    .orderBy(asc(merchantApplications.merchantName));

  // Step 2: try to fetch listingLayout + pageSizes per merchant separately (safe try/catch)
  const layoutMap: Record<number, string> = {};
  const auctionsPerPageMap: Record<number, number> = {};
  const productsPerPageMap: Record<number, number> = {};
  const showSoldProductsMap: Record<number, number> = {};
  try {
    await ensureMerchantSettingsTable();
    const lResult = await db.execute(sql`SELECT userId, listingLayout, auctionsPerPage, productsPerPage, showSoldProducts FROM merchant_settings`);
    const lRaw = lResult as unknown as [Array<Record<string, unknown>>, unknown];
    const lRows: Array<Record<string, unknown>> = Array.isArray(lRaw[0])
      ? (lRaw[0] as Array<Record<string, unknown>>)
      : (lRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(lRows)) {
      for (const r of lRows) {
        if (r.userId != null) {
          if (r.listingLayout) layoutMap[Number(r.userId)] = String(r.listingLayout);
          auctionsPerPageMap[Number(r.userId)] = Number(r.auctionsPerPage ?? 10);
          productsPerPageMap[Number(r.userId)] = Number(r.productsPerPage ?? 10);
          showSoldProductsMap[Number(r.userId)] = Number(r.showSoldProducts ?? 1);
        }
      }
    }
  } catch (err) {
    console.error('[Database] listApprovedMerchants: could not load layouts:', err);
  }

  // Step 3: fetch sorting data (all with try/catch so failure just means sort by 0)
  const depositMap: Record<number, number> = {};   // userId -> requiredDeposit
  const subPriceMap: Record<number, number> = {};  // userId -> active plan monthlyPrice
  const auctionCountMap: Record<number, number> = {};
  const productCountMap: Record<number, number> = {};

  try {
    // 保證金套餐 (requiredDeposit)
    const dRes = await db.execute(sql`SELECT userId, requiredDeposit FROM seller_deposits`);
    const dRaw = dRes as unknown as [Array<Record<string, unknown>>, unknown];
    const dRows = Array.isArray(dRaw[0]) ? dRaw[0] : (dRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(dRows)) {
      for (const r of dRows) {
        if (r.userId != null) depositMap[Number(r.userId)] = parseFloat(String(r.requiredDeposit ?? '0'));
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: deposit sort failed:', err); }

  try {
    // 有效月費套餐 (active subscription monthlyPrice)
    const sRes = await db.execute(sql`
      SELECT us.userId, sp.monthlyPrice
      FROM user_subscriptions us
      JOIN subscription_plans sp ON sp.id = us.planId
      WHERE us.status = 'active'
    `);
    const sRaw = sRes as unknown as [Array<Record<string, unknown>>, unknown];
    const sRows = Array.isArray(sRaw[0]) ? sRaw[0] : (sRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(sRows)) {
      for (const r of sRows) {
        if (r.userId != null) {
          const price = parseFloat(String(r.monthlyPrice ?? '0'));
          if ((subPriceMap[Number(r.userId)] ?? 0) < price) subPriceMap[Number(r.userId)] = price;
        }
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: subscription sort failed:', err); }

  try {
    // 拍賣商品數量（只計算進行中）
    const aRes = await db.execute(sql`SELECT createdBy as userId, COUNT(*) as cnt FROM auctions WHERE status = 'active' AND endTime > NOW() GROUP BY createdBy`);
    const aRaw = aRes as unknown as [Array<Record<string, unknown>>, unknown];
    const aRows = Array.isArray(aRaw[0]) ? aRaw[0] : (aRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(aRows)) {
      for (const r of aRows) {
        if (r.userId != null) auctionCountMap[Number(r.userId)] = Number(r.cnt ?? 0);
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: auction count sort failed:', err); }

  try {
    // 出售商品上架數量
    const pRes = await db.execute(sql`SELECT merchantId as userId, COUNT(*) as cnt FROM merchantProducts GROUP BY merchantId`);
    const pRaw = pRes as unknown as [Array<Record<string, unknown>>, unknown];
    const pRows = Array.isArray(pRaw[0]) ? pRaw[0] : (pRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(pRows)) {
      for (const r of pRows) {
        if (r.userId != null) productCountMap[Number(r.userId)] = Number(r.cnt ?? 0);
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: product count sort failed:', err); }

  // 縮圖：每商戶最多5張，拍賣最多3張 + 出售商品補足，兩者均有則各自標正確類型
  const thumbnailMap: Record<number, Array<{ url: string; type: 'auction' | 'product' }>> = {};
  // 記錄每商戶已加入的拍賣縮圖數
  const auctionCountPerMerchant: Record<number, number> = {};

  // Pass 1：拍賣縮圖（只抓有圖的拍賣，每商戶最多3張，含拍賣 id）
  try {
    const tRes = await db.execute(sql`SELECT a.id as auctionId, a.createdBy as userId, (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY displayOrder ASC, id ASC LIMIT 1) as thumbUrl FROM auctions a WHERE a.status = 'active' AND a.endTime > NOW() AND EXISTS (SELECT 1 FROM auctionImages WHERE auctionId = a.id) ORDER BY a.createdAt DESC`);
    const tRaw = tRes as unknown as [Array<Record<string, unknown>>, unknown];
    const tRows = Array.isArray(tRaw[0]) ? tRaw[0] : (tRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(tRows)) {
      for (const r of tRows) {
        const uid = Number(r.userId);
        const url = r.thumbUrl ? String(r.thumbUrl) : null;
        if (!url) continue;
        if (!thumbnailMap[uid]) { thumbnailMap[uid] = []; auctionCountPerMerchant[uid] = 0; }
        if (auctionCountPerMerchant[uid] >= 3) continue; // 拍賣最多3張
        thumbnailMap[uid].push({ url, type: 'auction', id: Number(r.auctionId) });
        auctionCountPerMerchant[uid]++;
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: auction thumbnail fetch failed:', err); }

  // Pass 2：出售商品縮圖補足（每商戶最多填到5張，含商品 id，跳過已出現的 URL）
  try {
    const pImgRes = await db.execute(sql`SELECT id as productId, merchantId as userId, images FROM merchantProducts WHERE status = 'active' ORDER BY createdAt DESC`);
    const pImgRaw = pImgRes as unknown as [Array<Record<string, unknown>>, unknown];
    const pImgRows = Array.isArray(pImgRaw[0]) ? pImgRaw[0] : (pImgRaw as unknown as Array<Record<string, unknown>>);
    if (Array.isArray(pImgRows)) {
      for (const r of pImgRows) {
        const uid = Number(r.userId);
        if (!thumbnailMap[uid]) thumbnailMap[uid] = [];
        if (thumbnailMap[uid].length >= 5) continue;
        if (!r.images) continue;
        try {
          const imgs = JSON.parse(String(r.images));
          if (!Array.isArray(imgs) || imgs.length === 0) continue;
          // 兼容兩種格式：字串陣列 ["url"] 或物件陣列 [{"imageUrl":"url"}]
          const first = imgs[0];
          const url = typeof first === 'string' ? first : (first?.imageUrl ? String(first.imageUrl) : null);
          if (!url) continue;
          // 跳過已加入的 URL（避免同圖重複）
          if (thumbnailMap[uid].some(t => t.url === url)) continue;
          thumbnailMap[uid].push({ url, type: 'product', id: Number(r.productId) });
        } catch {}
      }
    }
  } catch (err) { console.error('[Database] listApprovedMerchants: product thumbnail fetch failed:', err); }

  const base = (merchants as any[]).map(r => ({
    userId: Number(r.userId),
    merchantName: String(r.merchantName ?? ''),
    selfIntro: String(r.selfIntro ?? ''),
    merchantIcon: r.merchantIcon ? String(r.merchantIcon) : null,
    whatsapp: String(r.whatsapp ?? ''),
    facebook: r.facebook ? String(r.facebook) : null,
    categories: r.categories ? String(r.categories) : null,
    listingLayout: layoutMap[Number(r.userId)] ?? 'grid2',
    auctionsPerPage: auctionsPerPageMap[Number(r.userId)] ?? 10,
    productsPerPage: productsPerPageMap[Number(r.userId)] ?? 10,
    showSoldProducts: showSoldProductsMap[Number(r.userId)] ?? 1,
    auctionCount: auctionCountMap[Number(r.userId)] ?? 0,
    productCount: productCountMap[Number(r.userId)] ?? 0,
    auctionThumbnails: thumbnailMap[Number(r.userId)] ?? [],
  }));

  // Sort: 1) requiredDeposit DESC, 2) monthlyPrice DESC, 3) auctionCount DESC, 4) productCount DESC
  base.sort((a, b) => {
    const d = (depositMap[b.userId] ?? 0) - (depositMap[a.userId] ?? 0);
    if (d !== 0) return d;
    const s = (subPriceMap[b.userId] ?? 0) - (subPriceMap[a.userId] ?? 0);
    if (s !== 0) return s;
    const ac = (auctionCountMap[b.userId] ?? 0) - (auctionCountMap[a.userId] ?? 0);
    if (ac !== 0) return ac;
    return (productCountMap[b.userId] ?? 0) - (productCountMap[a.userId] ?? 0);
  });

  return base;
}

// ─── 套餐資料匯出 / 匯入 ─────────────────────────────────────────────────────

export async function exportPackagesData() {
  const db = await getDb();
  const [tiers, plans] = await Promise.all([
    db.select().from(depositTierPresets).orderBy(asc(depositTierPresets.sortOrder), asc(depositTierPresets.id)),
    db.select().from(subscriptionPlans).orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.id)),
  ]);
  return { depositTiers: tiers, subscriptionPlans: plans, exportedAt: new Date().toISOString() };
}

export async function importPackagesData(data: {
  depositTiers: { id: number; name: string; amount: string; maintenancePct: string; warningPct: string; commissionRate: string; description: string | null; isActive: number; sortOrder: number }[];
  subscriptionPlans: { id: number; name: string; memberLevel: string; monthlyPrice: string; yearlyPrice: string; maxListings: number; commissionDiscount: string; description: string | null; benefits: string | null; sortOrder: number; isActive: number }[];
}): Promise<{ success: boolean; tiersImported: number; plansImported: number; error?: string }> {
  try {
    const db = await getDb();

    // depositTierPresets
    await db.delete(depositTierPresets);
    if (data.depositTiers.length > 0) {
      for (const t of data.depositTiers) {
        await db.execute(sql`
          INSERT INTO depositTierPresets (id, name, amount, maintenancePct, warningPct, commissionRate, description, isActive, sortOrder)
          VALUES (${t.id}, ${t.name}, ${t.amount}, ${t.maintenancePct}, ${t.warningPct}, ${t.commissionRate}, ${t.description ?? null}, ${t.isActive}, ${t.sortOrder})
        `);
      }
      const maxTierId = Math.max(...data.depositTiers.map(t => t.id));
      await db.execute(sql`ALTER TABLE depositTierPresets AUTO_INCREMENT = ${maxTierId + 1}`);
    }

    // subscriptionPlans
    await db.delete(subscriptionPlans);
    if (data.subscriptionPlans.length > 0) {
      for (const p of data.subscriptionPlans) {
        await db.execute(sql`
          INSERT INTO subscription_plans (id, name, memberLevel, monthlyPrice, yearlyPrice, maxListings, commissionDiscount, description, benefits, sortOrder, isActive)
          VALUES (${p.id}, ${p.name}, ${p.memberLevel}, ${p.monthlyPrice}, ${p.yearlyPrice}, ${p.maxListings}, ${p.commissionDiscount}, ${p.description ?? null}, ${p.benefits ?? null}, ${p.sortOrder}, ${p.isActive})
        `);
      }
      const maxPlanId = Math.max(...data.subscriptionPlans.map(p => p.id));
      await db.execute(sql`ALTER TABLE subscription_plans AUTO_INCREMENT = ${maxPlanId + 1}`);
    }

    return { success: true, tiersImported: data.depositTiers.length, plansImported: data.subscriptionPlans.length };
  } catch (err: any) {
    console.error('[importPackagesData]', err);
    return { success: false, tiersImported: 0, plansImported: 0, error: String(err?.message ?? err) };
  }
}

// ─────────────────────────────────────────────
// 商品訂單（Product Orders）
// ─────────────────────────────────────────────

let _ordersTableEnsured = false;
async function ensureProductOrdersTable() {
  if (_ordersTableEnsured) return;
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS productOrders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      productId INT NOT NULL,
      buyerId INT NOT NULL,
      merchantId INT NOT NULL,
      title VARCHAR(500) NOT NULL,
      price DECIMAL(12,2) NOT NULL,
      currency VARCHAR(10) NOT NULL DEFAULT 'HKD',
      quantity INT NOT NULL DEFAULT 1,
      commissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500,
      commissionAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      status ENUM('pending','confirmed','cancelled') NOT NULL DEFAULT 'pending',
      buyerName VARCHAR(200),
      buyerPhone VARCHAR(50),
      buyerNote TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      confirmedAt DATETIME,
      cancelledAt DATETIME,
      cancelReason VARCHAR(500)
    )
  `);
  // 欄位遷移（一次性）
  try { await db.execute(sql`ALTER TABLE productOrders ADD COLUMN finalPrice DECIMAL(12,2)`); } catch {}
  try { await db.execute(sql`ALTER TABLE productOrders ADD COLUMN hiddenForBuyer TINYINT(1) NOT NULL DEFAULT 0`); } catch {}
  try { await db.execute(sql`ALTER TABLE productOrders ADD COLUMN hiddenForMerchant TINYINT(1) NOT NULL DEFAULT 0`); } catch {}
  _ordersTableEnsured = true;
}

export interface ProductOrder {
  id: number;
  productId: number;
  buyerId: number;
  merchantId: number;
  title: string;
  price: string;
  currency: string;
  quantity: number;
  commissionRate: string;
  commissionAmount: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  buyerName: string | null;
  buyerPhone: string | null;
  buyerNote: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
}

export async function createProductOrder(data: {
  productId: number; buyerId: number; merchantId: number;
  title: string; price: number; currency: string; quantity: number;
  commissionRate: number; buyerName?: string; buyerPhone?: string; buyerNote?: string;
}): Promise<number> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const commissionAmount = (data.price * data.quantity * data.commissionRate).toFixed(2);
  const [result] = await db.execute(sql`
    INSERT INTO productOrders
      (productId, buyerId, merchantId, title, price, currency, quantity, commissionRate, commissionAmount, status, buyerName, buyerPhone, buyerNote)
    VALUES
      (${data.productId}, ${data.buyerId}, ${data.merchantId}, ${data.title},
       ${data.price.toFixed(2)}, ${data.currency}, ${data.quantity},
       ${data.commissionRate.toFixed(4)}, ${commissionAmount}, 'pending',
       ${data.buyerName ?? null}, ${data.buyerPhone ?? null}, ${data.buyerNote ?? null})
  `);
  return (result as any).insertId as number;
}

export async function getProductOrdersByMerchant(merchantId: number, status?: string): Promise<any[]> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  let rows: any;
  if (status && status !== 'all') {
    rows = await db.execute(sql`
      SELECT o.*, u.name as buyerDisplayName, u.phone as buyerPhoneFromUser,
             mp.images as productImages,
             TIMESTAMPDIFF(DAY, o.createdAt, NOW()) AS pendingDays
      FROM productOrders o
      LEFT JOIN users u ON u.id = o.buyerId
      LEFT JOIN merchantProducts mp ON mp.id = o.productId
      WHERE o.merchantId = ${merchantId} AND o.status = ${status} AND COALESCE(o.hiddenForMerchant, 0) = 0
      ORDER BY o.createdAt DESC
    `);
  } else {
    rows = await db.execute(sql`
      SELECT o.*, u.name as buyerDisplayName, u.phone as buyerPhoneFromUser,
             mp.images as productImages,
             TIMESTAMPDIFF(DAY, o.createdAt, NOW()) AS pendingDays
      FROM productOrders o
      LEFT JOIN users u ON u.id = o.buyerId
      LEFT JOIN merchantProducts mp ON mp.id = o.productId
      WHERE o.merchantId = ${merchantId} AND COALESCE(o.hiddenForMerchant, 0) = 0
      ORDER BY o.createdAt DESC
    `);
  }
  return (rows[0] as any[]) ?? [];
}

export async function getProductOrdersByBuyer(buyerId: number): Promise<any[]> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`
    SELECT o.*, ma.merchantName, ma.whatsapp AS merchantWhatsapp, ma.facebook AS merchantFacebook
    FROM productOrders o
    LEFT JOIN merchantApplications ma ON ma.userId = o.merchantId AND ma.status = 'approved'
    WHERE o.buyerId = ${buyerId} AND COALESCE(o.hiddenForBuyer, 0) = 0
    ORDER BY o.createdAt DESC
  `);
  return (rows[0] as any[]) ?? [];
}

export async function getAllProductOrders(status?: string): Promise<any[]> {
  await ensureProductOrdersTable();
  const pool = await getRawPool();
  let query = `
    SELECT o.*,
           buyer.name as buyerDisplayName, buyer.phone as buyerPhoneFromUser,
           merchant.name as merchantDisplayName, merchant.phone as merchantPhone,
           ma.merchantName,
           TIMESTAMPDIFF(DAY, o.createdAt, NOW()) AS pendingDays
    FROM productOrders o
    LEFT JOIN users buyer ON buyer.id = o.buyerId
    LEFT JOIN users merchant ON merchant.id = o.merchantId
    LEFT JOIN merchantApplications ma ON ma.userId = o.merchantId AND ma.status = 'approved'
  `;
  const params: any[] = [];
  if (status && status !== 'all') {
    query += ' WHERE o.status = ?';
    params.push(status);
  }
  query += ' ORDER BY o.createdAt DESC LIMIT 500';
  const [rows]: any = await pool.execute(query, params);
  return rows ?? [];
}

export async function confirmProductOrder(orderId: number, merchantId: number, finalPrice?: number, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const rows = isAdmin
    ? await db.execute(sql`SELECT * FROM productOrders WHERE id = ${orderId} LIMIT 1`)
    : await db.execute(sql`SELECT * FROM productOrders WHERE id = ${orderId} AND merchantId = ${merchantId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (order.status !== 'pending') return { ok: false, error: '訂單狀態不可確認' };

  const listedPrice = parseFloat(String(order.price));
  const qty = parseInt(String(order.quantity));
  const commissionRate = parseFloat(String(order.commissionRate));

  // 以實際成交價計算傭金（若商戶未填則用原價）
  const actualUnitPrice = (finalPrice != null && finalPrice > 0) ? finalPrice : listedPrice;
  const commissionAmount = actualUnitPrice * qty * commissionRate;
  const fp = actualUnitPrice !== listedPrice ? actualUnitPrice : null;

  await db.execute(sql`
    UPDATE productOrders
    SET status = 'confirmed', confirmedAt = NOW(),
        commissionAmount = ${commissionAmount.toFixed(2)},
        finalPrice = ${fp}
    WHERE id = ${orderId}
  `);

  await db.execute(sql`
    UPDATE merchantProducts SET stock = GREATEST(stock - ${qty}, 0) WHERE id = ${order.productId}
  `);
  await db.execute(sql`
    UPDATE merchantProducts SET status = 'sold' WHERE id = ${order.productId} AND stock = 0
  `);
  // 若商品售罄（股數歸零），自動處理主打刊登
  const stockCheck = await db.execute(sql`SELECT stock FROM merchantProducts WHERE id = ${order.productId} LIMIT 1`);
  const stockRow = (Array.isArray((stockCheck as any)[0]) ? (stockCheck as any)[0][0] : (stockCheck as any)[0]) as any;
  if (stockRow && Number(stockRow.stock) === 0) {
    await autoExpireFeaturedForProduct(order.productId);
  }

  try {
    await deductCommission(merchantId, commissionAmount, 0, `商品訂單 #${orderId}：${order.title}（實際成交 ${order.currency ?? 'HKD'} $${actualUnitPrice.toFixed(2)} × ${qty}）`);
  } catch (e) {
    console.error('[confirmProductOrder] deductCommission failed', e);
  }

  return { ok: true };
}

export async function cancelProductOrder(orderId: number, byUserId: number, isAdmin: boolean, reason?: string, markAsFailure?: boolean): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');

  const rows = await db.execute(sql`SELECT * FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (!isAdmin && order.buyerId !== byUserId && order.merchantId !== byUserId) return { ok: false, error: '無權操作' };
  if (order.status !== 'pending') return { ok: false, error: '只有待確認的訂單可以取消' };

  // 大額訂單保護：商戶不能自行取消，只有管理員和買家可以取消
  if (!isAdmin && order.merchantId === byUserId) {
    const settings = await getAllSiteSettings();
    const threshold = parseFloat(settings.largeOrderCancelThreshold ?? '5000');
    const orderTotal = parseFloat(String(order.price)) * parseInt(String(order.quantity));
    if (orderTotal >= threshold) {
      return { ok: false, error: `訂單金額 HKD $${orderTotal.toLocaleString()} 超過大額門檻（HKD $${threshold.toLocaleString()}），請聯絡管理員處理取消事宜。` };
    }
  }

  // 「標記買家失約」只可由商戶本人或 admin 設定
  const isMerchantOrAdmin = isAdmin || order.merchantId === byUserId;
  const failureFlag = (markAsFailure && isMerchantOrAdmin) ? 1 : 0;

  await db.execute(sql`
    UPDATE productOrders
    SET status = 'cancelled',
        cancelledAt = NOW(),
        cancelReason = ${reason ?? null},
        markedAsBuyerFailure = ${failureFlag}
    WHERE id = ${orderId}
  `);
  return { ok: true };
}

// ── 取消申請（方案 B：買家申請，商戶批准）──────────────────────────────────
export async function requestCancelProductOrder(orderId: number, buyerId: number, reason?: string): Promise<{ ok: boolean; error?: string; merchantId?: number; productTitle?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows: any = await db.execute(sql`SELECT id, buyerId, merchantId, status, cancelRequestStatus, title FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order: any = (rows[0] as any[])[0];
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (Number(order.buyerId) !== buyerId) return { ok: false, error: '無權操作' };
  if (order.status !== 'pending') return { ok: false, error: '只有待確認訂單可申請取消' };
  if (String(order.cancelRequestStatus ?? '') === 'pending') return { ok: false, error: '已遞交取消申請，請等待商戶處理' };
  await db.execute(sql`
    UPDATE productOrders
    SET cancelRequestStatus = 'pending',
        cancelRequestReason = ${reason ?? null},
        cancelRequestedAt = NOW(),
        cancelRequestRespondedAt = NULL,
        cancelRequestRejectReason = NULL
    WHERE id = ${orderId}
  `);
  return { ok: true, merchantId: Number(order.merchantId), productTitle: String(order.title ?? '') };
}

export async function withdrawCancelRequest(orderId: number, buyerId: number): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows: any = await db.execute(sql`SELECT buyerId, cancelRequestStatus FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order: any = (rows[0] as any[])[0];
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (Number(order.buyerId) !== buyerId) return { ok: false, error: '無權操作' };
  if (String(order.cancelRequestStatus ?? '') !== 'pending') return { ok: false, error: '冇待處理嘅取消申請' };
  await db.execute(sql`
    UPDATE productOrders
    SET cancelRequestStatus = NULL,
        cancelRequestReason = NULL,
        cancelRequestedAt = NULL
    WHERE id = ${orderId}
  `);
  return { ok: true };
}

export async function respondCancelRequest(orderId: number, merchantId: number, action: 'approve' | 'reject', rejectReason?: string, markAsFailure?: boolean): Promise<{ ok: boolean; error?: string; buyerId?: number; productTitle?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows: any = await db.execute(sql`SELECT id, buyerId, merchantId, status, cancelRequestStatus, cancelRequestReason, title FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order: any = (rows[0] as any[])[0];
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (Number(order.merchantId) !== merchantId) return { ok: false, error: '無權操作' };
  if (String(order.cancelRequestStatus ?? '') !== 'pending') return { ok: false, error: '冇待處理嘅取消申請' };
  if (order.status !== 'pending') return { ok: false, error: '訂單狀態唔可以再變更' };

  if (action === 'approve') {
    const failureFlag = markAsFailure ? 1 : 0;
    await db.execute(sql`
      UPDATE productOrders
      SET status = 'cancelled',
          cancelledAt = NOW(),
          cancelReason = CONCAT('買家申請取消：', COALESCE(cancelRequestReason, '')),
          cancelRequestStatus = 'approved',
          cancelRequestRespondedAt = NOW(),
          markedAsBuyerFailure = ${failureFlag}
      WHERE id = ${orderId}
    `);
  } else {
    await db.execute(sql`
      UPDATE productOrders
      SET cancelRequestStatus = 'rejected',
          cancelRequestRespondedAt = NOW(),
          cancelRequestRejectReason = ${rejectReason ?? null}
      WHERE id = ${orderId}
    `);
  }
  return { ok: true, buyerId: Number(order.buyerId), productTitle: String(order.title ?? '') };
}

// ── 拍賣訂單（auction-as-order）──────────────────────────────────────────
// 拍賣結束後，highestBidderId 自動 set auctionOrderStatus='pending'，商戶要 confirm/cancel 交收
export async function getMerchantAuctionOrders(merchantId: number, status?: string): Promise<any[]> {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const where: any[] = [`a.createdBy = ?`, `a.status = 'ended'`, `a.highestBidderId IS NOT NULL`, `a.auctionOrderStatus IS NOT NULL`];
  const params: any[] = [merchantId];
  if (status && status !== 'all') {
    where.push(`a.auctionOrderStatus = ?`);
    params.push(status);
  }
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT a.id AS auctionId, a.createdBy AS merchantId, a.title, a.currency, a.currentPrice, a.startingPrice,
            a.endTime, a.highestBidderId AS buyerId,
            a.auctionOrderStatus AS status, a.auctionOrderConfirmedAt AS confirmedAt,
            a.auctionOrderCancelledAt AS cancelledAt, a.auctionOrderCancelReason AS cancelReason,
            a.auctionOrderFinalPrice AS finalPrice,
            (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY displayOrder ASC, id ASC LIMIT 1) AS thumbUrl,
            u.name AS buyerName, u.phone AS buyerPhone,
            (SELECT isAnonymous FROM bids WHERE auctionId = a.id AND userId = a.highestBidderId ORDER BY id DESC LIMIT 1) AS buyerIsAnonymous,
            TIMESTAMPDIFF(DAY, a.endTime, NOW()) AS pendingDays,
            (SELECT ma2.auctionClosingMessage FROM merchantApplications ma2 WHERE ma2.userId = a.createdBy AND ma2.status = 'approved' LIMIT 1) AS merchantClosingMessage
     FROM auctions a
     LEFT JOIN users u ON u.id = a.highestBidderId
     WHERE ${where.join(' AND ')}
     ORDER BY a.endTime DESC`,
    params
  );
  return rows ?? [];
}

/** 商戶永久拆除已確認拍賣訂單；保留傭金交易流水及已扣餘額，不作退款。 */
export async function permanentlyDeleteConfirmedMerchantAuction(
  auctionId: number,
  merchantId: number,
  isAdmin = false,
): Promise<{ ok: boolean; error?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, createdBy, status, highestBidderId, auctionOrderStatus
     FROM auctions WHERE id = ? LIMIT 1`,
    [auctionId],
  );
  const auction = (rows ?? [])[0];
  if (!auction) return { ok: false, error: '找不到此拍賣訂單' };
  if (!isAdmin && Number(auction.createdBy) !== merchantId) return { ok: false, error: '無權操作' };
  if (
    auction.status !== 'ended' ||
    !auction.highestBidderId ||
    auction.auctionOrderStatus !== 'confirmed'
  ) {
    return { ok: false, error: '只有已確認的拍賣訂單可以永久拆除' };
  }

  // deleteAuction 不會刪除 deposit_transactions，因此已扣傭金及交易流水會保留。
  await deleteAuction(auctionId);
  return { ok: true };
}

export async function confirmMerchantAuctionOrder(auctionId: number, merchantId: number, isAdmin = false, finalPrice?: number): Promise<{ ok: boolean; error?: string }> {
  const db = await getDb();
  if (!db) return { ok: false, error: 'DB unavailable' };
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, createdBy, status, highestBidderId, auctionOrderStatus, currentPrice, currency
     FROM auctions WHERE id = ? LIMIT 1`,
    [auctionId]
  );
  const a = (rows ?? [])[0];
  if (!a) return { ok: false, error: '找不到此拍賣' };
  if (!isAdmin && a.createdBy !== merchantId) return { ok: false, error: '無權操作' };
  if (a.status !== 'ended' || !a.highestBidderId) return { ok: false, error: '拍賣未結束或無得標者' };
  if (a.auctionOrderStatus !== 'pending') return { ok: false, error: '訂單狀態不可確認' };
  const fp = (finalPrice != null && finalPrice > 0 && finalPrice !== parseFloat(String(a.currentPrice))) ? finalPrice : null;
  await pool.execute(
    `UPDATE auctions SET auctionOrderStatus = 'confirmed', auctionOrderConfirmedAt = NOW(), auctionOrderFinalPrice = ? WHERE id = ?`,
    [fp, auctionId]
  );
  return { ok: true };
}

export async function cancelMerchantAuctionOrder(auctionId: number, merchantId: number, isAdmin = false, reason?: string): Promise<{ ok: boolean; error?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, createdBy, status, highestBidderId, auctionOrderStatus FROM auctions WHERE id = ? LIMIT 1`,
    [auctionId]
  );
  const a = (rows ?? [])[0];
  if (!a) return { ok: false, error: '找不到此拍賣' };
  if (!isAdmin && a.createdBy !== merchantId) return { ok: false, error: '無權操作' };
  if (a.auctionOrderStatus !== 'pending') return { ok: false, error: '只有待確認的拍賣訂單可以取消' };
  await pool.execute(
    `UPDATE auctions SET auctionOrderStatus = 'cancelled', auctionOrderCancelledAt = NOW(), auctionOrderCancelReason = ? WHERE id = ?`,
    [reason ?? null, auctionId]
  );
  return { ok: true };
}

export async function markAuctionAsUnsold(auctionId: number, merchantId: number, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, createdBy, auctionOrderStatus, startingPrice FROM auctions WHERE id = ? LIMIT 1`,
    [auctionId]
  );
  const a = (rows ?? [])[0];
  if (!a) return { ok: false, error: '找不到此拍賣' };
  if (!isAdmin && a.createdBy !== merchantId) return { ok: false, error: '無權操作' };
  if (a.auctionOrderStatus !== 'cancelled') return { ok: false, error: '只有已取消的訂單可設為流拍' };
  await pool.execute(
    `UPDATE auctions SET highestBidderId = NULL, auctionOrderStatus = NULL, currentPrice = startingPrice WHERE id = ?`,
    [auctionId]
  );
  return { ok: true };
}

export async function countBuyerPendingWonAuctions(userId: number): Promise<number> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM auctions a
     WHERE a.status = 'ended'
       AND (SELECT b.userId FROM bids b WHERE b.auctionId = a.id ORDER BY b.bidAmount DESC, b.createdAt ASC LIMIT 1) = ?
       AND (a.paymentStatus IS NULL OR a.paymentStatus = 'pending_payment')`,
    [userId]
  );
  return Number(rows?.[0]?.cnt ?? 0);
}

export async function hideMerchantOffer(offerId: number, merchantId: number): Promise<{ ok: boolean; reason?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, merchantId, status FROM productOffers WHERE id = ? LIMIT 1`,
    [offerId]
  );
  const r = Array.isArray(rows) ? rows[0] : null;
  if (!r) return { ok: false, reason: '排價不存在' };
  if (Number(r.merchantId) !== merchantId) return { ok: false, reason: '無權清除此紀錄' };
  if (!['rejected', 'cancelled', 'expired'].includes(String(r.status))) {
    return { ok: false, reason: '只可以清除已拒絕／已取消／已過期嘅紀錄' };
  }
  await pool.execute(
    `UPDATE productOffers SET hiddenForMerchant = 1 WHERE id = ? AND merchantId = ?`,
    [offerId, merchantId]
  );
  return { ok: true };
}

export async function hideBuyerOffer(offerId: number, buyerId: number): Promise<{ ok: boolean; reason?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, buyerId, status FROM productOffers WHERE id = ? LIMIT 1`,
    [offerId]
  );
  const r = Array.isArray(rows) ? rows[0] : null;
  if (!r) return { ok: false, reason: '排價不存在' };
  if (Number(r.buyerId) !== buyerId) return { ok: false, reason: '無權清除此紀錄' };
  if (!['rejected', 'cancelled', 'expired'].includes(String(r.status))) {
    return { ok: false, reason: '只可以清除已拒絕／已取消／已過期嘅紀錄' };
  }
  await pool.execute(
    `UPDATE productOffers SET hiddenForBuyer = 1 WHERE id = ? AND buyerId = ?`,
    [offerId, buyerId]
  );
  return { ok: true };
}

export async function cancelBuyerOffer(offerId: number, buyerId: number): Promise<{ ok: boolean; reason?: string }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, buyerId, status FROM productOffers WHERE id = ? LIMIT 1`,
    [offerId]
  );
  const r = Array.isArray(rows) ? rows[0] : null;
  if (!r) return { ok: false, reason: '排價不存在' };
  if (Number(r.buyerId) !== buyerId) return { ok: false, reason: '無權取消此排價' };
  if (String(r.status) !== 'pending') return { ok: false, reason: '只可以取消未回覆嘅排價' };
  await pool.execute(
    `UPDATE productOffers SET status = 'cancelled' WHERE id = ? AND status = 'pending'`,
    [offerId]
  );
  return { ok: true };
}

export async function countBuyerAcceptedOffers(userId: number): Promise<number> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM productOffers WHERE buyerId = ? AND status IN ('accepted','rejected','countered')`,
    [userId]
  );
  return Number(rows?.[0]?.cnt ?? 0);
}

export async function countMerchantAuctionOrdersByStatus(merchantId: number): Promise<{ pending: number; confirmed: number; cancelled: number }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT auctionOrderStatus AS s, COUNT(*) AS c FROM auctions
     WHERE createdBy = ? AND status = 'ended' AND highestBidderId IS NOT NULL AND auctionOrderStatus IS NOT NULL
     GROUP BY auctionOrderStatus`,
    [merchantId]
  );
  const out = { pending: 0, confirmed: 0, cancelled: 0 } as any;
  for (const r of (rows ?? [])) out[r.s] = Number(r.c) || 0;
  return out;
}

export async function countMerchantProductOrdersByStatus(merchantId: number): Promise<{ pending: number; confirmed: number; cancelled: number }> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT status AS s, COUNT(*) AS c FROM productOrders WHERE merchantId = ? AND COALESCE(hiddenForMerchant, 0) = 0 GROUP BY status`,
    [merchantId]
  );
  const out = { pending: 0, confirmed: 0, cancelled: 0 } as any;
  for (const r of (rows ?? [])) if (out[r.s] !== undefined) out[r.s] = Number(r.c) || 0;
  return out;
}

export async function countPendingMerchantAuctionOrders(merchantId: number): Promise<number> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM auctions WHERE createdBy = ? AND status = 'ended' AND highestBidderId IS NOT NULL AND auctionOrderStatus = 'pending'`,
    [merchantId]
  );
  return Number((rows ?? [])[0]?.cnt ?? 0);
}

/** 買家：列出我嘅已隱藏訂單（hiddenForBuyer = 1） */
export async function getHiddenProductOrdersByBuyer(buyerId: number): Promise<any[]> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`
    SELECT o.*, ma.merchantName
    FROM productOrders o
    LEFT JOIN merchantApplications ma ON ma.userId = o.merchantId AND ma.status = 'approved'
    WHERE o.buyerId = ${buyerId} AND COALESCE(o.hiddenForBuyer, 0) = 1
    ORDER BY o.createdAt DESC
  `);
  return (rows[0] as any[]) ?? [];
}

/** 商戶：列出我嘅已隱藏訂單（hiddenForMerchant = 1） */
export async function getHiddenProductOrdersByMerchant(merchantId: number): Promise<any[]> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`
    SELECT o.*, u.name as buyerDisplayName, u.phone as buyerPhoneFromUser,
           mp.images as productImages,
           TIMESTAMPDIFF(DAY, o.createdAt, NOW()) AS pendingDays
    FROM productOrders o
    LEFT JOIN users u ON u.id = o.buyerId
    LEFT JOIN merchantProducts mp ON mp.id = o.productId
    WHERE o.merchantId = ${merchantId} AND COALESCE(o.hiddenForMerchant, 0) = 1
    ORDER BY o.createdAt DESC
  `);
  return (rows[0] as any[]) ?? [];
}

/** 買家：取消隱藏（將訂單還原到正常清單） */
export async function restoreBuyerOrder(orderId: number, buyerId: number): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`SELECT id, buyerId FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (order.buyerId !== buyerId) return { ok: false, error: '無權操作' };
  await db.execute(sql`UPDATE productOrders SET hiddenForBuyer = 0 WHERE id = ${orderId} AND buyerId = ${buyerId}`);
  return { ok: true };
}

/** 商戶：取消隱藏（將訂單還原到正常清單） */
export async function restoreMerchantOrder(orderId: number, merchantId: number, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`SELECT id, merchantId FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (!isAdmin && order.merchantId !== merchantId) return { ok: false, error: '無權操作' };
  await db.execute(sql`UPDATE productOrders SET hiddenForMerchant = 0 WHERE id = ${orderId}`);
  return { ok: true };
}

/** 買家：已隱藏訂單嘅總數（badge 用） */
export async function countHiddenProductOrdersByBuyer(buyerId: number): Promise<number> {
  await ensureProductOrdersTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM productOrders WHERE buyerId = ? AND COALESCE(hiddenForBuyer, 0) = 1`,
    [buyerId]
  );
  return Number(rows?.[0]?.cnt ?? 0);
}

/** 商戶：已隱藏訂單嘅總數（badge 用） */
export async function countHiddenProductOrdersByMerchant(merchantId: number): Promise<number> {
  await ensureProductOrdersTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM productOrders WHERE merchantId = ? AND COALESCE(hiddenForMerchant, 0) = 1`,
    [merchantId]
  );
  return Number(rows?.[0]?.cnt ?? 0);
}

/**
 * 買家：將訂單從自己嘅清單軟隱藏（永不物理刪除，保留交易憑證）。
 * - 待確認嘅訂單必須先取消／處理，唔畀直接隱藏
 * - 已成交／已取消可以隱藏，數據完整保留，商戶側顯示不受影響
 */
export async function deleteBuyerOrder(orderId: number, buyerId: number): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`SELECT id, buyerId, status FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (order.buyerId !== buyerId) return { ok: false, error: '無權操作' };
  if (order.status === 'pending') return { ok: false, error: '待確認的訂單無法隱藏，請先取消' };
  await db.execute(sql`UPDATE productOrders SET hiddenForBuyer = 1 WHERE id = ${orderId} AND buyerId = ${buyerId}`);
  return { ok: true };
}

/**
 * 商戶：將訂單從自己嘅清單軟隱藏（永不物理刪除，保留交易憑證 + 失約計數）。
 * - 待確認嘅訂單必須先處理，唔畀直接隱藏
 * - 已成交／已取消（包括標記失約）都可以隱藏，數據完整保留，買家側顯示不受影響
 */
export async function deleteMerchantOrder(orderId: number, merchantId: number, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  await ensureProductOrdersTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const rows = await db.execute(sql`SELECT id, merchantId, status FROM productOrders WHERE id = ${orderId} LIMIT 1`);
  const order = ((rows[0] as any[])[0]) as any;
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (!isAdmin && order.merchantId !== merchantId) return { ok: false, error: '無權操作' };
  if (order.status === 'pending') return { ok: false, error: '待確認嘅訂單無法隱藏，請先處理' };
  await db.execute(sql`UPDATE productOrders SET hiddenForMerchant = 1 WHERE id = ${orderId}`);
  return { ok: true };
}

// ── 主打商品付費刊登 (featuredListings) ────────────────────────────────────

// 各時段預設收費（HKD）— 程式碼預設值，可被 siteSettings 覆蓋
export const FEATURED_TIER_PRICES: Record<string, number> = {
  day1: 30,  // 24 小時
  day3: 70,  // 3 天
  day7: 120, // 7 天
};

export const FEATURED_TIER_HOURS: Record<string, number> = {
  day1: 24,
  day3: 72,
  day7: 168,
};

export const FEATURED_TIER_LABELS: Record<string, string> = {
  day1: "24 小時",
  day3: "3 天",
  day7: "7 天",
};

/** 最多同時主打位數（預設） */
export const MAX_FEATURED_SLOTS = 10;

export interface FeaturedTierConfig {
  tier: string;
  label: string;
  price: number;
  hours: number;
}

export interface FeaturedConfig {
  tiers: FeaturedTierConfig[];
  maxSlots: number;
}

/** 從 siteSettings 讀取主打方案設定（找不到則用程式碼預設） */
export async function getFeaturedConfig(): Promise<FeaturedConfig> {
  const s = await getAllSiteSettings();
  const tiers: FeaturedTierConfig[] = ['day1', 'day3', 'day7'].map((tier) => ({
    tier,
    label: s[`featured.${tier}.label`] ?? FEATURED_TIER_LABELS[tier],
    price: parseFloat(s[`featured.${tier}.price`] ?? String(FEATURED_TIER_PRICES[tier])),
    hours: parseInt(s[`featured.${tier}.hours`] ?? String(FEATURED_TIER_HOURS[tier]), 10),
  }));
  const maxSlots = parseInt(s['featured.maxSlots'] ?? String(MAX_FEATURED_SLOTS), 10);
  return { tiers, maxSlots };
}

/** 管理員：更新主打方案設定到 siteSettings */
export async function updateFeaturedConfig(config: FeaturedConfig): Promise<boolean> {
  try {
    for (const t of config.tiers) {
      await setSiteSetting(`featured.${t.tier}.label`, t.label);
      await setSiteSetting(`featured.${t.tier}.price`, String(t.price));
      await setSiteSetting(`featured.${t.tier}.hours`, String(t.hours));
    }
    await setSiteSetting('featured.maxSlots', String(config.maxSlots));
    return true;
  } catch {
    return false;
  }
}

let _featuredTableChecked = false;
async function ensureFeaturedListingsTable() {
  if (_featuredTableChecked) return;
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS featuredListings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        merchantId INT NOT NULL,
        productId INT NOT NULL,
        productTitle VARCHAR(200) NOT NULL,
        merchantName VARCHAR(100) NOT NULL,
        tier ENUM('day1','day3','day7') NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        status ENUM('active','queued','expired','cancelled') NOT NULL DEFAULT 'active',
        startAt TIMESTAMP NULL,
        endAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // 遷移：舊版 startAt/endAt 可能為 NOT NULL，此處容錯處理
    try { await db.execute(sql`ALTER TABLE featuredListings MODIFY startAt TIMESTAMP NULL`); } catch {}
    try { await db.execute(sql`ALTER TABLE featuredListings MODIFY endAt TIMESTAMP NULL`); } catch {}
    try { await db.execute(sql`ALTER TABLE featuredListings MODIFY status ENUM('active','queued','expired','cancelled') NOT NULL DEFAULT 'active'`); } catch {}
    _featuredTableChecked = true;
  } catch (e) {
    console.error('[featuredListings] ensureTable error:', e);
  }
}

/** 內部：將排隊中的記錄依序升為 active（填滿空出的位子） */
async function promoteFeaturedQueue(db: any, cfg?: FeaturedConfig): Promise<void> {
  try {
    const config = cfg ?? await getFeaturedConfig();
    const maxSlots = config.maxSlots;
    // 計算現在 active 數
    const activeRes = await db.execute(sql`
      SELECT COUNT(*) AS cnt FROM featuredListings WHERE status = 'active' AND endAt > NOW()
    `);
    const activeCount = parseInt(String(((activeRes[0] as any[])[0] as any)?.cnt ?? 0));
    const freeSlots = maxSlots - activeCount;
    if (freeSlots <= 0) return;

    // 取最早排隊的若干筆（先到先得）
    const queuedRes = await db.execute(sql`
      SELECT * FROM featuredListings WHERE status = 'queued' ORDER BY createdAt ASC LIMIT ${freeSlots}
    `);
    const queued = (queuedRes[0] as any[]) ?? [];

    for (const q of queued) {
      const tierCfg = config.tiers.find(t => t.tier === q.tier);
      const hours = tierCfg?.hours ?? FEATURED_TIER_HOURS[q.tier as string] ?? 24;

      // 費用已在排隊時預扣，升格時直接啟動，不再重複扣費
      const endAt = new Date(Date.now() + hours * 60 * 60 * 1000);
      await db.execute(sql`
        UPDATE featuredListings SET status = 'active', startAt = NOW(), endAt = ${endAt}
        WHERE id = ${q.id}
      `);
    }
  } catch (e) {
    console.error('[promoteFeaturedQueue] error:', e);
  }
}

/** 商戶申請主打：扣保證金 + 建記錄（有位即啟動，滿則排隊）*/
export async function createFeaturedListing(
  merchantId: number,
  productId: number,
  productTitle: string,
  merchantName: string,
  tier: 'day1' | 'day3' | 'day7',
): Promise<{ ok: boolean; error?: string; queued?: boolean; queuePosition?: number; listing?: any }> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return { ok: false, error: 'DB unavailable' };

  // 讀取動態設定（可在管理後台更改）
  const config = await getFeaturedConfig();
  const tierCfg = config.tiers.find(t => t.tier === tier);
  const amount = tierCfg?.price ?? FEATURED_TIER_PRICES[tier];
  const hours = tierCfg?.hours ?? FEATURED_TIER_HOURS[tier];
  const tierLabel = tierCfg?.label ?? FEATURED_TIER_LABELS[tier];

  // 檢查保證金是否足夠
  const deposit = await getOrCreateSellerDeposit(merchantId);
  if (!deposit) return { ok: false, error: '無法讀取保證金記錄' };
  const balance = parseFloat(deposit.balance.toString());
  if (balance < amount) return { ok: false, error: `保證金不足，需要 HK$${amount}，目前餘額 HK$${balance.toFixed(2)}` };

  // 先過期到期的 active，再升級排隊中的
  await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE status = 'active' AND endAt <= NOW()`);
  await promoteFeaturedQueue(db, config);

  // 檢查此商品是否已有進行中或排隊的主打
  const existing = await db.execute(sql`
    SELECT id FROM featuredListings
    WHERE productId = ${productId} AND status IN ('active','queued')
    LIMIT 1
  `);
  if ((existing[0] as any[]).length > 0) return { ok: false, error: '此商品已有進行中或排隊中的主打刊登' };

  // 檢查 active 是否已達上限
  const activeRes = await db.execute(sql`
    SELECT COUNT(*) AS cnt FROM featuredListings WHERE status = 'active' AND endAt > NOW()
  `);
  const activeCount = parseInt(String(((activeRes[0] as any[])[0] as any)?.cnt ?? 0));
  const hasSlot = activeCount < config.maxSlots;

  if (hasSlot) {
    // 有空位：立即扣費並啟動
    await deductCommission(merchantId, amount, 0, `主打商品刊登費（${tierLabel}）：${productTitle}`);
    const endAt = new Date(Date.now() + hours * 60 * 60 * 1000);
    await db.execute(sql`
      INSERT INTO featuredListings (merchantId, productId, productTitle, merchantName, tier, amount, status, startAt, endAt)
      VALUES (${merchantId}, ${productId}, ${productTitle}, ${merchantName}, ${tier}, ${amount}, 'active', NOW(), ${endAt})
    `);
    const newRows = await db.execute(sql`SELECT * FROM featuredListings WHERE merchantId = ${merchantId} ORDER BY id DESC LIMIT 1`);
    const listing = ((newRows[0] as any[])[0]) ?? null;
    return { ok: true, queued: false, listing };
  } else {
    // 已滿：立即扣費後加入排隊（確保升格時無需再扣，排隊取消時原額退回）
    await deductCommission(merchantId, amount, 0, `主打商品刊登費（${tierLabel}，排隊預扣）：${productTitle}`);
    await db.execute(sql`
      INSERT INTO featuredListings (merchantId, productId, productTitle, merchantName, tier, amount, status, startAt, endAt)
      VALUES (${merchantId}, ${productId}, ${productTitle}, ${merchantName}, ${tier}, ${amount}, 'queued', NULL, NULL)
    `);
    // 計算排隊位置
    const posRes = await db.execute(sql`
      SELECT COUNT(*) AS pos FROM featuredListings WHERE status = 'queued'
    `);
    const queuePosition = parseInt(String(((posRes[0] as any[])[0] as any)?.pos ?? 1));
    const newRows = await db.execute(sql`SELECT * FROM featuredListings WHERE merchantId = ${merchantId} ORDER BY id DESC LIMIT 1`);
    const listing = ((newRows[0] as any[])[0]) ?? null;
    return { ok: true, queued: true, queuePosition, listing };
  }
}

/** 首頁用：取得所有進行中的主打（含商品詳情），按 endAt 升序 */
export async function getActiveFeaturedListings(): Promise<any[]> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return [];
  try {
    // 先過期舊記錄，再升級排隊
    await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE status = 'active' AND endAt <= NOW()`);
    await promoteFeaturedQueue(db);

    const rows = await db.execute(sql`
      SELECT fl.*, mp.price, mp.currency, mp.images, mp.whatsapp, mp.stock, mp.status AS productStatus
      FROM featuredListings fl
      JOIN merchantProducts mp ON fl.productId = mp.id
      WHERE fl.status = 'active' AND fl.endAt > NOW() AND mp.status = 'active' AND mp.stock > 0
      ORDER BY fl.endAt ASC
    `);
    const rowsArr = (Array.isArray(rows) && Array.isArray((rows as any)[0]))
      ? (rows as any)[0] as any[]
      : rows as any[];
    return rowsArr ?? [];
  } catch (e) {
    console.error('[getActiveFeaturedListings] error:', e);
    return [];
  }
}

/** 取得目前主打位狀態（公開） */
export async function getFeaturedSlotStatus(): Promise<{ active: number; queued: number; maxSlots: number }> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  const config = await getFeaturedConfig();
  if (!db) return { active: 0, queued: 0, maxSlots: config.maxSlots };
  try {
    await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE status = 'active' AND endAt <= NOW()`);
    await promoteFeaturedQueue(db, config);
    const res = await db.execute(sql`
      SELECT
        SUM(status = 'active') AS active,
        SUM(status = 'queued') AS queued
      FROM featuredListings
    `);
    const row = ((res[0] as any[])[0]) as any;
    return {
      active: parseInt(String(row?.active ?? 0)),
      queued: parseInt(String(row?.queued ?? 0)),
      maxSlots: config.maxSlots,
    };
  } catch { return { active: 0, queued: 0, maxSlots: config.maxSlots }; }
}

/** 商戶自己的主打記錄（含排隊位置） */
export async function getMerchantFeaturedListings(merchantId: number): Promise<any[]> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return [];
  try {
    await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE status = 'active' AND endAt <= NOW()`);
    await promoteFeaturedQueue(db);
    const rows = await db.execute(sql`
      SELECT * FROM featuredListings WHERE merchantId = ${merchantId} ORDER BY createdAt DESC LIMIT 50
    `);
    const items = (rows[0] as any[]) ?? [];

    // 為每個 queued 記錄附加排隊位置
    const allQueued = await db.execute(sql`
      SELECT id FROM featuredListings WHERE status = 'queued' ORDER BY createdAt ASC
    `);
    const queuedIds: number[] = ((allQueued[0] as any[]) ?? []).map((r: any) => r.id);
    return items.map((item: any) => ({
      ...item,
      queuePosition: item.status === 'queued' ? queuedIds.indexOf(item.id) + 1 : null,
    }));
  } catch { return []; }
}

/** 管理員：所有主打記錄（含排隊） */
export async function getAllFeaturedListings(limit = 100): Promise<any[]> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return [];
  try {
    await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE status = 'active' AND endAt <= NOW()`);
    await promoteFeaturedQueue(db);
    const rows = await db.execute(sql`
      SELECT * FROM featuredListings ORDER BY
        FIELD(status,'active','queued','expired','cancelled'),
        CASE WHEN status = 'queued' THEN createdAt END ASC,
        CASE WHEN status != 'queued' THEN createdAt END DESC
      LIMIT ${limit}
    `);
    return (rows[0] as any[]) ?? [];
  } catch { return []; }
}

/** 商品售出／下架／刪除時，自動處理主打刊登：
 *  - active → expired（不退費，商品已售出）並提升排隊
 *  - queued → cancelled 並退全費（從未刊登，不應扣費）
 */
export async function autoExpireFeaturedForProduct(productId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await ensureFeaturedListingsTable();
    const rows = await db.execute(sql`
      SELECT id, status, amount, merchantId, tier, productTitle
      FROM featuredListings
      WHERE productId = ${productId} AND status IN ('active','queued')
    `);
    const listings: any[] = Array.isArray((rows as any)[0]) ? (rows as any)[0] : (rows as any);
    if (!listings || listings.length === 0) return;
    for (const l of listings) {
      if (l.status === 'queued') {
        await db.execute(sql`UPDATE featuredListings SET status = 'cancelled' WHERE id = ${l.id}`);
        const amount = parseFloat(l.amount ?? '0');
        if (amount > 0) {
          try {
            await refundCommission(l.merchantId, amount, 0, `主打退款（商品售出/下架）：${l.productTitle}`, 0);
          } catch (e) { console.error('[autoExpireFeaturedForProduct] refund queued failed', e); }
        }
      } else {
        // active → expired（不退費）
        await db.execute(sql`UPDATE featuredListings SET status = 'expired' WHERE id = ${l.id}`);
      }
    }
    // 如有 active 被過期，嘗試升級排隊
    await promoteFeaturedQueue(db);
  } catch (e) {
    console.error('[autoExpireFeaturedForProduct] error', e);
  }
}

/** 管理員/商戶：取消主打 */
export async function cancelFeaturedListing(
  id: number,
  adminId: number,
  allowMerchantCancel = false,
  requesterId?: number,
): Promise<{ ok: boolean; error?: string; wasQueued?: boolean; refundAmount?: number }> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return { ok: false, error: 'DB unavailable' };

  const rows = await db.execute(sql`SELECT * FROM featuredListings WHERE id = ${id} LIMIT 1`);
  const listing = ((rows[0] as any[])[0]) as any;
  if (!listing) return { ok: false, error: '記錄不存在' };
  if (!['active', 'queued'].includes(listing.status)) return { ok: false, error: '此主打已結束，無法取消' };

  // 商戶只能取消自己的
  if (allowMerchantCancel && requesterId && listing.merchantId !== requesterId) {
    return { ok: false, error: '只能取消自己的主打' };
  }

  await db.execute(sql`UPDATE featuredListings SET status = 'cancelled' WHERE id = ${id}`);

  // 退費規則：
  // - queued 狀態：費用已在排隊時預扣，取消時原額退回保證金
  // - active 狀態：費用已扣且已開始使用，取消不退費
  let refundAmount = 0;
  if (listing.status === 'queued') {
    const amount = parseFloat(listing.amount ?? '0');
    if (amount > 0) {
      try {
        await refundCommission(
          listing.merchantId,
          amount,
          0,
          `主打商品取消排隊退款（${listing.tier}）：${listing.productTitle}`,
          0,
        );
        refundAmount = amount;
      } catch (e) {
        console.error('[cancelFeaturedListing] refund failed for id', id, e);
      }
    }
  }

  // 空出位子後嘗試升級排隊
  if (listing.status === 'active') {
    await promoteFeaturedQueue(db);
  }

  return { ok: true, wasQueued: listing.status === 'queued', refundAmount };
}

/** 管理員：一鍵清除所有進行中及排隊中的主打（維護用），不退費 */
export async function purgeActiveFeaturedListings(): Promise<{ cleared: number }> {
  await ensureFeaturedListingsTable();
  const db = await getDb();
  if (!db) return { cleared: 0 };
  try {
    // Count total before delete
    const countRes = await db.execute(sql`SELECT COUNT(*) AS cnt FROM featuredListings`);
    const cleared = Number((countRes as any)?.[0]?.[0]?.cnt ?? (countRes as any)?.[0]?.cnt ?? 0);
    // Delete ALL records unconditionally
    await db.execute(sql`DELETE FROM featuredListings`);
    return { cleared };
  } catch (e) {
    console.error('[purgeActiveFeaturedListings] error:', e);
    return { cleared: 0 };
  }
}

// ═══════════════════════════════════════════════════════════════
// 廣告橫幅 (Ad Banners)
// ═══════════════════════════════════════════════════════════════

export async function ensureAdBannersTable(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS ad_banners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        targetType ENUM('guest','member','merchant') NOT NULL,
        slot INT NOT NULL,
        title VARCHAR(200),
        body TEXT,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_type_slot (targetType, slot)
      )
    `);
  } catch (e) {
    console.error('[ad_banners] ensureTable error:', e);
  }
}

export type AdTargetType = 'guest' | 'member' | 'merchant';

export async function getAdBanners(targetType: AdTargetType): Promise<{ slot: number; title: string | null; body: string | null }[]> {
  await ensureAdBannersTable();
  const db = await getDb();
  if (!db) return [];
  try {
    const rows = await db.execute(sql`SELECT slot, title, body FROM ad_banners WHERE targetType = ${targetType} ORDER BY slot`);
    return (rows[0] as any[]).map((r: any) => ({ slot: r.slot, title: r.title ?? null, body: r.body ?? null }));
  } catch { return []; }
}

export async function getAllAdBanners(): Promise<{ targetType: string; slot: number; title: string | null; body: string | null }[]> {
  await ensureAdBannersTable();
  const db = await getDb();
  if (!db) return [];
  try {
    const rows = await db.execute(sql`SELECT targetType, slot, title, body FROM ad_banners ORDER BY targetType, slot`);
    return (rows[0] as any[]).map((r: any) => ({ targetType: r.targetType, slot: r.slot, title: r.title ?? null, body: r.body ?? null }));
  } catch { return []; }
}

export async function upsertAdBanner(targetType: AdTargetType, slot: number, title: string | null, body: string | null): Promise<boolean> {
  await ensureAdBannersTable();
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`
      INSERT INTO ad_banners (targetType, slot, title, body)
      VALUES (${targetType}, ${slot}, ${title}, ${body})
      ON DUPLICATE KEY UPDATE title = ${title}, body = ${body}
    `);
    return true;
  } catch (e) {
    console.error('[ad_banners] upsert error:', e);
    return false;
  }
}

// ─── Coin Analysis History ─────────────────────────────────────────────────────
async function ensureCoinAnalysisHistoryTable(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS coinAnalysisHistory (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL,
        coinName VARCHAR(255),
        coinType VARCHAR(64),
        coinCountry VARCHAR(128),
        analysisData TEXT NOT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
        INDEX idx_userId (userId)
      )
    `);
  } catch { /* already exists */ }
  try {
    await db.execute(sql`ALTER TABLE coinAnalysisHistory ADD COLUMN imageUrl VARCHAR(1024) NULL`);
  } catch { /* column already exists */ }
}

export async function saveCoinAnalysisHistory(
  userId: number,
  data: { coinName?: string; coinType?: string; coinCountry?: string; analysisData: string; imageUrl?: string }
): Promise<number | null> {
  await ensureCoinAnalysisHistoryTable();
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db.execute(sql`
      INSERT INTO coinAnalysisHistory (userId, coinName, coinType, coinCountry, analysisData, imageUrl)
      VALUES (${userId}, ${data.coinName ?? null}, ${data.coinType ?? null}, ${data.coinCountry ?? null}, ${data.analysisData}, ${data.imageUrl ?? null})
    `);
    return (result[0] as any).insertId ?? null;
  } catch (e) {
    console.error('[coinAnalysis] save history error:', e);
    return null;
  }
}

export async function updateCoinAnalysisHistoryImage(id: number, userId: number, imageUrl: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`UPDATE coinAnalysisHistory SET imageUrl = ${imageUrl} WHERE id = ${id} AND userId = ${userId}`);
    return true;
  } catch { return false; }
}

export async function getUserCoinAnalysisHistory(userId: number, limit = 20): Promise<any[]> {
  await ensureCoinAnalysisHistoryTable();
  const db = await getDb();
  if (!db) return [];
  try {
    const rows = await db.execute(sql`
      SELECT id, userId, coinName, coinType, coinCountry, analysisData, imageUrl, createdAt
      FROM coinAnalysisHistory
      WHERE userId = ${userId}
      ORDER BY createdAt DESC
      LIMIT ${limit}
    `);
    return (rows[0] as any[]).map((r: any) => ({
      id: r.id,
      coinName: r.coinName,
      coinType: r.coinType,
      coinCountry: r.coinCountry,
      analysisData: r.analysisData,
      imageUrl: r.imageUrl ?? null,
      createdAt: r.createdAt,
    }));
  } catch { return []; }
}

export async function deleteCoinAnalysisHistory(id: number, userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`DELETE FROM coinAnalysisHistory WHERE id = ${id} AND userId = ${userId}`);
    return true;
  } catch { return false; }
}

export async function searchRelatedAuctions(keywords: string[], limit = 6): Promise<any[]> {
  const db = await getDb();
  if (!db || keywords.length === 0) return [];
  try {
    const kw = keywords.filter(Boolean).slice(0, 3).join(' ');
    if (!kw.trim()) return [];
    const parts = kw.split(/\s+/).filter(p => p.length >= 2).slice(0, 3);
    if (parts.length === 0) return [];
    const conditions = parts.map(() => `(a.title LIKE ? OR a.description LIKE ?)`).join(' OR ');
    const params: string[] = [];
    parts.forEach(p => { params.push(`%${p}%`); params.push(`%${p}%`); });
    const pool = await getRawPool();
    if (!pool) return [];
    const [rows]: any = await pool.execute(
      `SELECT a.id, a.title, a.currentPrice, a.startingPrice, a.currency, a.endTime, a.status, a.category,
              (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY displayOrder LIMIT 1) as thumbUrl
       FROM auctions a
       WHERE a.status = 'active' AND (${conditions})
       ORDER BY a.createdAt DESC
       LIMIT ?`,
      [...params, limit]
    );
    return rows.map((r: any) => ({
      id: r.id,
      title: r.title,
      currentPrice: r.currentPrice,
      startingPrice: r.startingPrice,
      currency: r.currency ?? 'HKD',
      endTime: r.endTime,
      category: r.category,
      thumbUrl: r.thumbUrl ?? null,
    }));
  } catch (e) {
    console.error('[coinAnalysis] searchRelated error:', e);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 拍賣私密聊天室 (1:1 between bidder + merchant)
// ═══════════════════════════════════════════════════════════════════════════

/** 取得或建立聊天室。bidder 開新 chat 用。返回 room + isNew flag。 */
export async function getOrCreateChatRoom(
  auctionId: number,
  bidderId: number,
  merchantId: number,
): Promise<{ room: AuctionChatRoom; isNew: boolean } | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const existing = await db
      .select()
      .from(auctionChatRooms)
      .where(and(eq(auctionChatRooms.auctionId, auctionId), eq(auctionChatRooms.bidderId, bidderId)))
      .limit(1);
    if (existing.length > 0) {
      return { room: existing[0], isNew: false };
    }
    await db.insert(auctionChatRooms).values({ auctionId, bidderId, merchantId });
    const created = await db
      .select()
      .from(auctionChatRooms)
      .where(and(eq(auctionChatRooms.auctionId, auctionId), eq(auctionChatRooms.bidderId, bidderId)))
      .limit(1);
    return { room: created[0], isNew: true };
  } catch (e) {
    console.error('[chat] getOrCreateChatRoom error:', e);
    return null;
  }
}

export async function getChatRoomById(roomId: number): Promise<AuctionChatRoom | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db.select().from(auctionChatRooms).where(eq(auctionChatRooms.id, roomId)).limit(1);
    return rows[0] ?? null;
  } catch (e) {
    console.error('[chat] getChatRoomById error:', e);
    return null;
  }
}

/** 列出我參與嘅所有聊天室 (作為 bidder 或 merchant)，附拍賣資料 + 對方資料。 */
export async function listMyChatRooms(userId: number): Promise<Array<{
  id: number;
  auctionId: number;
  auctionTitle: string;
  auctionThumbUrl: string | null;
  auctionStatus: string;
  auctionEndTime: Date | null;
  /** 已結拍時嘅成交價（current_price），未結拍都會帶埋畀前端顯示 */
  auctionCurrentPrice: string | number | null;
  auctionCurrency: string | null;
  /** 後端計嘅是否已結（status === 'ended' 或 endTime < now） */
  auctionEnded: boolean;
  myRole: 'bidder' | 'merchant';
  otherUserId: number;
  otherUserName: string | null;
  otherUserPhotoUrl: string | null;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: Date;
  isArchived: number;
}>> {
  try {
    const pool = await getRawPool();
    if (!pool) return [];
    const [rows]: any = await pool.execute(
      `SELECT
         r.id, r.auctionId, r.bidderId, r.merchantId, r.bidderUnreadCount, r.merchantUnreadCount,
         r.lastMessagePreview, r.lastMessageAt, r.isArchived,
         a.title as auctionTitle, a.status as auctionStatus,
         a.endTime as auctionEndTime, a.currentPrice as auctionCurrentPrice, a.currency as auctionCurrency,
         CASE WHEN a.id IS NOT NULL THEN (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY displayOrder LIMIT 1) ELSE NULL END as auctionThumbUrl,
         CASE WHEN r.bidderId = ? THEN r.merchantId ELSE r.bidderId END as otherUserId,
         u.name as otherUserName, u.photoUrl as otherUserPhotoUrl
       FROM auctionChatRooms r
       LEFT JOIN auctions a ON a.id = r.auctionId
       LEFT JOIN users u ON u.id = (CASE WHEN r.bidderId = ? THEN r.merchantId ELSE r.bidderId END)
       WHERE (r.bidderId = ? OR r.merchantId = ?)
         AND (
           (r.bidderId = ? AND r.bidderDeleted = 0) OR
           (r.merchantId = ? AND r.merchantDeleted = 0)
         )
         AND EXISTS (SELECT 1 FROM auctionChatMessages m WHERE m.roomId = r.id)
         AND (
           r.auctionId < 0
           OR a.id IS NULL
           OR NOT (a.status = 'ended' OR (a.endTime IS NOT NULL AND a.endTime < NOW()))
           OR a.createdBy = ?
           OR a.highestBidderId = ?
         )
       ORDER BY r.lastMessageAt DESC`,
      [userId, userId, userId, userId, userId, userId, userId, userId],
    );
    const now = Date.now();
    return rows.map((r: any) => {
      const isCardTrade = Number(r.auctionId) < 0;
      const endMs = r.auctionEndTime ? new Date(r.auctionEndTime).getTime() : null;
      const ended = !isCardTrade && (r.auctionStatus === 'ended' || (endMs !== null && endMs < now));
      return {
        id: r.id,
        auctionId: r.auctionId,
        auctionTitle: isCardTrade ? '卡牌交易洽購' : (r.auctionTitle ?? '對話'),
        auctionThumbUrl: r.auctionThumbUrl ?? null,
        auctionStatus: isCardTrade ? 'active' : (r.auctionStatus ?? 'active'),
        auctionEndTime: r.auctionEndTime ?? null,
        auctionCurrentPrice: r.auctionCurrentPrice ?? null,
        auctionCurrency: r.auctionCurrency ?? null,
        auctionEnded: ended,
        myRole: r.bidderId === userId ? 'bidder' : 'merchant',
        otherUserId: r.otherUserId,
        otherUserName: r.otherUserName,
        otherUserPhotoUrl: r.otherUserPhotoUrl,
        unreadCount: r.bidderId === userId ? r.bidderUnreadCount : r.merchantUnreadCount,
        lastMessagePreview: r.lastMessagePreview,
        lastMessageAt: r.lastMessageAt,
        isArchived: r.isArchived,
      };
    });
  } catch (e) {
    console.error('[chat] listMyChatRooms error:', e);
    return [];
  }
}

export async function listChatMessages(roomId: number, limit: number = 100): Promise<AuctionChatMessage[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const rows = await db
      .select()
      .from(auctionChatMessages)
      .where(eq(auctionChatMessages.roomId, roomId))
      .orderBy(desc(auctionChatMessages.createdAt))
      .limit(limit);
    return rows.reverse(); // 由舊到新顯示
  } catch (e) {
    console.error('[chat] listChatMessages error:', e);
    return [];
  }
}

export async function insertChatMessage(input: {
  roomId: number;
  senderId: number;
  senderRole: 'bidder' | 'merchant' | 'system';
  messageType?: 'text' | 'image' | 'broadcast';
  content?: string | null;
  imageUrl?: string | null;
}): Promise<AuctionChatMessage | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const messageType = input.messageType ?? 'text';
    await db.insert(auctionChatMessages).values({
      roomId: input.roomId,
      senderId: input.senderId,
      senderRole: input.senderRole,
      messageType,
      content: input.content ?? null,
      imageUrl: input.imageUrl ?? null,
    });
    // 取出剛建立嘅 message
    const created = await db
      .select()
      .from(auctionChatMessages)
      .where(eq(auctionChatMessages.roomId, input.roomId))
      .orderBy(desc(auctionChatMessages.id))
      .limit(1);
    const msg = created[0];

    // 更新 room 嘅 lastMessage + 對方 unread count
    const preview = messageType === 'image'
      ? '[圖片]'
      : messageType === 'broadcast'
        ? `[廣播] ${(input.content ?? '').slice(0, 100)}`
        : (input.content ?? '').slice(0, 100);

    if (input.senderRole === 'bidder') {
      await db
        .update(auctionChatRooms)
        .set({
          lastMessagePreview: preview,
          lastMessageAt: new Date(),
          merchantUnreadCount: sql`${auctionChatRooms.merchantUnreadCount} + 1`,
        })
        .where(eq(auctionChatRooms.id, input.roomId));
    } else if (input.senderRole === 'merchant') {
      await db
        .update(auctionChatRooms)
        .set({
          lastMessagePreview: preview,
          lastMessageAt: new Date(),
          bidderUnreadCount: sql`${auctionChatRooms.bidderUnreadCount} + 1`,
        })
        .where(eq(auctionChatRooms.id, input.roomId));
    } else {
      // system message — 唔加未讀
      await db
        .update(auctionChatRooms)
        .set({ lastMessagePreview: preview, lastMessageAt: new Date() })
        .where(eq(auctionChatRooms.id, input.roomId));
    }
    return msg;
  } catch (e) {
    console.error('[chat] insertChatMessage error:', e);
    return null;
  }
}

/** 標記聊天室為已讀（對應角色嘅 unreadCount 歸零）。 */
export async function markChatRoomRead(roomId: number, userId: number): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    const room = await getChatRoomById(roomId);
    if (!room) return false;
    if (room.bidderId === userId) {
      await db.update(auctionChatRooms).set({ bidderUnreadCount: 0 }).where(eq(auctionChatRooms.id, roomId));
    } else if (room.merchantId === userId) {
      await db.update(auctionChatRooms).set({ merchantUnreadCount: 0 }).where(eq(auctionChatRooms.id, roomId));
    } else {
      return false;
    }
    // 順帶將 messages.isRead 設為 1
    await db
      .update(auctionChatMessages)
      .set({ isRead: 1 })
      .where(and(eq(auctionChatMessages.roomId, roomId), ne(auctionChatMessages.senderId, userId)));
    return true;
  } catch (e) {
    console.error('[chat] markChatRoomRead error:', e);
    return false;
  }
}

/** 我嘅總未讀訊息數（all rooms 加埋）。 */
export async function getMyChatUnreadTotal(userId: number): Promise<number> {
  try {
    const pool = await getRawPool();
    if (!pool) return 0;
    const [rows]: any = await pool.execute(
      `SELECT COALESCE(SUM(
         CASE WHEN r.bidderId = ? THEN r.bidderUnreadCount
              WHEN r.merchantId = ? THEN r.merchantUnreadCount
              ELSE 0 END), 0) as total
       FROM auctionChatRooms r
       LEFT JOIN auctions a ON a.id = r.auctionId
       WHERE (r.bidderId = ? OR r.merchantId = ?)
         AND (
           r.auctionId < 0
           OR a.id IS NULL
           OR NOT (a.status = 'ended' OR (a.endTime IS NOT NULL AND a.endTime < NOW()))
           OR a.createdBy = ?
           OR a.highestBidderId = ?
         )`,
      [userId, userId, userId, userId, userId, userId],
    );
    return Number(rows[0]?.total ?? 0);
  } catch (e) {
    console.error('[chat] getMyChatUnreadTotal error:', e);
    return 0;
  }
}

/** 商戶廣播：一鍵向某拍賣所有曾出價買家發送訊息（建立 room if 不存在）。 */
export async function broadcastToBidders(
  auctionId: number,
  merchantId: number,
  message: string,
): Promise<{ sent: number; rooms: number[] }> {
  try {
    const bidders = await getBiddersForAuction(auctionId);
    const rooms: number[] = [];
    let sent = 0;
    for (const b of bidders) {
      if (b.userId === merchantId) continue; // 唔發畀自己
      const result = await getOrCreateChatRoom(auctionId, b.userId, merchantId);
      if (!result) continue;
      const msg = await insertChatMessage({
        roomId: result.room.id,
        senderId: merchantId,
        senderRole: 'merchant',
        messageType: 'broadcast',
        content: message,
      });
      if (msg) {
        sent++;
        rooms.push(result.room.id);
      }
    }
    return { sent, rooms };
  } catch (e) {
    console.error('[chat] broadcastToBidders error:', e);
    return { sent: 0, rooms: [] };
  }
}

/**
 * 清理已結拍超過 N 日嘅聊天室（admin cleanup task）。
 *
 * 原則：只清理 auction 已 ended 並且結拍時間 + 保留期已過嘅 chat rooms。
 * 進行中嘅拍賣對話絕對唔會被誤刪，無論幾耐冇新訊息。
 *
 * 條件：
 *   - JOIN auctions 表
 *   - auction.status = 'ended' OR auction.endTime < NOW (時間到自動結拍)
 *   - auction.endTime < NOW() - INTERVAL ? DAY (結拍超過 N 日)
 */
export async function purgeOldChatRooms(daysOld: number): Promise<{ rooms: number; messages: number }> {
  try {
    const pool = await getRawPool();
    if (!pool) return { rooms: 0, messages: 0 };
    const [oldRooms]: any = await pool.execute(
      `SELECT r.id FROM auctionChatRooms r
       INNER JOIN auctions a ON a.id = r.auctionId
       WHERE (a.status = 'ended' OR a.endTime < NOW())
         AND a.endTime IS NOT NULL
         AND a.endTime < DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [daysOld],
    );
    if (oldRooms.length === 0) return { rooms: 0, messages: 0 };
    const ids = oldRooms.map((r: any) => r.id);
    const [msgRes]: any = await pool.query(
      `DELETE FROM auctionChatMessages WHERE roomId IN (?)`,
      [ids],
    );
    const [roomRes]: any = await pool.query(
      `DELETE FROM auctionChatRooms WHERE id IN (?)`,
      [ids],
    );
    return { rooms: roomRes.affectedRows ?? 0, messages: msgRes.affectedRows ?? 0 };
  } catch (e) {
    console.error('[chat] purgeOldChatRooms error:', e);
    return { rooms: 0, messages: 0 };
  }
}

/** 取得用戶當前 memberLevel（用於 silver+ gate check）。 */
export async function getUserMemberLevel(userId: number): Promise<string | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db.select({ memberLevel: users.memberLevel }).from(users).where(eq(users.id, userId)).limit(1);
    return rows[0]?.memberLevel ?? null;
  } catch (e) {
    console.error('[chat] getUserMemberLevel error:', e);
    return null;
  }
}

/** 商戶上次廣播時間（用於 1/小時 rate limit check）。 */
export async function getMerchantLastBroadcastAt(auctionId: number, merchantId: number): Promise<Date | null> {
  try {
    const pool = await getRawPool();
    if (!pool) return null;
    const [rows]: any = await pool.execute(
      `SELECT MAX(m.createdAt) as lastAt
       FROM auctionChatMessages m
       JOIN auctionChatRooms r ON r.id = m.roomId
       WHERE r.auctionId = ? AND r.merchantId = ? AND m.senderId = ? AND m.messageType = 'broadcast'`,
      [auctionId, merchantId, merchantId],
    );
    const ts = rows[0]?.lastAt;
    return ts ? new Date(ts) : null;
  } catch (e) {
    console.error('[chat] getMerchantLastBroadcastAt error:', e);
    return null;
  }
}

// ─── 訊息表情 Reaction ────────────────────────────────────────────────────────

/** Toggle reaction：已存在則移除，否則加入。回傳最新狀態 (added=true 表示加咗)。 */
export async function toggleMessageReaction(messageId: number, userId: number, emoji: string): Promise<{ added: boolean; roomId: number | null }> {
  const db = await getDb();
  if (!db) return { added: false, roomId: null };
  try {
    // 取訊息所在 roomId（亦做存在性 check）
    const msgRows = await db
      .select({ roomId: auctionChatMessages.roomId })
      .from(auctionChatMessages)
      .where(eq(auctionChatMessages.id, messageId))
      .limit(1);
    const roomId = msgRows[0]?.roomId ?? null;
    if (roomId == null) return { added: false, roomId: null };

    const existing = await db
      .select()
      .from(auctionChatMessageReactions)
      .where(and(
        eq(auctionChatMessageReactions.messageId, messageId),
        eq(auctionChatMessageReactions.userId, userId),
        eq(auctionChatMessageReactions.emoji, emoji),
      ))
      .limit(1);

    if (existing.length > 0) {
      await db
        .delete(auctionChatMessageReactions)
        .where(eq(auctionChatMessageReactions.id, existing[0].id));
      return { added: false, roomId };
    }
    await db.insert(auctionChatMessageReactions).values({
      messageId,
      roomId,
      userId,
      emoji,
    });
    return { added: true, roomId };
  } catch (e) {
    console.error('[chat] toggleMessageReaction error:', e);
    return { added: false, roomId: null };
  }
}

/** 取一個 room 內所有 reactions（畀 getRoom 用）。 */
export async function listReactionsForRoom(roomId: number): Promise<AuctionChatMessageReaction[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const rows = await db
      .select()
      .from(auctionChatMessageReactions)
      .where(eq(auctionChatMessageReactions.roomId, roomId));
    return rows;
  } catch (e) {
    console.error('[chat] listReactionsForRoom error:', e);
    return [];
  }
}

/** 取一條 message 嘅最新 reactions（畀 toggle 後用 WS 廣播）。 */
export async function listReactionsForMessage(messageId: number): Promise<AuctionChatMessageReaction[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const rows = await db
      .select()
      .from(auctionChatMessageReactions)
      .where(eq(auctionChatMessageReactions.messageId, messageId));
    return rows;
  } catch (e) {
    console.error('[chat] listReactionsForMessage error:', e);
    return [];
  }
}

// ─── 商戶聊天自動回覆設定 ─────────────────────────────────────────────────────

export async function upsertChatAutoReply(userId: number, enabled: number, message: string | null): Promise<void> {
  await ensureMerchantSettingsTable();
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  await db.execute(sql`
    INSERT INTO merchant_settings (userId, chatAutoReplyEnabled, chatAutoReplyMessage)
    VALUES (${userId}, ${enabled}, ${message})
    ON DUPLICATE KEY UPDATE
      chatAutoReplyEnabled = ${enabled},
      chatAutoReplyMessage = ${message},
      updatedAt = CURRENT_TIMESTAMP
  `);
}

/** 取最近一條由商戶發出（或 system auto-reply）嘅訊息時間，用於 30 分鐘 cooldown。 */
export async function getLastMerchantOrAutoReplyAt(roomId: number, merchantId: number): Promise<Date | null> {
  try {
    const pool = await getRawPool();
    if (!pool) return null;
    const [rows]: any = await pool.execute(
      `SELECT MAX(createdAt) as lastAt FROM auctionChatMessages
       WHERE roomId = ? AND (senderId = ? OR senderRole = 'system')`,
      [roomId, merchantId],
    );
    const ts = rows[0]?.lastAt;
    return ts ? new Date(ts) : null;
  } catch (e) {
    console.error('[chat] getLastMerchantOrAutoReplyAt error:', e);
    return null;
  }
}

// ─── 聊天搜尋 ─────────────────────────────────────────────────────────────────

/** 喺指定 room 內搜尋訊息（roomId 由 caller 預先驗證權限）。 */
export async function searchChatMessagesInRoom(roomId: number, query: string, limit: number = 50): Promise<AuctionChatMessage[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const q = `%${query}%`;
    const rows = await db
      .select()
      .from(auctionChatMessages)
      .where(and(
        eq(auctionChatMessages.roomId, roomId),
        sql`${auctionChatMessages.content} LIKE ${q}`,
      ))
      .orderBy(desc(auctionChatMessages.createdAt))
      .limit(limit);
    return rows;
  } catch (e) {
    console.error('[chat] searchChatMessagesInRoom error:', e);
    return [];
  }
}

/** 跨我所有 rooms 搜尋訊息，回 [{message, roomId, otherUserName, auctionTitle}] */
export async function searchChatMessagesAcrossMyRooms(userId: number, query: string, limit: number = 50): Promise<Array<{
  messageId: number;
  roomId: number;
  content: string | null;
  messageType: string;
  createdAt: Date;
  otherUserName: string | null;
  otherUserPhotoUrl: string | null;
  auctionTitle: string | null;
}>> {
  try {
    const pool = await getRawPool();
    if (!pool) return [];
    const q = `%${query}%`;
    const [rows]: any = await pool.execute(
      `SELECT m.id as messageId, m.roomId, m.content, m.messageType, m.createdAt,
              CASE WHEN r.bidderId = ? THEN um.name ELSE ub.name END as otherUserName,
              CASE WHEN r.bidderId = ? THEN um.photoUrl ELSE ub.photoUrl END as otherUserPhotoUrl,
              a.title as auctionTitle
       FROM auctionChatMessages m
       JOIN auctionChatRooms r ON r.id = m.roomId
       LEFT JOIN auctions a ON a.id = r.auctionId
       LEFT JOIN users ub ON ub.id = r.bidderId
       LEFT JOIN users um ON um.id = r.merchantId
       WHERE (r.bidderId = ? OR r.merchantId = ?)
         AND m.content IS NOT NULL
         AND m.content LIKE ?
         AND (
           r.auctionId < 0
           OR a.id IS NULL
           OR NOT (a.status = 'ended' OR (a.endTime IS NOT NULL AND a.endTime < NOW()))
           OR a.createdBy = ?
           OR a.highestBidderId = ?
         )
       ORDER BY m.createdAt DESC
       LIMIT ?`,
      [userId, userId, userId, userId, q, userId, userId, limit],
    );
    return rows.map((r: any) => ({
      messageId: Number(r.messageId),
      roomId: Number(r.roomId),
      content: r.content ?? null,
      messageType: String(r.messageType ?? 'text'),
      createdAt: new Date(r.createdAt),
      otherUserName: r.otherUserName ?? null,
      otherUserPhotoUrl: r.otherUserPhotoUrl ?? null,
      auctionTitle: r.auctionTitle ?? null,
    }));
  } catch (e) {
    console.error('[chat] searchChatMessagesAcrossMyRooms error:', e);
    return [];
  }
}

// ─── 排價 (price offer) ───────────────────────────────────────────────────
export type ProductOffer = {
  id: number;
  productId: number;
  buyerId: number;
  merchantId: number;
  amount: string;
  currency: string;
  buyerNote: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'expired' | 'purchased';
  merchantResponse: string | null;
  expiresAt: Date | null;
  orderId: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export async function createProductOffer(input: {
  productId: number;
  buyerId: number;
  merchantId: number;
  amount: number;
  currency: string;
  buyerNote?: string | null;
}): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error('DB unavailable');
  const [result] = await db.execute(sql`
    INSERT INTO productOffers (productId, buyerId, merchantId, amount, currency, buyerNote, status)
    VALUES (${input.productId}, ${input.buyerId}, ${input.merchantId}, ${input.amount.toFixed(2)}, ${input.currency}, ${input.buyerNote ?? null}, 'pending')
  `);
  return (result as any).insertId as number;
}

export async function countRecentBuyerOffersForProduct(buyerId: number, productId: number, hoursWindow: number = 24): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [rows]: any = await db.execute(sql`
    SELECT COUNT(*) AS cnt FROM productOffers
    WHERE buyerId = ${buyerId} AND productId = ${productId}
      AND createdAt >= (NOW() - INTERVAL ${hoursWindow} HOUR)
  `);
  const row = Array.isArray(rows) ? rows[0] : rows;
  return Number(row?.cnt ?? 0);
}

export async function getProductOfferById(id: number): Promise<ProductOffer | null> {
  const db = await getDb();
  if (!db) return null;
  const [rows]: any = await db.execute(sql`SELECT * FROM productOffers WHERE id = ${id} LIMIT 1`);
  const r = Array.isArray(rows) ? rows[0] : rows;
  if (!r) return null;
  return {
    id: Number(r.id), productId: Number(r.productId), buyerId: Number(r.buyerId), merchantId: Number(r.merchantId),
    amount: String(r.amount), currency: String(r.currency), buyerNote: r.buyerNote ?? null,
    status: String(r.status) as any, merchantResponse: r.merchantResponse ?? null,
    expiresAt: r.expiresAt ? new Date(r.expiresAt) : null,
    orderId: r.orderId != null ? Number(r.orderId) : null,
    createdAt: new Date(r.createdAt), updatedAt: new Date(r.updatedAt),
  };
}

export async function getActiveBuyerOfferForProduct(buyerId: number, productId: number): Promise<ProductOffer | null> {
  const db = await getDb();
  if (!db) return null;
  const [rows]: any = await db.execute(sql`
    SELECT * FROM productOffers
    WHERE buyerId = ${buyerId} AND productId = ${productId}
      AND (
        status = 'pending'
        OR (status = 'accepted' AND (expiresAt IS NULL OR expiresAt > NOW()))
      )
    ORDER BY createdAt DESC LIMIT 1
  `);
  const r = Array.isArray(rows) ? rows[0] : rows;
  if (!r) return null;
  return {
    id: Number(r.id), productId: Number(r.productId), buyerId: Number(r.buyerId), merchantId: Number(r.merchantId),
    amount: String(r.amount), currency: String(r.currency), buyerNote: r.buyerNote ?? null,
    status: String(r.status) as any, merchantResponse: r.merchantResponse ?? null,
    expiresAt: r.expiresAt ? new Date(r.expiresAt) : null,
    orderId: r.orderId != null ? Number(r.orderId) : null,
    createdAt: new Date(r.createdAt), updatedAt: new Date(r.updatedAt),
  };
}

export async function listOffersForBuyer(buyerId: number): Promise<any[]> {
  const db = await getDb();
  if (!db) return [];
  const [rows]: any = await db.execute(sql`
    SELECT o.*, mp.title AS productTitle, mp.images AS productImages, mp.price AS productListPrice,
           u.name AS merchantName
    FROM productOffers o
    LEFT JOIN merchantProducts mp ON mp.id = o.productId
    LEFT JOIN users u ON u.id = o.merchantId
    WHERE o.buyerId = ${buyerId} AND COALESCE(o.hiddenForBuyer, 0) = 0
    ORDER BY o.createdAt DESC
    LIMIT 200
  `);
  return (Array.isArray(rows) ? rows : []) as any[];
}

export async function listOffersForMerchant(merchantId: number, status?: string): Promise<any[]> {
  const db = await getDb();
  if (!db) return [];
  let rows: any;
  if (status && status !== 'all') {
    [rows] = await db.execute(sql`
      SELECT o.*, mp.title AS productTitle, mp.images AS productImages, mp.price AS productListPrice,
             u.name AS buyerName, u.memberLevel AS buyerMemberLevel
      FROM productOffers o
      LEFT JOIN merchantProducts mp ON mp.id = o.productId
      LEFT JOIN users u ON u.id = o.buyerId
      WHERE o.merchantId = ${merchantId} AND o.status = ${status} AND COALESCE(o.hiddenForMerchant, 0) = 0
      ORDER BY o.createdAt DESC
      LIMIT 300
    `);
  } else {
    [rows] = await db.execute(sql`
      SELECT o.*, mp.title AS productTitle, mp.images AS productImages, mp.price AS productListPrice,
             u.name AS buyerName, u.memberLevel AS buyerMemberLevel
      FROM productOffers o
      LEFT JOIN merchantProducts mp ON mp.id = o.productId
      LEFT JOIN users u ON u.id = o.buyerId
      WHERE o.merchantId = ${merchantId} AND COALESCE(o.hiddenForMerchant, 0) = 0
      ORDER BY o.createdAt DESC
      LIMIT 300
    `);
  }
  return (Array.isArray(rows) ? rows : []) as any[];
}

export async function countPendingOffersForMerchant(merchantId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [rows]: any = await db.execute(sql`
    SELECT COUNT(*) AS cnt FROM productOffers WHERE merchantId = ${merchantId} AND status = 'pending'
  `);
  const r = Array.isArray(rows) ? rows[0] : rows;
  return Number(r?.cnt ?? 0);
}

export async function respondProductOffer(offerId: number, merchantId: number, action: 'accept' | 'reject', responseText?: string | null): Promise<{ ok: boolean; reason?: string }> {
  const db = await getDb();
  if (!db) return { ok: false, reason: 'DB unavailable' };
  const offer = await getProductOfferById(offerId);
  if (!offer) return { ok: false, reason: '排價唔存在' };
  if (offer.merchantId !== merchantId) return { ok: false, reason: '冇權限' };
  if (offer.status !== 'pending') return { ok: false, reason: `排價狀態為 ${offer.status}，無法操作` };
  if (action === 'accept') {
    await db.execute(sql`
      UPDATE productOffers
      SET status = 'accepted',
          merchantResponse = ${responseText ?? null},
          expiresAt = (NOW() + INTERVAL 24 HOUR)
      WHERE id = ${offerId}
    `);
  } else {
    await db.execute(sql`
      UPDATE productOffers
      SET status = 'rejected', merchantResponse = ${responseText ?? null}
      WHERE id = ${offerId}
    `);
  }
  return { ok: true };
}

export async function markOfferPurchased(offerId: number, orderId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [r]: any = await db.execute(sql`
    UPDATE productOffers
    SET status = 'purchased', orderId = ${orderId}
    WHERE id = ${offerId} AND status = 'accepted'
      AND (expiresAt IS NULL OR expiresAt > NOW())
  `);
  return Number(r?.affectedRows ?? 0) === 1;
}

/** 原子搶佔 accepted offer：成功後狀態改為 'converting'，避免重複落單 */
export async function claimAcceptedOffer(offerId: number, buyerId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [r]: any = await db.execute(sql`
    UPDATE productOffers
    SET status = 'converting'
    WHERE id = ${offerId} AND buyerId = ${buyerId} AND status = 'accepted'
      AND (expiresAt IS NULL OR expiresAt > NOW())
  `);
  return Number(r?.affectedRows ?? 0) === 1;
}

/** 失敗時 rollback 'converting' 返 'accepted'（如尚未過期） */
export async function releaseClaimedOffer(offerId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    UPDATE productOffers SET status = 'accepted'
    WHERE id = ${offerId} AND status = 'converting'
      AND (expiresAt IS NULL OR expiresAt > NOW())
  `);
}

/** 過期清理：pending > 48h、accepted 過期未購買，全部設為 expired */
export async function expireStaleOffers(): Promise<{ pendingExpired: number; acceptedExpired: number }> {
  const db = await getDb();
  if (!db) return { pendingExpired: 0, acceptedExpired: 0 };
  const [r1]: any = await db.execute(sql`
    UPDATE productOffers SET status = 'expired'
    WHERE status = 'pending' AND createdAt < (NOW() - INTERVAL 48 HOUR)
  `);
  const [r2]: any = await db.execute(sql`
    UPDATE productOffers SET status = 'expired'
    WHERE status = 'accepted' AND expiresAt IS NOT NULL AND expiresAt < NOW()
  `);
  return { pendingExpired: Number(r1?.affectedRows ?? 0), acceptedExpired: Number(r2?.affectedRows ?? 0) };
}

/** 軟刪除對話室：per-user — 只影響自己的列表，對方仍可見。 */
export async function archiveChatRoom(roomId: number, userId: number): Promise<boolean> {
  try {
    const pool = await getRawPool();
    if (!pool) return false;
    // 判斷 user 係 bidder 定 merchant，分別 set 不同欄位
    const [result]: any = await pool.execute(
      `UPDATE auctionChatRooms
       SET bidderDeleted   = CASE WHEN bidderId   = ? THEN 1 ELSE bidderDeleted END,
           merchantDeleted = CASE WHEN merchantId = ? THEN 1 ELSE merchantDeleted END
       WHERE id = ? AND (bidderId = ? OR merchantId = ?)`,
      [userId, userId, roomId, userId, userId],
    );
    return (result?.affectedRows ?? 0) > 0;
  } catch (e) {
    console.error('[chat] archiveChatRoom error:', e);
    return false;
  }
}

/** Helper: 攞 message 所屬 roomId。 */
export async function getMessageRoomId(messageId: number): Promise<number | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select({ roomId: auctionChatMessages.roomId })
      .from(auctionChatMessages)
      .where(eq(auctionChatMessages.id, messageId))
      .limit(1);
    return rows[0]?.roomId ?? null;
  } catch (e) {
    console.error('[chat] getMessageRoomId error:', e);
    return null;
  }
}

/** Helper: 攞專場 cover image URL（供 og-image-session proxy 用）。 */
export async function getGroupAuctionRoundForOg(roundId: number): Promise<{ title: string; coverImage: string | null; endAt: Date | null; status: string; itemCount: number } | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select({
        title: groupAuctionRounds.title,
        coverImage: groupAuctionRounds.coverImage,
        promoImagesJson: groupAuctionRounds.promoImagesJson,
        endAt: groupAuctionRounds.endAt,
        status: groupAuctionRounds.status,
      })
      .from(groupAuctionRounds)
      .where(eq(groupAuctionRounds.id, roundId))
      .limit(1);
    if (!rows[0]) return null;
    const countRows = await db
      .select({ cnt: sql`COUNT(*)` })
      .from(groupAuctionItems)
      .where(eq(groupAuctionItems.roundId, roundId));
    const itemCount = Number((countRows[0] as any)?.cnt ?? 0);
    // coverImage 優先；若無則 fallback 至 promoImagesJson 第一張（兼容舊 string[] 同新 {url,s3Key}[] 格式）
    let effectiveCoverImage = rows[0].coverImage;
    if (!effectiveCoverImage && rows[0].promoImagesJson) {
      try {
        const promoArr: any[] = JSON.parse(rows[0].promoImagesJson);
        if (promoArr.length > 0) {
          const first = promoArr[0];
          effectiveCoverImage = typeof first === "string" ? first : (first?.url ?? null);
        }
      } catch { /* ignore */ }
    }
    return { title: rows[0].title, coverImage: effectiveCoverImage, endAt: rows[0].endAt, status: rows[0].status, itemCount };
  } catch (e) {
    console.error('[db] getGroupAuctionRoundForOg error:', e);
    return null;
  }
}

export async function getGroupAuctionItemWithRoundForOg(itemId: number): Promise<{
  title: string;
  lotNumber: string;
  endAt: Date | null;
  firstImageUrl: string | null;
  roundStatus: string;
} | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select({
        imageIdsJson: groupAuctionItems.imageIdsJson,
        dataJson: groupAuctionItems.dataJson,
        roundTitle: groupAuctionRounds.title,
        roundColumnsJson: groupAuctionRounds.columnsJson,
        roundEndAt: groupAuctionRounds.endAt,
        roundStatus: groupAuctionRounds.status,
      })
      .from(groupAuctionItems)
      .innerJoin(groupAuctionRounds, eq(groupAuctionItems.roundId, groupAuctionRounds.id))
      .where(eq(groupAuctionItems.id, itemId))
      .limit(1);
    if (!rows[0]) return null;
    const row = rows[0];
    let titleVal = '';
    let lotNumberVal = '';
    try {
      const data = JSON.parse(row.dataJson ?? '{}') as Record<string, string>;
      const cols = JSON.parse((row.roundColumnsJson as string | null) ?? '[]') as { key: string; role: string }[];
      const titleCol = cols.find(c => c.role === 'itemTitle');
      const lotCol = cols.find(c => c.role === 'itemNumber');
      if (titleCol) titleVal = data[titleCol.key] ?? '';
      if (lotCol) lotNumberVal = data[lotCol.key] ?? '';
    } catch {}
    let firstImageUrl: string | null = null;
    try {
      const ids = JSON.parse(row.imageIdsJson ?? '[]') as number[];
      if (ids.length > 0) {
        const imgRows = await db
          .select({ url: groupAuctionImages.url })
          .from(groupAuctionImages)
          .where(eq(groupAuctionImages.id, ids[0]))
          .limit(1);
        firstImageUrl = imgRows[0]?.url ?? null;
      }
    } catch {}
    return {
      title: titleVal || row.roundTitle,
      lotNumber: lotNumberVal,
      endAt: row.roundEndAt,
      firstImageUrl,
      roundStatus: row.roundStatus,
    };
  } catch (e) {
    console.error('[db] getGroupAuctionItemWithRoundForOg error:', e);
    return null;
  }
}

export async function getSessionCoverImage(sessionId: number): Promise<{ coverImage: string | null; status: string } | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select({ coverImage: merchantAuctionSessions.coverImage, status: merchantAuctionSessions.status })
      .from(merchantAuctionSessions)
      .where(eq(merchantAuctionSessions.id, sessionId))
      .limit(1);
    return rows[0] ?? null;
  } catch (e) {
    console.error('[db] getSessionCoverImage error:', e);
    return null;
  }
}

// ─── Product Galleries ───────────────────────────────────────────────────────

let _productGalleriesTableChecked = false;

export async function ensureProductGalleriesTable(): Promise<void> {
  if (_productGalleriesTableChecked) return;
  const pool = await getRawPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS productGalleries (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchantId INT NOT NULL,
      merchantName VARCHAR(100) NOT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT,
      coverImageUrl VARCHAR(500),
      columnsPerRow INT NOT NULL DEFAULT 5,
      status ENUM('draft','active','hidden') NOT NULL DEFAULT 'draft',
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS productGalleryItems (
      id INT AUTO_INCREMENT PRIMARY KEY,
      galleryId INT NOT NULL,
      merchantId INT NOT NULL,
      itemName VARCHAR(200) NOT NULL DEFAULT '',
      itemNumber VARCHAR(100) DEFAULT '',
      price DECIMAL(10,2) NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'HKD',
      imageUrl VARCHAR(500) NOT NULL DEFAULT '',
      s3Key VARCHAR(500),
      status ENUM('active','sold','hidden') NOT NULL DEFAULT 'active',
      sortOrder INT NOT NULL DEFAULT 0,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS productGalleryImages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      galleryId INT NOT NULL,
      merchantId INT NOT NULL,
      itemId INT NULL,
      imageUrl VARCHAR(500) NOT NULL,
      s3Key VARCHAR(500),
      sortOrder INT NOT NULL DEFAULT 0,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  // Add coverImageUrl to existing tables that pre-date this column
  try {
    await pool.execute('ALTER TABLE productGalleries ADD COLUMN coverImageUrl VARCHAR(500)');
  } catch (_) { /* column already exists */ }
  _productGalleriesTableChecked = true;
}

export interface GalleryImageRow {
  id: number; galleryId: number; merchantId: number; itemId: number | null;
  imageUrl: string; s3Key: string | null; sortOrder: number; createdAt: Date;
}

export async function migrateGalleryItemImages(galleryId: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [countRows]: any = await pool.execute(
    'SELECT COUNT(*) as cnt FROM productGalleryImages WHERE galleryId = ?',
    [galleryId]
  );
  if ((countRows[0]?.cnt ?? 0) > 0) return;
  const [items]: any = await pool.execute(
    'SELECT id, merchantId, imageUrl FROM productGalleryItems WHERE galleryId = ? AND imageUrl != "" ORDER BY sortOrder ASC, id ASC',
    [galleryId]
  );
  for (const item of items) {
    await pool.execute(
      'INSERT INTO productGalleryImages (galleryId, merchantId, itemId, imageUrl, sortOrder) VALUES (?, ?, ?, ?, 0)',
      [galleryId, item.merchantId, item.id, item.imageUrl]
    );
  }
}

export async function addGalleryImagesToPool(images: Array<{
  galleryId: number; merchantId: number; imageUrl: string; s3Key?: string;
}>): Promise<number[]> {
  if (!images.length) return [];
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [maxRow]: any = await pool.execute(
    'SELECT COALESCE(MAX(sortOrder), -1) as maxOrder FROM productGalleryImages WHERE galleryId = ? AND itemId IS NULL',
    [images[0].galleryId]
  );
  let startOrder = (maxRow[0]?.maxOrder ?? -1) + 1;
  const ids: number[] = [];
  for (const img of images) {
    const [r]: any = await pool.execute(
      'INSERT INTO productGalleryImages (galleryId, merchantId, itemId, imageUrl, s3Key, sortOrder) VALUES (?, ?, NULL, ?, ?, ?)',
      [img.galleryId, img.merchantId, img.imageUrl, img.s3Key ?? null, startOrder++]
    );
    ids.push(r.insertId);
  }
  return ids;
}

export async function assignGalleryImage(imageId: number, itemId: number, merchantId: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [imgRows]: any = await pool.execute(
    'SELECT * FROM productGalleryImages WHERE id = ? AND merchantId = ?',
    [imageId, merchantId]
  );
  if (!imgRows[0]) throw new Error('Image not found');
  const img = imgRows[0];
  const [maxRow]: any = await pool.execute(
    'SELECT COALESCE(MAX(sortOrder), -1) as maxOrder FROM productGalleryImages WHERE itemId = ?',
    [itemId]
  );
  const sortOrder = (maxRow[0]?.maxOrder ?? -1) + 1;
  await pool.execute('UPDATE productGalleryImages SET itemId = ?, sortOrder = ? WHERE id = ?', [itemId, sortOrder, imageId]);
  const [itemRows]: any = await pool.execute('SELECT imageUrl FROM productGalleryItems WHERE id = ?', [itemId]);
  if (itemRows[0] && (!itemRows[0].imageUrl || itemRows[0].imageUrl === '')) {
    await pool.execute('UPDATE productGalleryItems SET imageUrl = ? WHERE id = ?', [img.imageUrl, itemId]);
  }
}

export async function unassignGalleryImage(imageId: number, merchantId: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [imgRows]: any = await pool.execute(
    'SELECT * FROM productGalleryImages WHERE id = ? AND merchantId = ?',
    [imageId, merchantId]
  );
  if (!imgRows[0]) return;
  const { itemId } = imgRows[0];
  await pool.execute('UPDATE productGalleryImages SET itemId = NULL WHERE id = ?', [imageId]);
  if (itemId) {
    const [remainingRows]: any = await pool.execute(
      'SELECT imageUrl FROM productGalleryImages WHERE itemId = ? ORDER BY sortOrder ASC, id ASC LIMIT 1',
      [itemId]
    );
    await pool.execute('UPDATE productGalleryItems SET imageUrl = ? WHERE id = ?', [remainingRows[0]?.imageUrl ?? '', itemId]);
  }
}

export async function deleteGalleryImage(imageId: number, merchantId: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [imgRows]: any = await pool.execute(
    'SELECT * FROM productGalleryImages WHERE id = ? AND merchantId = ?',
    [imageId, merchantId]
  );
  if (!imgRows[0]) return;
  const { itemId } = imgRows[0];
  await pool.execute('DELETE FROM productGalleryImages WHERE id = ?', [imageId]);
  if (itemId) {
    const [remainingRows]: any = await pool.execute(
      'SELECT imageUrl FROM productGalleryImages WHERE itemId = ? ORDER BY sortOrder ASC, id ASC LIMIT 1',
      [itemId]
    );
    await pool.execute('UPDATE productGalleryItems SET imageUrl = ? WHERE id = ?', [remainingRows[0]?.imageUrl ?? '', itemId]);
  }
}

export async function listGalleryImages(galleryId: number): Promise<GalleryImageRow[]> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT * FROM productGalleryImages WHERE galleryId = ? ORDER BY itemId ASC, sortOrder ASC, id ASC',
    [galleryId]
  );
  return rows as GalleryImageRow[];
}

export async function createEmptyGalleryItem(galleryId: number, merchantId: number): Promise<number> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [maxRow]: any = await pool.execute(
    'SELECT COALESCE(MAX(sortOrder), -1) as maxOrder FROM productGalleryItems WHERE galleryId = ?',
    [galleryId]
  );
  const sortOrder = (maxRow[0]?.maxOrder ?? -1) + 1;
  const [r]: any = await pool.execute(
    'INSERT INTO productGalleryItems (galleryId, merchantId, imageUrl, sortOrder) VALUES (?, ?, "", ?)',
    [galleryId, merchantId, sortOrder]
  );
  return r.insertId;
}

export interface ProductGalleryRow {
  id: number; merchantId: number; merchantName: string; title: string;
  description: string | null; coverImageUrl: string | null; columnsPerRow: number;
  status: string; createdAt: Date; updatedAt: Date;
}

export interface ProductGalleryItemRow {
  id: number; galleryId: number; merchantId: number; itemName: string;
  itemNumber: string | null; price: string; currency: string; imageUrl: string;
  s3Key: string | null; status: string; sortOrder: number; createdAt: Date;
}

export async function listProductGalleriesForMerchant(
  merchantId: number
): Promise<Array<ProductGalleryRow & { itemCount: number; activeItemCount: number }>> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT g.*,
     (SELECT COUNT(*) FROM productGalleryItems i WHERE i.galleryId = g.id) AS itemCount,
     (SELECT COUNT(*) FROM productGalleryItems i WHERE i.galleryId = g.id AND i.status = 'active') AS activeItemCount
     FROM productGalleries g WHERE g.merchantId = ? ORDER BY g.createdAt DESC`,
    [merchantId]
  );
  return rows as any[];
}

export async function listPublicProductGalleriesForMerchant(merchantId: number): Promise<any[]> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT g.id, g.title, g.description, g.coverImageUrl, g.columnsPerRow, g.merchantId, g.merchantName,
     (SELECT COUNT(*) FROM productGalleryItems i WHERE i.galleryId = g.id AND i.status = 'active') AS activeItemCount,
     (SELECT i2.imageUrl FROM productGalleryItems i2 WHERE i2.galleryId = g.id AND i2.status = 'active' ORDER BY i2.sortOrder ASC, i2.id ASC LIMIT 1) AS firstItemImage
     FROM productGalleries g WHERE g.merchantId = ? AND g.status = 'active' ORDER BY g.updatedAt DESC`,
    [merchantId]
  );
  return rows as any[];
}

export async function createProductGallery(data: {
  merchantId: number; merchantName: string; title: string;
  description?: string; columnsPerRow: number;
}): Promise<number> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [r]: any = await pool.execute(
    'INSERT INTO productGalleries (merchantId, merchantName, title, description, columnsPerRow) VALUES (?, ?, ?, ?, ?)',
    [data.merchantId, data.merchantName, data.title, data.description ?? null, data.columnsPerRow]
  );
  return r.insertId as number;
}

export async function getProductGallery(id: number): Promise<ProductGalleryRow | null> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute('SELECT * FROM productGalleries WHERE id = ? LIMIT 1', [id]);
  return (rows[0] ?? null) as ProductGalleryRow | null;
}

export async function updateProductGallery(id: number, data: {
  title?: string; description?: string; columnsPerRow?: number;
  status?: string; coverImageUrl?: string | null;
}): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const sets: string[] = [];
  const vals: any[] = [];
  if (data.title !== undefined)         { sets.push('title = ?');         vals.push(data.title); }
  if (data.description !== undefined)   { sets.push('description = ?');   vals.push(data.description ?? null); }
  if (data.columnsPerRow !== undefined) { sets.push('columnsPerRow = ?'); vals.push(data.columnsPerRow); }
  if (data.status !== undefined)        { sets.push('status = ?');        vals.push(data.status); }
  if (data.coverImageUrl !== undefined) { sets.push('coverImageUrl = ?'); vals.push(data.coverImageUrl); }
  if (!sets.length) return;
  sets.push('updatedAt = NOW()');
  vals.push(id);
  await pool.execute(`UPDATE productGalleries SET ${sets.join(', ')} WHERE id = ?`, vals);
}

export async function deleteProductGallery(id: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  await pool.execute('DELETE FROM productGalleryItems WHERE galleryId = ?', [id]);
  await pool.execute('DELETE FROM productGalleries WHERE id = ?', [id]);
}

export async function listProductGalleryItems(galleryId: number): Promise<ProductGalleryItemRow[]> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT * FROM productGalleryItems WHERE galleryId = ? ORDER BY sortOrder ASC, id ASC',
    [galleryId]
  );
  return rows as ProductGalleryItemRow[];
}

export async function getProductGalleryItem(id: number): Promise<ProductGalleryItemRow | null> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT * FROM productGalleryItems WHERE id = ? LIMIT 1',
    [id]
  );
  return (rows as ProductGalleryItemRow[])[0] ?? null;
}

export async function addProductGalleryItems(items: Array<{
  galleryId: number; merchantId: number; imageUrl: string; s3Key?: string; sortOrder: number;
}>): Promise<number[]> {
  if (!items.length) return [];
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const ids: number[] = [];
  for (const it of items) {
    const [r]: any = await pool.execute(
      'INSERT INTO productGalleryItems (galleryId, merchantId, imageUrl, s3Key, sortOrder) VALUES (?, ?, ?, ?, ?)',
      [it.galleryId, it.merchantId, it.imageUrl, it.s3Key ?? null, it.sortOrder]
    );
    ids.push(r.insertId);
  }
  return ids;
}

export async function updateProductGalleryItem(id: number, merchantId: number, data: {
  itemName?: string; itemNumber?: string; price?: number; status?: string;
}): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const sets: string[] = [];
  const vals: any[] = [];
  if (data.itemName !== undefined)   { sets.push('itemName = ?');   vals.push(data.itemName); }
  if (data.itemNumber !== undefined) { sets.push('itemNumber = ?'); vals.push(data.itemNumber); }
  if (data.price !== undefined)      { sets.push('price = ?');      vals.push(data.price); }
  if (data.status !== undefined)     { sets.push('status = ?');     vals.push(data.status); }
  if (!sets.length) return;
  vals.push(id, merchantId);
  await pool.execute(`UPDATE productGalleryItems SET ${sets.join(', ')} WHERE id = ? AND merchantId = ?`, vals);
}

export async function deleteProductGalleryItem(id: number, merchantId: number): Promise<void> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  await pool.execute('DELETE FROM productGalleryItems WHERE id = ? AND merchantId = ?', [id, merchantId]);
}

export async function batchUpdateProductGalleryItems(
  items: Array<{ id: number; itemName: string; itemNumber: string; price: number; status: string }>,
  merchantId: number
): Promise<void> {
  if (!items.length) return;
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  for (const it of items) {
    await pool.execute(
      'UPDATE productGalleryItems SET itemName = ?, itemNumber = ?, price = ?, status = ? WHERE id = ? AND merchantId = ?',
      [it.itemName, it.itemNumber, it.price, it.status, it.id, merchantId]
    );
  }
}

export async function getPublicGalleryWithItems(id: number): Promise<{
  gallery: ProductGalleryRow;
  items: Array<ProductGalleryItemRow & { images: GalleryImageRow[] }>;
} | null> {
  await ensureProductGalleriesTable();
  const pool = await getRawPool();
  const [gRows]: any = await pool.execute(
    'SELECT * FROM productGalleries WHERE id = ? LIMIT 1',
    [id]
  );
  if (!gRows[0]) return null;
  const [items]: any = await pool.execute(
    'SELECT * FROM productGalleryItems WHERE galleryId = ? ORDER BY sortOrder ASC, id ASC',
    [id]
  );
  const [allImages]: any = await pool.execute(
    'SELECT * FROM productGalleryImages WHERE galleryId = ? AND itemId IS NOT NULL ORDER BY sortOrder ASC, id ASC',
    [id]
  );
  const imagesByItem = new Map<number, GalleryImageRow[]>();
  for (const img of allImages) {
    if (!imagesByItem.has(img.itemId)) imagesByItem.set(img.itemId, []);
    imagesByItem.get(img.itemId)!.push(img as GalleryImageRow);
  }
  const itemsWithImages = (items as ProductGalleryItemRow[]).map(item => ({
    ...item,
    images: imagesByItem.get(item.id) ?? [],
  }));
  return { gallery: gRows[0] as ProductGalleryRow, items: itemsWithImages };
}

// ── Gallery Orders ─────────────────────────────────────────────────────────

let _galleryOrdersTableChecked = false;

async function ensureGalleryOrdersTable(): Promise<void> {
  if (_galleryOrdersTableChecked) return;
  const pool = await getRawPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS galleryOrders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      galleryId INT NOT NULL,
      galleryItemId INT NOT NULL,
      merchantId INT NOT NULL,
      buyerId INT NOT NULL,
      title VARCHAR(200) NOT NULL DEFAULT '',
      itemNumber VARCHAR(100) DEFAULT '',
      imageUrl VARCHAR(500) DEFAULT '',
      price DECIMAL(10,2) NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'HKD',
      commissionRate DECIMAL(5,4) NOT NULL DEFAULT 0.0500,
      commissionAmount DECIMAL(10,2) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      buyerNote TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      confirmedAt DATETIME,
      cancelledAt DATETIME,
      cancelReason TEXT
    )
  `);
  _galleryOrdersTableChecked = true;
}

export async function createGalleryOrder(data: {
  galleryId: number; galleryItemId: number; merchantId: number; buyerId: number;
  title: string; itemNumber: string; imageUrl: string;
  price: number; currency: string; commissionRate: number; buyerNote?: string;
}): Promise<number> {
  await ensureGalleryOrdersTable();
  const pool = await getRawPool();
  const commissionAmount = (data.price * data.commissionRate).toFixed(2);
  const [result]: any = await pool.execute(
    `INSERT INTO galleryOrders
      (galleryId, galleryItemId, merchantId, buyerId, title, itemNumber, imageUrl,
       price, currency, commissionRate, commissionAmount, status, buyerNote)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [data.galleryId, data.galleryItemId, data.merchantId, data.buyerId,
     data.title, data.itemNumber, data.imageUrl,
     data.price.toFixed(2), data.currency,
     data.commissionRate.toFixed(4), commissionAmount, data.buyerNote ?? null]
  );
  return result.insertId as number;
}

export async function getGalleryOrdersByMerchant(merchantId: number, galleryId?: number): Promise<any[]> {
  await ensureGalleryOrdersTable();
  const pool = await getRawPool();
  const params: any[] = [merchantId];
  const galleryFilter = galleryId ? 'AND o.galleryId = ?' : '';
  if (galleryId) params.push(galleryId);
  const [rows]: any = await pool.execute(
    `SELECT o.id, o.galleryId, o.galleryItemId, o.merchantId, o.buyerId,
            o.title, o.itemNumber,
            COALESCE(NULLIF(o.imageUrl, ''),
              (SELECT pgi.imageUrl FROM productGalleryImages pgi
               WHERE pgi.itemId = o.galleryItemId ORDER BY pgi.sortOrder ASC, pgi.id ASC LIMIT 1),
              (SELECT pit.imageUrl FROM productGalleryItems pit
               WHERE pit.id = o.galleryItemId LIMIT 1)
            ) AS imageUrl,
            o.price, o.currency, o.commissionRate, o.commissionAmount,
            o.status, o.buyerNote, o.createdAt, o.confirmedAt, o.cancelledAt, o.cancelReason,
            u.name AS buyerDisplayName, u.phone AS buyerPhone
     FROM galleryOrders o
     LEFT JOIN users u ON u.id = o.buyerId
     WHERE o.merchantId = ? ${galleryFilter}
     ORDER BY o.createdAt DESC`,
    params
  );
  const orders: any[] = rows ?? [];
  if (orders.length === 0) return orders;

  // Batch-fetch ALL images for each gallery item so the lightbox can page through them
  const itemIds = [...new Set(orders.map((o: any) => o.galleryItemId as number))];
  const placeholders = itemIds.map(() => '?').join(',');
  const [imgRows]: any = await pool.execute(
    `SELECT itemId, imageUrl FROM productGalleryImages WHERE itemId IN (${placeholders}) ORDER BY sortOrder ASC, id ASC`,
    itemIds
  );
  const imagesByItemId: Record<number, string[]> = {};
  for (const r of imgRows as Array<{ itemId: number; imageUrl: string }>) {
    if (!imagesByItemId[r.itemId]) imagesByItemId[r.itemId] = [];
    if (r.imageUrl) imagesByItemId[r.itemId].push(r.imageUrl);
  }

  return orders.map((o: any) => ({
    ...o,
    itemImages: imagesByItemId[o.galleryItemId] ?? [],
  }));
}

export async function confirmGalleryOrder(orderId: number, merchantId: number): Promise<{ ok: boolean; error?: string }> {
  await ensureGalleryOrdersTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute('SELECT * FROM galleryOrders WHERE id = ? LIMIT 1', [orderId]);
  const order = rows[0];
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (order.merchantId !== merchantId) return { ok: false, error: '無權操作' };
  if (order.status !== 'pending') return { ok: false, error: '只有待確認的訂單可確認' };
  await pool.execute('UPDATE galleryOrders SET status = "confirmed", confirmedAt = NOW() WHERE id = ?', [orderId]);
  const commissionAmount = parseFloat(order.commissionAmount);
  if (commissionAmount > 0) {
    try {
      const [galleryRows]: any = await pool.execute('SELECT title FROM productGalleries WHERE id = ? LIMIT 1', [order.galleryId]);
      const galleryTitle = galleryRows[0]?.title ?? '';
      const priceFmt = `${order.currency} $${parseFloat(order.price).toFixed(2)}`;
      await deductCommission(
        merchantId, commissionAmount, 0,
        `圖片集訂單｜${galleryTitle}｜${order.title}｜${priceFmt}`
      );
    } catch (e) {
      console.error('[confirmGalleryOrder] deductCommission failed', e);
    }
  }
  return { ok: true };
}

export async function cancelGalleryOrder(orderId: number, byUserId: number, isAdmin: boolean, reason?: string): Promise<{ ok: boolean; error?: string }> {
  await ensureGalleryOrdersTable();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute('SELECT * FROM galleryOrders WHERE id = ? LIMIT 1', [orderId]);
  const order = rows[0];
  if (!order) return { ok: false, error: '找不到此訂單' };
  if (!isAdmin && order.merchantId !== byUserId && order.buyerId !== byUserId) return { ok: false, error: '無權操作' };
  if (order.status === 'confirmed') return { ok: false, error: '已確認的訂單不可取消' };
  await pool.execute(
    'UPDATE galleryOrders SET status = "cancelled", cancelledAt = NOW(), cancelReason = ? WHERE id = ?',
    [reason ?? null, orderId]
  );
  // Restore item to active so it can be re-purchased
  await pool.execute('UPDATE productGalleryItems SET status = "active" WHERE id = ?', [order.galleryItemId]);
  return { ok: true };
}

// ─── Card Trading Platform ────────────────────────────────────────────────────

export async function bootstrapCardTradingTables() {
  const pool = await getRawPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardListings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId INT NOT NULL,
      game VARCHAR(50) NOT NULL,
      cardApiId VARCHAR(200),
      cardName VARCHAR(200) NOT NULL,
      cardNameJa VARCHAR(200),
      setName VARCHAR(200),
      setNumber VARCHAR(100),
      rarity VARCHAR(100),
      officialImageUrl TEXT,
      \`condition\` VARCHAR(20) NOT NULL DEFAULT 'NM',
      isGraded TINYINT(1) DEFAULT 0,
      gradingOrg VARCHAR(20),
      gradeScore VARCHAR(10),
      priceHKD INT NOT NULL,
      photoUrlsJson TEXT,
      description TEXT,
      deliveryMethod VARCHAR(50),
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      views INT DEFAULT 0,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  try { await pool.execute(`ALTER TABLE cardListings ADD COLUMN deliveryMethod VARCHAR(50)`); } catch {}
  try { await pool.execute(`ALTER TABLE cardListings ADD COLUMN privateNote TEXT`); } catch {}
  try { await pool.execute(`ALTER TABLE cardListings ADD COLUMN priceUnit VARCHAR(10) DEFAULT '全部'`); } catch {}
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardWantToBuy (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId INT NOT NULL,
      game VARCHAR(50) NOT NULL,
      cardApiId VARCHAR(200),
      cardName VARCHAR(200) NOT NULL,
      cardNameJa VARCHAR(200),
      setName VARCHAR(200),
      setNumber VARCHAR(100),
      officialImageUrl TEXT,
      maxPriceHKD INT,
      minCondition VARCHAR(20),
      notes TEXT,
      isActive TINYINT(1) DEFAULT 1,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  try { await pool.execute(`ALTER TABLE cardWantToBuy ADD COLUMN photoUrlsJson TEXT`); } catch {}
  try { await pool.execute(`ALTER TABLE cardWantToBuy ADD COLUMN privateNote TEXT`); } catch {}
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardTransactions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      listingId INT NOT NULL,
      sellerId INT NOT NULL,
      soldPriceHKD INT NOT NULL,
      soldAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardListingComments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      listingId INT NOT NULL,
      userId INT NOT NULL,
      parentId INT NULL,
      content TEXT,
      imageUrlsJson TEXT,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_clc_listingId (listingId)
    )
  `);
  try { await pool.execute(`ALTER TABLE cardListingComments ADD COLUMN parentId INT NULL`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN viewCount INT NOT NULL DEFAULT 0 AFTER sortOrder`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoUrl VARCHAR(500) NULL AFTER viewCount`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoPosterUrl VARCHAR(500) NULL AFTER videoUrl`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoDurationSec INT NULL AFTER videoPosterUrl`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoSizeBytes INT NULL AFTER videoDurationSec`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shops ADD COLUMN newBadgeBackfilled TINYINT(1) NOT NULL DEFAULT 0`); } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_cases ADD COLUMN manualSortLocked TINYINT(1) NOT NULL DEFAULT 0 AFTER sortOrder`); } catch {}
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS virtual_shop_covers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        shopId INT NOT NULL,
        imageUrl VARCHAR(500) NOT NULL,
        isDefault TINYINT(1) NOT NULL DEFAULT 0,
        sortOrder INT NOT NULL DEFAULT 0,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_vscover_shop (shopId, isDefault, sortOrder)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } catch {}
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS virtual_shop_events (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        shopId INT NOT NULL,
        eventType ENUM('shop_view','case_view','item_view','guest_link_use','inquiry_add') NOT NULL,
        visitorType ENUM('member','guest') NOT NULL,
        visitorKey VARCHAR(64) NOT NULL,
        caseId INT NULL,
        itemId INT NULL,
        guestLinkId INT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_vse_shop_type_time (shopId, eventType, createdAt),
        KEY idx_vse_shop_case (shopId, caseId),
        KEY idx_vse_shop_item (shopId, itemId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } catch {}
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS virtual_shop_favorites (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL,
        shopId INT NOT NULL,
        itemId INT NOT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_vsfav_user_item (userId, itemId),
        KEY idx_vsfav_user_shop (userId, shopId, createdAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } catch {}
  try { await pool.execute(`ALTER TABLE virtual_shop_guest_links ADD COLUMN useCount INT NOT NULL DEFAULT 0`); } catch {}
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardListingCommentLikes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      commentId INT NOT NULL,
      userId INT NOT NULL,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_clcl (commentId, userId),
      INDEX idx_clcl_commentId (commentId)
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardPromoVideos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId INT NOT NULL,
      videoUrl TEXT NOT NULL,
      isActive TINYINT(1) DEFAULT 1,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cpv_userId (userId),
      INDEX idx_cpv_isActive (isActive)
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardPromoSubscriptionPlans (
      id INT AUTO_INCREMENT PRIMARY KEY,
      monthlyFee DECIMAL(10,2) NOT NULL DEFAULT 0.00,
      guaranteedPlays INT NOT NULL DEFAULT 0,
      isActive TINYINT(1) DEFAULT 1,
      sortOrder INT DEFAULT 0,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardPromoVideoPlays (
      id INT AUTO_INCREMENT PRIMARY KEY,
      videoId INT NOT NULL,
      viewerUserId INT NULL,
      isSubscribed TINYINT(1) DEFAULT 0,
      timeBucket BIGINT NOT NULL DEFAULT 0,
      playedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cpvp_videoId (videoId),
      INDEX idx_cpvp_playedAt (playedAt),
      UNIQUE KEY uk_cpvp_dedupe (videoId, viewerUserId, timeBucket)
    )
  `);
  // Migrate existing cardPromoVideoPlays tables (add timeBucket + unique key if missing)
  // Step 1: add timeBucket column — only suppress "duplicate column" (errno 1060)
  try {
    await pool.execute(`ALTER TABLE cardPromoVideoPlays ADD COLUMN timeBucket BIGINT NOT NULL DEFAULT 0 AFTER isSubscribed`);
  } catch (e: any) {
    if (e?.errno !== 1060) {
      console.error('[Bootstrap] cardPromoVideoPlays.timeBucket migration failed:', e?.message ?? e);
      throw e;
    }
  }
  // Steps 2-4 are one-time data migration — gate on unique key absence so they never repeat after first run
  // Use pool.query() (text protocol) for information_schema — prepared statements may be restricted on some MySQL configs
  const [idxRows]: any = await pool.query(`
    SELECT COUNT(*) AS cnt FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cardPromoVideoPlays' AND INDEX_NAME = 'uk_cpvp_dedupe'
  `);
  const dedupeKeyExists = Number((Array.isArray(idxRows) ? idxRows[0] : idxRows)?.cnt ?? 0) > 0;
  if (!dedupeKeyExists) {
    // Step 2: backfill timeBucket from playedAt for any rows still at default 0
    await pool.execute(`
      UPDATE cardPromoVideoPlays
      SET timeBucket = FLOOR(UNIX_TIMESTAMP(playedAt) / 300)
      WHERE timeBucket = 0
    `);
    // Step 3: deduplicate authenticated rows per (videoId, viewerUserId, timeBucket), keeping MIN id
    await pool.execute(`
      DELETE cpvp FROM cardPromoVideoPlays cpvp
      WHERE cpvp.viewerUserId IS NOT NULL
        AND cpvp.id NOT IN (
          SELECT keepId FROM (
            SELECT MIN(id) AS keepId
            FROM cardPromoVideoPlays
            WHERE viewerUserId IS NOT NULL
            GROUP BY videoId, viewerUserId, timeBucket
          ) AS keep_ids
        )
    `);
    // Step 4: add unique key — only suppress "duplicate key name" (errno 1061)
    try {
      await pool.execute(`ALTER TABLE cardPromoVideoPlays ADD UNIQUE KEY uk_cpvp_dedupe (videoId, viewerUserId, timeBucket)`);
    } catch (e: any) {
      if (e?.errno !== 1061) {
        console.error('[Bootstrap] cardPromoVideoPlays unique key migration failed:', e?.message ?? e);
        throw e;
      }
    }
  }
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS cardPromoSubscriptions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId INT NOT NULL,
      planId INT NOT NULL,
      videoId INT NULL,
      startDate TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      endDate TIMESTAMP NOT NULL,
      guaranteedPlays INT NOT NULL DEFAULT 0,
      remainingPlays INT NOT NULL DEFAULT 0,
      status ENUM('active','expired','cancelled') NOT NULL DEFAULT 'active',
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_cps_userId (userId),
      INDEX idx_cps_status (status)
    )
  `);
}

export async function createCardPromoVideo(userId: number, videoUrl: string): Promise<{ id: number }> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [res]: any = await pool.execute(
    `INSERT INTO cardPromoVideos (userId, videoUrl, isActive) VALUES (?, ?, 1)`,
    [userId, videoUrl]
  );
  return { id: (Array.isArray(res) ? res[0] : res).insertId as number };
}

export async function getActiveCardPromoVideos(limit = 10): Promise<{ id: number; userId: number; videoUrl: string; createdAt: string; isSubscribed: boolean }[]> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();

  // All queries use pool.query() (text protocol, no prepared statements) and safe integer/ID interpolation.
  // This avoids "Incorrect arguments to mysqld_stmt_execute" on Railway MySQL with RAND()/complex ORDER BY.

  // Phase 1: subscribed videos
  let subList: any[] = [];
  try {
    const [rows]: any = await pool.query(`
      SELECT cpv.id, cpv.userId, cpv.videoUrl, cpv.createdAt
      FROM cardPromoVideos cpv
      INNER JOIN cardPromoSubscriptions cps ON cps.userId = cpv.userId
        AND cps.status = 'active' AND cps.endDate > NOW() AND cps.remainingPlays > 0
      WHERE cpv.isActive = 1
      ORDER BY cps.remainingPlays DESC
      LIMIT ${Math.floor(limit)}
    `);
    subList = Array.isArray(rows) ? rows : [];
  } catch (e: any) {
    console.error('[getActiveCardPromoVideos] subscribed query failed:', e?.message ?? e);
  }

  const result: { id: number; userId: number; videoUrl: string; createdAt: string; isSubscribed: boolean }[] = [];
  const usedIds = new Set<number>();
  for (const r of subList) {
    const vid = Number(r.id);
    if (usedIds.has(vid)) continue;
    result.push({
      id: vid,
      userId: Number(r.userId),
      videoUrl: String(r.videoUrl),
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      isSubscribed: true,
    });
    usedIds.add(vid);
  }

  // Phase 2: free videos filling remaining slots
  const remaining = limit - result.length;
  if (remaining > 0) {
    const excludeClause = usedIds.size > 0
      ? `AND cpv.id NOT IN (${[...usedIds].map(id => Math.floor(id)).join(',')})`
      : '';
    try {
      const [rows]: any = await pool.query(`
        SELECT cpv.id, cpv.userId, cpv.videoUrl, cpv.createdAt
        FROM cardPromoVideos cpv
        WHERE cpv.isActive = 1 ${excludeClause}
        ORDER BY RAND()
        LIMIT ${Math.floor(remaining)}
      `);
      const freeList = Array.isArray(rows) ? rows : [];
      for (const r of freeList) {
        result.push({
          id: Number(r.id),
          userId: Number(r.userId),
          videoUrl: String(r.videoUrl),
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
          isSubscribed: false,
        });
      }
    } catch (e: any) {
      console.error('[getActiveCardPromoVideos] free query failed:', e?.message ?? e);
    }
  }

  // Fisher-Yates shuffle: free videos randomly distributed so they can appear at index 0
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

export async function getMyCardPromoVideos(userId: number): Promise<{ id: number; videoUrl: string; isActive: boolean; createdAt: string; playCount: number }[]> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT cpv.id, cpv.videoUrl, cpv.isActive, cpv.createdAt,
            COALESCE((SELECT COUNT(*) FROM cardPromoVideoPlays WHERE videoId = cpv.id), 0) AS playCount
     FROM cardPromoVideos cpv WHERE cpv.userId = ? ORDER BY cpv.createdAt DESC`,
    [userId]
  );
  const list = Array.isArray(rows) ? rows : [];
  return list.map((r: any) => ({
    id: Number(r.id),
    videoUrl: String(r.videoUrl),
    isActive: Number(r.isActive) === 1,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    playCount: Number(r.playCount),
  }));
}

export async function recordCardPromoVideoPlay(videoId: number, viewerUserId: number | null): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Validate video is currently active (eligible for public rotation) — lock the row
    const [vidRows]: any = await conn.execute(
      `SELECT userId FROM cardPromoVideos WHERE id = ? AND isActive = 1 FOR UPDATE`,
      [videoId]
    );
    const vidList = Array.isArray(vidRows) ? vidRows : [];
    if (vidList.length === 0) {
      await conn.rollback();
      return; // Video not active or doesn't exist
    }

    // 2. Atomic INSERT IGNORE with 5-minute time-bucket key.
    //    UNIQUE KEY uk_cpvp_dedupe (videoId, viewerUserId, timeBucket) ensures only one row
    //    per authenticated viewer per video per 5-minute window at the DB level.
    //    MySQL treats NULLs as distinct in UNIQUE indexes, so unauthenticated plays (NULL viewerUserId)
    //    are always inserted but cannot drain subscription quota.
    const [insertResult]: any = await conn.execute(
      `INSERT IGNORE INTO cardPromoVideoPlays (videoId, viewerUserId, isSubscribed, timeBucket)
       VALUES (?, ?, 0, FLOOR(UNIX_TIMESTAMP() / 300))`,
      [videoId, viewerUserId ?? null]
    );
    const res = Array.isArray(insertResult) ? insertResult[0] : insertResult;
    const affectedRows: number = res?.affectedRows ?? 0;
    const insertId: number = res?.insertId ?? 0;

    if (affectedRows === 0) {
      // Dedupe: this viewer already triggered a play for this video within the current 5-min window
      await conn.rollback();
      return;
    }

    // 3. If authenticated viewer, check + decrement subscription quota atomically
    if (viewerUserId !== null) {
      const ownerId = Number(vidList[0].userId);
      const [subRows]: any = await conn.execute(
        `SELECT id FROM cardPromoSubscriptions
         WHERE userId = ? AND status = 'active' AND endDate > NOW() AND remainingPlays > 0
         ORDER BY id DESC LIMIT 1
         FOR UPDATE`,
        [ownerId]
      );
      const subList = Array.isArray(subRows) ? subRows : [];
      if (subList.length > 0) {
        await conn.execute(
          `UPDATE cardPromoSubscriptions SET remainingPlays = GREATEST(0, remainingPlays - 1) WHERE id = ?`,
          [subList[0].id]
        );
        // Mark this play record as a subscribed (quota-consuming) play
        await conn.execute(
          `UPDATE cardPromoVideoPlays SET isSubscribed = 1 WHERE id = ?`,
          [insertId]
        );
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deactivateCardPromoVideo(id: number, userId: number): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute(`UPDATE cardPromoVideos SET isActive = 0 WHERE id = ? AND userId = ?`, [id, userId]);
}

export async function activateCardPromoVideo(id: number, userId: number): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute(`UPDATE cardPromoVideos SET isActive = 1 WHERE id = ? AND userId = ?`, [id, userId]);
}

export async function deleteCardPromoVideo(id: number, userId: number): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute(`DELETE FROM cardPromoVideos WHERE id = ? AND userId = ?`, [id, userId]);
}

export async function countCardPromoVideosByUser(userId: number): Promise<number> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(`SELECT COUNT(*) AS cnt FROM cardPromoVideos WHERE userId = ?`, [userId]);
  const list = Array.isArray(rows) ? rows : [];
  return Number(list[0]?.cnt ?? 0);
}

export async function getCardPromoSubscriptionPlans(): Promise<{ id: number; monthlyFee: number; guaranteedPlays: number; isActive: boolean; sortOrder: number }[]> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(`SELECT id, monthlyFee, guaranteedPlays, isActive, sortOrder FROM cardPromoSubscriptionPlans ORDER BY sortOrder ASC, id ASC`);
  const list = Array.isArray(rows) ? rows : [];
  return list.map((r: any) => ({
    id: Number(r.id),
    monthlyFee: Number(r.monthlyFee),
    guaranteedPlays: Number(r.guaranteedPlays),
    isActive: Number(r.isActive) === 1,
    sortOrder: Number(r.sortOrder),
  }));
}

export async function createCardPromoSubscriptionPlan(monthlyFee: number, guaranteedPlays: number): Promise<{ id: number }> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [res]: any = await pool.execute(
    `INSERT INTO cardPromoSubscriptionPlans (monthlyFee, guaranteedPlays, isActive, sortOrder) VALUES (?, ?, 1, 0)`,
    [monthlyFee, guaranteedPlays]
  );
  return { id: (Array.isArray(res) ? res[0] : res).insertId as number };
}

export async function updateCardPromoSubscriptionPlan(id: number, monthlyFee: number, guaranteedPlays: number): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute(`UPDATE cardPromoSubscriptionPlans SET monthlyFee = ?, guaranteedPlays = ? WHERE id = ?`, [monthlyFee, guaranteedPlays, id]);
}

export async function deleteCardPromoSubscriptionPlan(id: number): Promise<void> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute(`DELETE FROM cardPromoSubscriptionPlans WHERE id = ?`, [id]);
}

export async function getActiveCardPromoSubscriptionByUser(userId: number): Promise<{
  id: number; planId: number; videoId: number | null;
  startDate: string; endDate: string;
  guaranteedPlays: number; remainingPlays: number;
  status: string; monthlyFee: number;
} | null> {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT cps.id, cps.planId, cps.videoId, cps.startDate, cps.endDate,
            cps.guaranteedPlays, cps.remainingPlays, cps.status,
            cpsp.monthlyFee
     FROM cardPromoSubscriptions cps
     LEFT JOIN cardPromoSubscriptionPlans cpsp ON cpsp.id = cps.planId
     WHERE cps.userId = ? AND cps.status = 'active' AND cps.endDate > NOW()
     ORDER BY cps.id DESC LIMIT 1`,
    [userId]
  );
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return null;
  const r = list[0];
  return {
    id: Number(r.id),
    planId: Number(r.planId),
    videoId: r.videoId != null ? Number(r.videoId) : null,
    startDate: r.startDate instanceof Date ? r.startDate.toISOString() : String(r.startDate),
    endDate: r.endDate instanceof Date ? r.endDate.toISOString() : String(r.endDate),
    guaranteedPlays: Number(r.guaranteedPlays),
    remainingPlays: Number(r.remainingPlays),
    status: String(r.status),
    monthlyFee: Number(r.monthlyFee),
  };
}

export async function deductAndCreatePromoSubscription(
  userId: number,
  planId: number,
  monthlyFee: number,
  guaranteedPlays: number,
  videoId?: number
): Promise<{ subscriptionId: number; newBalance: number }> {
  await bootstrapCardTradingTables();
  await ensureDepositTables();
  const pool = await getRawPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock the deposit row to prevent concurrent balance modifications (TOCTOU-safe)
    const [depositRows]: any = await conn.execute(
      `SELECT id, balance FROM seller_deposits WHERE userId = ? FOR UPDATE`,
      [userId]
    );
    let depositId: number;
    let currentBalance: number;
    const depList = Array.isArray(depositRows) ? depositRows : [];
    if (depList.length > 0) {
      depositId = Number(depList[0].id);
      currentBalance = parseFloat(String(depList[0].balance));
    } else {
      // Create deposit row if not yet existing; re-lock after creation
      await conn.execute(
        `INSERT IGNORE INTO seller_deposits (userId, balance, requiredDeposit, commissionRate, isActive) VALUES (?, 0.00, 500.00, 0.0500, 1)`,
        [userId]
      );
      const [newDep]: any = await conn.execute(
        `SELECT id, balance FROM seller_deposits WHERE userId = ? FOR UPDATE`,
        [userId]
      );
      const nd = Array.isArray(newDep) ? newDep : [];
      if (nd.length === 0) throw new Error('無法取得保證金資料');
      depositId = Number(nd[0].id);
      currentBalance = parseFloat(String(nd[0].balance));
    }

    if (currentBalance < monthlyFee) {
      throw new Error(`保證金餘額不足（餘額：HKD $${currentBalance.toFixed(2)}，需要：HKD $${monthlyFee.toFixed(2)}）`);
    }

    // Check for duplicate active subscription within the same transaction (concurrency-safe)
    const [subRows]: any = await conn.execute(
      `SELECT id FROM cardPromoSubscriptions WHERE userId = ? AND status = 'active' AND endDate > NOW() LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (Array.isArray(subRows) && subRows.length > 0) {
      throw new Error('您已有一個有效訂閱，到期後才可再訂閱');
    }

    const newBalance = currentBalance - monthlyFee;

    // Deduct balance
    await conn.execute(
      `UPDATE seller_deposits SET balance = ? WHERE id = ?`,
      [newBalance.toFixed(2), depositId]
    );

    // Record deposit transaction
    await conn.execute(
      `INSERT INTO deposit_transactions (depositId, userId, type, amount, balanceAfter, description)
       VALUES (?, ?, 'promo_subscription', ?, ?, ?)`,
      [depositId, userId, (-monthlyFee).toFixed(2), newBalance.toFixed(2),
       `推廣影片訂閱月費 HKD $${monthlyFee.toFixed(2)}（保證播放 ${guaranteedPlays} 次）`]
    );

    // Create subscription record (30-day validity)
    const endDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const [res]: any = await conn.execute(
      `INSERT INTO cardPromoSubscriptions (userId, planId, videoId, endDate, guaranteedPlays, remainingPlays, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      [userId, planId, videoId ?? null, endDate, guaranteedPlays, guaranteedPlays]
    );

    await conn.commit();
    return {
      subscriptionId: (Array.isArray(res) ? res[0] : res).insertId as number,
      newBalance,
    };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function getCardListings(opts: {
  game?: string; status?: string; userId?: number;
  cardApiId?: string; cardName?: string;
  limit?: number; offset?: number;
}) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const where: string[] = [];
  const params: any[] = [];
  if (opts.game) { where.push('l.game = ?'); params.push(opts.game); }
  if (opts.status) { where.push('l.status = ?'); params.push(opts.status); }
  if (opts.userId) { where.push('l.userId = ?'); params.push(opts.userId); }
  if (opts.cardApiId) { where.push('l.cardApiId = ?'); params.push(opts.cardApiId); }
  if (opts.cardName) { where.push('l.cardName LIKE ?'); params.push(`%${opts.cardName}%`); }
  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = opts.limit ?? 20;
  const offset = opts.offset ?? 0;
  params.push(limit, offset);
  const [rows]: any = await pool.query(
    `SELECT l.*, u.name as sellerName
     FROM cardListings l
     LEFT JOIN users u ON u.id = l.userId
     ${whereClause}
     ORDER BY l.createdAt DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return (Array.isArray(rows[0]) ? rows[0] : rows).map((r: any) => ({
    ...r,
    isGraded: Boolean(r.isGraded),
    photoUrls: (() => { try { return JSON.parse(r.photoUrlsJson || '[]'); } catch { return []; } })(),
  }));
}

export async function getCardListingById(id: number) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT l.*, u.name as sellerName, u.photoUrl as sellerPhoto
     FROM cardListings l
     LEFT JOIN users u ON u.id = l.userId
     WHERE l.id = ? LIMIT 1`,
    [id]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)[0];
  if (!r) return null;
  return {
    ...r,
    isGraded: Boolean(r.isGraded),
    photoUrls: (() => { try { return JSON.parse(r.photoUrlsJson || '[]'); } catch { return []; } })(),
  };
}

export async function getCardCategoryAuctions(limit = 10) {
  const pool = await getRawPool();
  const [rows]: any = await pool.query(
    `SELECT a.id, a.title, a.currentPrice, a.startingPrice, a.category, a.endTime,
            (SELECT imageUrl FROM auctionImages WHERE auctionId = a.id ORDER BY displayOrder ASC, id ASC LIMIT 1) AS coverImage
     FROM auctions a
     WHERE a.status = 'active'
       AND (a.archived = 0 OR a.archived IS NULL)
       AND a.category LIKE ?
     ORDER BY a.createdAt DESC
     LIMIT ?`,
    ['%卡牌%', limit]
  );
  return (Array.isArray(rows[0]) ? rows[0] : rows) as Array<{
    id: number; title: string; currentPrice: number | null;
    startingPrice: number; category: string | null;
    endTime: string | null; coverImage: string | null;
  }>;
}

export async function createCardListing(data: {
  userId: number; game: string; cardApiId?: string | null;
  cardName: string; cardNameJa?: string | null; setName?: string | null;
  setNumber?: string | null; rarity?: string | null; officialImageUrl?: string | null;
  condition: string; isGraded: boolean; gradingOrg?: string | null; gradeScore?: string | null;
  priceHKD: number; photoUrls: string[]; description?: string | null;
  deliveryMethod?: string | null; privateNote?: string | null; priceUnit?: string | null;
}) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [res]: any = await pool.execute(
    `INSERT INTO cardListings
     (userId, game, cardApiId, cardName, cardNameJa, setName, setNumber, rarity, officialImageUrl,
      \`condition\`, isGraded, gradingOrg, gradeScore, priceHKD, photoUrlsJson, description, deliveryMethod, privateNote, priceUnit)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.userId, data.game, data.cardApiId ?? null,
      data.cardName, data.cardNameJa ?? null, data.setName ?? null,
      data.setNumber ?? null, data.rarity ?? null, data.officialImageUrl ?? null,
      data.condition, data.isGraded ? 1 : 0, data.gradingOrg ?? null,
      data.gradeScore ?? null, data.priceHKD,
      JSON.stringify(data.photoUrls), data.description ?? null,
      data.deliveryMethod ?? null, data.privateNote ?? null,
      data.priceUnit ?? '全部',
    ]
  );
  return { id: (Array.isArray(res) ? res[0] : res).insertId as number };
}

export async function updateCardListing(id: number, userId: number, updates: {
  priceHKD?: number; description?: string | null; status?: string; photoUrls?: string[];
  condition?: string; isGraded?: boolean; gradingOrg?: string | null; gradeScore?: string | null;
  deliveryMethod?: string | null; privateNote?: string | null;
  cardName?: string; setName?: string | null; setNumber?: string | null;
  priceUnit?: string | null;
}) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const sets: string[] = [];
  const params: any[] = [];
  if (updates.cardName !== undefined) { sets.push('cardName = ?'); params.push(updates.cardName); }
  if (updates.setName !== undefined) { sets.push('setName = ?'); params.push(updates.setName); }
  if (updates.setNumber !== undefined) { sets.push('setNumber = ?'); params.push(updates.setNumber); }
  if (updates.priceHKD !== undefined) { sets.push('priceHKD = ?'); params.push(updates.priceHKD); }
  if (updates.description !== undefined) { sets.push('description = ?'); params.push(updates.description); }
  if (updates.status !== undefined) { sets.push('status = ?'); params.push(updates.status); }
  if (updates.photoUrls !== undefined) { sets.push('photoUrlsJson = ?'); params.push(JSON.stringify(updates.photoUrls)); }
  if (updates.condition !== undefined) { sets.push('`condition` = ?'); params.push(updates.condition); }
  if (updates.isGraded !== undefined) { sets.push('isGraded = ?'); params.push(updates.isGraded ? 1 : 0); }
  if (updates.gradingOrg !== undefined) { sets.push('gradingOrg = ?'); params.push(updates.gradingOrg); }
  if (updates.gradeScore !== undefined) { sets.push('gradeScore = ?'); params.push(updates.gradeScore); }
  if (updates.deliveryMethod !== undefined) { sets.push('deliveryMethod = ?'); params.push(updates.deliveryMethod); }
  if (updates.privateNote !== undefined) { sets.push('privateNote = ?'); params.push(updates.privateNote); }
  if (updates.priceUnit !== undefined) { sets.push('priceUnit = ?'); params.push(updates.priceUnit ?? '全部'); }
  if (!sets.length) return;
  params.push(id, userId);
  await pool.execute(`UPDATE cardListings SET ${sets.join(', ')} WHERE id = ? AND userId = ?`, params);
}

export async function markCardListingSold(id: number, userId: number) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute('SELECT * FROM cardListings WHERE id = ? AND userId = ? LIMIT 1', [id, userId]);
  const listing = (Array.isArray(rows[0]) ? rows[0] : rows)[0];
  if (!listing) return { ok: false, error: '找不到此上架記錄' };
  if (listing.status === 'sold') return { ok: false, error: '已標記為已售出' };
  await pool.execute("UPDATE cardListings SET status = 'sold' WHERE id = ?", [id]);
  await pool.execute(
    'INSERT INTO cardTransactions (listingId, sellerId, soldPriceHKD) VALUES (?,?,?)',
    [id, userId, listing.priceHKD]
  );
  return { ok: true };
}

export async function incrementCardListingViews(id: number) {
  const pool = await getRawPool();
  await pool.execute('UPDATE cardListings SET views = views + 1 WHERE id = ?', [id]).catch(() => {});
}

export async function createCardWTB(data: {
  userId: number; game: string; cardApiId?: string | null;
  cardName: string; cardNameJa?: string | null; setName?: string | null;
  setNumber?: string | null; officialImageUrl?: string | null;
  maxPriceHKD?: number | null; minCondition?: string | null; notes?: string | null;
  photoUrlsJson?: string | null; privateNote?: string | null;
}) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const [res]: any = await pool.execute(
    `INSERT INTO cardWantToBuy
     (userId, game, cardApiId, cardName, cardNameJa, setName, setNumber, officialImageUrl, maxPriceHKD, minCondition, notes, photoUrlsJson, privateNote)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.userId, data.game, data.cardApiId ?? null,
      data.cardName, data.cardNameJa ?? null, data.setName ?? null,
      data.setNumber ?? null, data.officialImageUrl ?? null,
      data.maxPriceHKD ?? null, data.minCondition ?? null, data.notes ?? null,
      data.photoUrlsJson ?? null, data.privateNote ?? null,
    ]
  );
  return { id: (Array.isArray(res) ? res[0] : res).insertId as number };
}

export async function getCardWTBs(opts: { userId?: number; game?: string; isActive?: boolean; limit?: number; offset?: number }) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const where: string[] = [];
  const params: any[] = [];
  if (opts.userId !== undefined) { where.push('w.userId = ?'); params.push(opts.userId); }
  if (opts.game) { where.push('w.game = ?'); params.push(opts.game); }
  if (opts.isActive !== undefined) { where.push('w.isActive = ?'); params.push(opts.isActive ? 1 : 0); }
  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = opts.limit ?? 30;
  const offset = opts.offset ?? 0;
  params.push(limit, offset);
  const [rows]: any = await pool.query(
    `SELECT w.*, u.name as buyerName FROM cardWantToBuy w
     LEFT JOIN users u ON u.id = w.userId
     ${whereClause}
     ORDER BY w.createdAt DESC LIMIT ? OFFSET ?`,
    params
  );
  return (Array.isArray(rows[0]) ? rows[0] : rows).map((r: any) => ({
    ...r,
    photoUrls: (() => { try { return JSON.parse(r.photoUrlsJson || '[]'); } catch { return []; } })(),
  }));
}

export async function deactivateCardWTB(id: number, userId: number) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  await pool.execute('UPDATE cardWantToBuy SET isActive = 0 WHERE id = ? AND userId = ?', [id, userId]);
}

export async function getMatchingWTBsForListing(game: string, cardApiId?: string | null, cardName?: string) {
  await bootstrapCardTradingTables();
  const pool = await getRawPool();
  const where = ['w.isActive = 1', 'w.game = ?'];
  const params: any[] = [game];
  if (cardApiId) { where.push('w.cardApiId = ?'); params.push(cardApiId); }
  else if (cardName) { where.push('w.cardName LIKE ?'); params.push(`%${cardName}%`); }
  const [rows]: any = await pool.execute(
    `SELECT w.userId FROM cardWantToBuy w WHERE ${where.join(' AND ')} LIMIT 50`,
    params
  );
  return (Array.isArray(rows[0]) ? rows[0] : rows) as { userId: number }[];
}

// ─── Knowledge Base Articles CRUD ────────────────────────────────────────────
let articlesReadyPromise: Promise<void> | null = null;

async function ensureArticlesReady(): Promise<void> {
  // Keep public knowledge-base reads isolated from deposit and auction bootstrap
  // work. This initializer only ever touches the articles table.
  if (!articlesReadyPromise) {
    articlesReadyPromise = (async () => {
      const database = await getDb();
      if (!database) throw new Error("Knowledge base database is not available");

      await database.execute(sql`CREATE TABLE IF NOT EXISTS articles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(200) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        excerpt TEXT,
        content TEXT NOT NULL,
        imageUrl VARCHAR(500),
        category VARCHAR(50),
        isPublished INT NOT NULL DEFAULT 0,
        publishedAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT NOW(),
        updatedAt TIMESTAMP NOT NULL DEFAULT NOW() ON UPDATE NOW()
      )`);
      const pool = await getRawPool();
      const [imageUrlColumns] = await pool.query("SHOW COLUMNS FROM articles LIKE 'imageUrl'");
      if (Array.isArray(imageUrlColumns) && imageUrlColumns.length === 0) {
        await pool.execute("ALTER TABLE articles ADD COLUMN imageUrl VARCHAR(500) NULL");
      }

      const seedArticles = [
      {
        slug: 'first-coin-purchase-checklist',
        title: '買第一枚收藏幣前：新手實用檢查清單',
        category: '入門',
        imageUrl: '/guides/coin-collecting-guide.svg',
        excerpt: '把預算、規格、來源和退出方案逐項寫下，讓第一次購買成為有根據的開始，而不是衝動交易。',
        content: `第一次買收藏幣，最容易被「只差一點就錯過」的氣氛推動。真正適合長期收藏的第一枚錢幣，未必是最罕有或最昂貴的一枚，而是你知道自己為甚麼買、看過哪些資料、可以安心保管的一枚。以下清單可在看貨、出價和收貨三個階段使用。

## 購買前：先定下範圍

先寫下一個可承受的總預算，並預留運費、手續費、幣盒及可能的鑑定費。然後只選一個小題目，例如某一版香港流通硬幣、某個年份的紀念幣，或一枚已評級的常見銀元。題目越清楚，越容易比較同類品相和成交價。

- **收藏目標**：是為歷史、設計、完整年份套裝，還是流通性？答案會影響你對品相和認證的取捨。
- **可接受狀態**：列出不能接受的問題，例如清洗、鑲補、嚴重刮痕、鏽蝕或不明修補。
- **資料來源**：至少看兩個來源，包括公開拍賣成交紀錄、專業目錄、可信賣家的詳細照片或第三方評級查詢。

## 看貨時：把描述變成可核對的事實

不要只看正面主圖。要求或尋找正、背、邊齒和不同角度的清晰照片；對於有膠盒的評級幣，也要看盒身有否裂痕、標籤資料是否完整。將年份、版別、面值、材質、重量和直徑逐項記下，再與可靠目錄比對。

| 項目 | 要問的問題 | 有用的證據 |
|------|------------|------------|
| 身份 | 年份、版別、鑄造地是否一致？ | 目錄編號、標籤、清晰局部圖 |
| 品相 | 磨損在哪裡？有否清洗或修補？ | 斜光照片、放大細節 |
| 真偽 | 來源是否可追溯？ | 收據、評級查詢、退貨條款 |
| 價格 | 比的是同版、近似品相嗎？ | 多筆成交紀錄，而非單一叫價 |

## 出價前與收貨後

拍賣的真正成本不是落槌價。加上買家佣金、運費、保險、匯率和可能的進口費後，才是你實際支付的數字。出價前寫下最高總成本，競投時只依這個數字行事。收貨時保留包裝、收據和原始照片，並建立一張紀錄卡：購入日期、來源、價格、描述、已知瑕疵和儲存位置。這份資料日後有助保險、轉讓及核對來源。`,
      },
      {
        slug: 'coin-authenticity-workflow',
        title: '收藏幣真偽判讀流程：由規格、工藝到來源',
        category: '評級',
        imageUrl: '/guides/authenticity-grading-guide.svg',
        excerpt: '辨偽不是單靠磁鐵、聲音或一張照片；用可重複的檢查流程，才知道何時應停止交易並尋求專業意見。',
        content: `錢幣辨偽最重要的原則，是不要讓任何一項測試單獨決定結果。重量接近標準不代表一定真，膠盒存在亦不等於標籤和內容物從未被動過。收藏者可以先做非破壞性的基礎檢查，再把有疑問的錢幣交給有經驗的鑑定人士或合適的評級服務。

## 第一步：確認你手上應該是甚麼

先從可信目錄或博物館、學會資料找出該幣的年份、面值、材質、標準重量、直徑和邊部形式。相同主題的錢幣可能有不同版別，不能以看起來像作比較。記下參考資料的版本和圖片來源，避免把另一版的規格套用到手上的錢幣。

## 第二步：做不傷幣的實測

使用校準過的電子磅和游標卡尺，測量重量及直徑；測量時不要磨邊、刮表面或使用酸性試劑。把量度結果視為範圍而非絕對值：正常流通、輕微磨損或官方容差都會帶來差異，但明顯偏離是需要停下來查證的訊號。

- **圖文與工藝**：字體筆畫、珠圈、邊齒、圖案高點和模具裂紋是否與同版真品一致。
- **表面狀態**：自然包漿通常在高低處有層次；均一覆蓋物或露出新金屬的凹位，都值得提高警覺。
- **邊部**：除了看齒是否均勻，也要看有否接縫、重壓、修補或不合理的磨損。
- **磁性與密度**：可作初步排除，不能代替完整鑑定。

## 第三步：把來源納入判斷

問清楚錢幣來自哪裡、賣家是否可提供購入紀錄、是否容許在合理時間內檢驗和退貨。對於已評級幣，應以評級機構官方查詢頁核對編號、幣種、分數和影像；如資料不符、標籤有異常或盒身有被開啟痕跡，先不要付款。若金額超出你可承受的學費、版別罕見、照片無法判讀，最好的決定是暫緩交易並尋求專業協助。`,
      },
      {
        slug: 'coin-storage-practical-guide',
        title: '錢幣保存與防潮實作指南：從幣套到收納紀錄',
        category: '保養',
        imageUrl: '/guides/coin-storage-guide.svg',
        excerpt: '香港潮濕環境下，正確保護比清潔更重要：選材、濕度、拿取方式和定期檢查都要有一致程序。',
        content: `收藏幣的保存目標不是令它看起來更新，而是減慢環境、人手和不當包裝造成的變化。很多無法挽回的損害，來自好意的清洗、普通膠袋的揮發物，或把硬幣長期放在忽冷忽熱的地方。建立簡單、穩定的保存程序，比購買昂貴器材更重要。

## 先選對接觸錢幣的材料

未評級幣可使用標明不含 PVC 的硬幣套、紙套、硬殼或密封膠囊；不同大小要配合硬幣直徑，過緊會刮邊，過鬆會令硬幣在內部磨擦。評級幣保持在原裝幣盒內即可，額外套袋的作用是防刮盒身，而不是把它壓在不透氣的包裝中。

- **適合**：無 PVC 收納套、惰性塑膠膠囊、無酸紙材、專用收藏盒。
- **避免**：軟身不明膠套、橡筋、膠紙、含硫紙張、木盒內直接接觸硬幣。
- **拿取**：洗淨及完全抹乾雙手後，只拿邊緣；處理高價值或鏡面幣時可用不掉毛手套或軟頭夾。

## 控制環境，而不是密封一切

收納櫃應遠離廚房、浴室、窗邊和日照位置；如藏品量較多，可使用可讀取濕度的防潮箱或密封收納箱配合可再生乾燥劑。重點是穩定，而不是一味追求極低濕度。

| 項目 | 實作做法 |
|------|----------|
| 濕度 | 以約 40–50% RH 為常見起點，並觀察藏品與盒材狀況 |
| 溫度 | 避免長期高溫和急劇升降，不要把收藏盒留在車內 |
| 光線 | 避免直射陽光和強燈長時間照射紙鈔、彩色包裝或標籤 |
| 檢查 | 每 3–6 個月查看一次，不必頻繁翻動或擦拭 |

## 面對氧化、污漬和舊包漿

銀幣、銅幣的自然變色並不一定是問題；對某些收藏者而言，原始表面和自然包漿反而是價值的一部分。看到變色時先拍照、記錄日期，判斷是否屬於活性鏽蝕、黏性殘留或快速擴散的問題。不要用牙膏、銀布、化學浸液或金屬刷自行處理；對高價值錢幣，先向具經驗的保育人士或評級服務諮詢。`,
      },
      {
        slug: 'auction-bidding-preparation',
        title: '錢幣拍賣出價前的七個準備',
        category: '拍賣',
        imageUrl: '/guides/auction-buying-guide.svg',
        excerpt: '從閱讀圖錄、計算總成本到設定止損價，七個步驟幫你在競投時保持判斷，而非被倒數牽着走。',
        content: `拍賣提供了接觸不同錢幣的機會，也把時間壓力、競爭和費用放在同一個畫面。成功競投不等於每次都贏到標的，而是在你贏得時，仍知道實際成本、風險和下一步安排。以下步驟適用於網上與現場拍賣。

## 1. 讀完整圖錄，不只看封面照片

把錢幣的年份、版別、重量、尺寸、評級、來源、瑕疵註記和退貨條款抄下。圖錄形容詞如漂亮、罕見可作參考，不能代替你對同版資料和照片的核對。影像不足時，先提出問題或放棄出價。

## 2. 核實出價單位與費用

不同平台可能以港元、外幣或不同最小加價幅度計算。落槌後的買家佣金、支付手續費、運費、保險和匯兌成本，會令總額明顯高於螢幕數字。出價前用以下概念估算：最高總成本等於最高落槌價加上佣金、付款費、運送與保險及稅費預留。

## 3. 只比較可比的成交

成交紀錄必須同時接近：同一版別、相近品相、相同是否已評級、相近拍賣時間和近似市場。把一枚罕見高分幣的價格套在普通流通品，或以零售標價代替成交價，都會把估值帶偏。

## 4. 寫下最高落槌價

先從總成本倒推最高落槌價，寫在紙上或備忘錄中。代理出價可以幫你守住上限，但前提是上限已經過計算；它不是用來追價的工具。若有多個標的，要把總預算分配好，避免前幾項已耗盡後面真正想要的錢幣。

## 5. 檢查規則、6. 保持節奏、7. 得標後整理

確認付款期限、退貨或爭議流程、跨境寄送限制和保險責任。最後數分鐘最容易被情緒帶動；若已達上限，不要因為只多一次而改變規則。得標後保存圖錄截圖、成交頁、付款紀錄、包裝照片和收據，收貨時核對標的、評級編號和描述，再把資料加進藏品紀錄。`,
      },
      {
        slug: 'hong-kong-coins-collecting-guide',
        title: '香港流通硬幣收藏導讀：從年份、設計到套裝',
        category: '知識',
        imageUrl: '/guides/hong-kong-coins-guide.svg',
        excerpt: '以日常港幣硬幣作起點，認識年份、君主肖像、面值和發行包裝如何形成可研究的香港收藏主題。',
        content: `香港流通硬幣是很適合入門的本地收藏題目：資料相對容易找到、面值系統清楚，而且每枚硬幣都連結到不同時期的公共生活。它不必從稀有年份或高價版別開始；一套自己親手整理、來源清楚的常見年份，也可以帶來完整的研究樂趣。

## 先建立面值乘年份的收藏框架

把目標拆成一張表：先列出你想收藏的面值，再列年份和設計類型。香港硬幣曾出現不同君主肖像及多次設計調整；同一面值在不同時期亦可能有材質、直徑或邊部差異。使用香港金融管理局、博物館或可靠目錄的資料，為每個格子留下來源註記，而不是憑印象填寫。

| 收藏方法 | 適合誰 | 注意事項 |
|----------|--------|----------|
| 年份套裝 | 喜歡完成感的新手 | 先決定是否包括所有面值、紀念發行及不同設計 |
| 設計主題 | 對肖像、植物或紋章有興趣 | 應分辨流通版、紀念版與樣幣資料 |
| 未流通套裝 | 重視原裝包裝與品相 | 觀察外包裝、封條和硬幣是否受潮變質 |
| 錯版研究 | 已熟悉正常版別的收藏者 | 必須以可驗證資料排除人為損傷 |

## 看懂常見與難找的差別

年份較早不必然罕有，發行量少也不必然價格高。實際可得性、保存狀態、是否有大量存貨釋出，以及本地需求都會影響市場。比較時要分清散幣、原卷、官方套裝和已評級品；同一日期的硬幣，在這些狀態下並不是同一種商品。

## 從找零開始的正確做法

日常找零可以是有趣的來源，但不要用清潔劑、拋光布或硬物把舊幣翻新。先放入無 PVC 的紙套或小容器，記下取得日期和大概來源；有趣的年份、明顯不同的設計或疑似錯版，才另外拍照研究。每次補一枚幣時，記下面值、年份、設計、材質、狀態、來源、價格和照片，讓收藏保持可驗證。`,
      },
      {
        slug: 'reading-coin-auction-records',
        title: '如何閱讀錢幣拍賣成交紀錄：把價格放回脈絡',
        category: '拍賣',
        imageUrl: '/guides/auction-records-guide.svg',
        excerpt: '成交價是有用的市場訊號，但必須連同品相、佣金、時間和來源閱讀，才不會把單一數字誤當估值答案。',
        content: `拍賣成交紀錄能幫助收藏者理解市場，不過它回答的是某一枚具體錢幣在某個時間、某個場次以多少價格成交，不是所有同名錢幣都值多少。正確閱讀成交紀錄，重點在於找出可比性和成本，而不是收集最高價截圖。

## 先辨認紀錄中的四個價格

同一成交頁可能同時出現估價、起拍價、落槌價和含佣成交價。估價是拍賣方的預期範圍；落槌價是競投停止時的數字；含佣成交價才較接近買方在該場次支付的價格。若你要比較不同拍賣行或不同平台，必須確認各自是否已包括買家佣金、稅項或其他費用。

## 找到真正可比的標的

建立自己的比較欄位，而不只是保存連結。最少包括幣種、年份、版別、材質、評級或品相、是否有清洗或修補、拍賣日期、落槌價和含佣價。只選擇相近的紀錄，寧可少而準；相隔多年、不同版別或品相跨度很大的價格，最多只能作背景參考。

| 檢查欄位 | 為何重要 |
|----------|----------|
| 版別與細節 | 同一年份可能有截然不同的稀有度與需求 |
| 品相與表面 | 分數相近也可能因清洗、彩虹包漿或刮痕而差異很大 |
| 來源與證書 | 有清楚來源、舊藏標籤或認證資料的錢幣，市場反應可能不同 |
| 時間與地點 | 匯率、季節、專題拍賣和買家群體都會影響一場成交 |

## 用範圍代替單一市價

把最接近的多筆紀錄整理成範圍，並記下中位數或常見區間；若只有一筆紀錄，誠實標示樣本不足。高價成交可能是兩位買家剛好激烈競爭，也可能反映特殊來源；低價成交也可能來自照片不足、描述保守或場次受眾較少。成交價是談判和出價的參考，不是保證日後出售一定能複製的回報。`,
      },
      ];

      for (const article of seedArticles) {
        await pool.execute(
          `INSERT INTO articles (slug, title, excerpt, content, imageUrl, category, isPublished, publishedAt)
           VALUES (?, ?, ?, ?, ?, ?, 1, NOW())
           ON DUPLICATE KEY UPDATE imageUrl = COALESCE(imageUrl, VALUES(imageUrl))`,
          [article.slug, article.title, article.excerpt, article.content, article.imageUrl, article.category]
        );
      }
      // SEO merge: coin-storage-guide -> coin-storage-practical-guide (idempotent, keeps old row unpublished)
      try {
        const [guideRows]: any = await pool.execute("SELECT slug, content FROM articles WHERE slug IN ('coin-storage-guide','coin-storage-practical-guide')");
        const oldGuide = guideRows?.find((r: any) => r.slug === "coin-storage-guide");
        const keepGuide = guideRows?.find((r: any) => r.slug === "coin-storage-practical-guide");
        if (oldGuide && keepGuide) {
          const marker = "<!-- merged-from-coin-storage-guide -->";
          if (!String(keepGuide.content || "").includes(marker)) {
            const sections = String(oldGuide.content || "").split(/\n(?=##\s)/);
            const unique = sections.filter((sec: string) => {
              const h = sec.match(/^##\s+(.+)/)?.[1]?.trim();
              return !!h && !String(keepGuide.content || "").includes(h);
            });
            const intro = sections[0] && !sections[0].trimStart().startsWith("##") ? sections[0].trim() : "";
            const addition = [intro, ...unique].filter(Boolean).join("\n\n");
            if (addition) {
              await pool.execute("UPDATE articles SET content = CONCAT(content, ?, ?) WHERE slug = 'coin-storage-practical-guide'", ["\n\n" + marker + "\n\n## 補充：存放工具、環境要求與定期查驗\n\n", addition]);
            }
          }
          await pool.execute("UPDATE articles SET isPublished = 0 WHERE slug = 'coin-storage-guide'");
        }
      } catch (e) { console.warn("[articles] coin-storage merge skipped", e); }
    })().catch((error) => {
      articlesReadyPromise = null;
      throw error;
    });
  }
  await articlesReadyPromise;
}

export async function getAllArticles(): Promise<any[]> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT id, slug, title, excerpt, content, imageUrl, category, isPublished, publishedAt, createdAt, updatedAt FROM articles ORDER BY createdAt DESC'
  );
  return rows ?? [];
}

export async function getPublishedArticles(): Promise<any[]> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT id, slug, title, excerpt, imageUrl, category, publishedAt, updatedAt, createdAt FROM articles WHERE isPublished = 1 ORDER BY publishedAt DESC, createdAt DESC'
  );
  return rows ?? [];
}

export async function getArticleBySlug(slug: string): Promise<any | null> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    'SELECT * FROM articles WHERE slug = ? AND isPublished = 1 LIMIT 1',
    [slug]
  );
  return (rows ?? [])[0] ?? null;
}

export async function createArticle(data: {
  slug: string; title: string; excerpt?: string; content: string;
  imageUrl?: string; category?: string; isPublished: number; publishedAt?: string | null;
}): Promise<number> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  const [result]: any = await pool.execute(
    'INSERT INTO articles (slug, title, excerpt, content, imageUrl, category, isPublished, publishedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [data.slug, data.title, data.excerpt ?? null, data.content, data.imageUrl ?? null, data.category ?? null,
     data.isPublished, data.publishedAt ?? (data.isPublished ? new Date() : null)]
  );
  return result.insertId;
}

export async function updateArticle(id: number, data: {
  slug?: string; title?: string; excerpt?: string | null; content?: string;
  imageUrl?: string | null; category?: string | null; isPublished?: number; publishedAt?: string | null;
}): Promise<void> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  const sets: string[] = [];
  const params: any[] = [];
  if (data.slug !== undefined) { sets.push('slug = ?'); params.push(data.slug); }
  if (data.title !== undefined) { sets.push('title = ?'); params.push(data.title); }
  if (data.excerpt !== undefined) { sets.push('excerpt = ?'); params.push(data.excerpt); }
  if (data.content !== undefined) { sets.push('content = ?'); params.push(data.content); }
  if (data.imageUrl !== undefined) { sets.push('imageUrl = ?'); params.push(data.imageUrl); }
  if (data.category !== undefined) { sets.push('category = ?'); params.push(data.category); }
  if (data.publishedAt !== undefined) { sets.push('publishedAt = ?'); params.push(data.publishedAt); }
  if (data.isPublished !== undefined) {
    sets.push('isPublished = ?'); params.push(data.isPublished);
    if (data.isPublished && data.publishedAt === undefined) { sets.push('publishedAt = COALESCE(publishedAt, NOW())'); }
  }
  if (sets.length === 0) return;
  params.push(id);
  await pool.execute(`UPDATE articles SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function deleteArticle(id: number): Promise<void> {
  await ensureArticlesReady();
  const pool = await getRawPool();
  await pool.execute('DELETE FROM articles WHERE id = ?', [id]);
}
