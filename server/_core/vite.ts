import express, { type Express } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";
import { getArticleBySlug, getAuctionById, getAuctionImages, getMerchantProduct, getProductGallery, listProductGalleryItems, getProductGalleryItem } from "../db";
import { getCollectionPostForOg } from "../community";
import { getCurrencySymbol } from "./currency";

/**
 * Format auction end time for display in OG description.
 * Output example: "2026年4月16日 (三) 晚上11:00"
 *
 * IMPORTANT: 必須強制用 Asia/Hong_Kong 時區。Railway/Linux server 預設用 UTC，
 * 直接用 d.getHours() 會將 23:00 HKT 顯示成 15:00 (下午3:00)。
 */
function formatEndTime(endTime: Date): string {
  const d = new Date(endTime);
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  // 用 Intl.DateTimeFormat 攞返 HKT 嘅 parts
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const year = parseInt(get("year"), 10);
  const month = parseInt(get("month"), 10);
  const day = parseInt(get("day"), 10);
  // 由 Intl 直接攞 HKT 嘅 weekday（en-US short：Sun/Mon/Tue/Wed/Thu/Fri/Sat）
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdays[wkMap[get("weekday")] ?? 0];
  let hours = parseInt(get("hour"), 10);
  if (hours === 24) hours = 0; // Intl 有時返 "24" 代表午夜
  const minutes = get("minute");

  let period: string;
  let displayHour: number;
  if (hours < 6) {
    period = "凌晨";
    displayHour = hours;
  } else if (hours < 12) {
    period = "上午";
    displayHour = hours;
  } else if (hours === 12) {
    period = "中午";
    displayHour = 12;
  } else if (hours < 18) {
    period = "下午";
    displayHour = hours - 12;
  } else {
    period = "晚上";
    displayHour = hours - 12;
  }

  return `${year}年${month}月${day}日 (${weekday}) ${period}${displayHour}:${minutes}`;
}

/**
 * Inject Open Graph meta tags into HTML for auction detail pages.
 * This enables rich previews when sharing auction links on social media.
 *
 * Key decisions:
 * - og:site_name = "hongxcollections" so the site name always appears
 * - og:title = auction title + price (concise)
 * - og:description includes end time and call-to-action
 * - og:url is included (required by Facebook for proper link preview)
 * - og:image includes width/height hints for high-quality rendering
 */

// SEO prerender: real heading/text inside #root so crawlers see content
// before JS runs; React replaces #root children on load.
const escSeo = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function plainTextSeo(value: unknown, max = 1400): string {
  return String(value ?? "").replace(/<[^>]*>/g, " ")
    .replace(/[#>*_`|~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
function injectSeoBody(html: string, heading: string, lines: Array<string | null | undefined>): string {
  if (!heading || html.includes('id="seo-prerender"')) return html;
  const paras = lines
    .map((line) => plainTextSeo(line))
    .filter((line, i, arr) => line.length > 0 && arr.indexOf(line) === i)
    .map((line) => `<p>${escSeo(line)}</p>`)
    .join("");
  const block = `<main id="seo-prerender" style="max-width:860px;margin:0 auto;padding:24px;font-family:sans-serif;line-height:1.7"><h1>${escSeo(plainTextSeo(heading, 200))}</h1>${paras}</main>`;
  if (html.includes('<div id="root">'))
    return html.replace('<div id="root">', '<div id="root">' + block);
  return html.replace("</body>", block + "</body>");
}
const CANONICAL_PROD_ORIGIN = "https://hongxcollections.com";

function isNonProductionHost(host: string): boolean {
  const cleanHost = String(host || "").trim().toLowerCase();
  if (!cleanHost) return false;
  return !/^(?:www\.)?hongxcollections\.com(?::\d+)?$/.test(cleanHost);
}

/**
 * Inject page-specific meta tags for static pages (home, auctions list, merchants, guides, plans, about, etc.).
 * Returns modified HTML or null if not a known static page.
 */

async function injectMerchantPageMeta(html: string, reqPath: string, base: string): Promise<string | null> {
  const m = reqPath.match(/^\/merchants\/(\d+)\/?$/);
  if (!m) return null;
  try {
    const { getDb } = await import("../db");
    const { eq } = await import("drizzle-orm");
    const { virtualShops, merchantApplications, users } = await import("../../drizzle/schema");
    const db = await getDb();
    if (!db) return null;
    const uid = Number(m[1]);
    const shopRows = await db.select().from(virtualShops).where(eq(virtualShops.merchantUserId, uid)).limit(1);
    const appRows = await db.select().from(merchantApplications).where(eq(merchantApplications.userId, uid)).limit(1);
    const userRows = await db.select().from(users).where(eq(users.id, uid)).limit(1);
    const shopName = plainTextSeo(shopRows[0]?.shopName || appRows[0]?.merchantName || userRows[0]?.name || "", 80);
    if (!shopName) return null;
    const intro = plainTextSeo(shopRows[0]?.selfIntro || "", 300);
    const title = `${shopName}｜香港錢幣・紀念鈔・評級幣 - hongxcollections`;
    const description = intro || `${shopName}喺 hongxcollections 嘅商戶店鋪，售賣香港錢幣、紀念鈔同評級幣，查看最新貨品同拍賣。`;
    const url = `${CANONICAL_PROD_ORIGIN}/merchants/${uid}`;
    const esc = escSeo;
    let out = html;
    out = out.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
    out = out.replace(/<meta name="description" content="[^"]*"\s*\/>/, `<meta name="description" content="${esc(description)}" />`);
    out = out.replace(/<link rel="canonical" href="[^"]*"\s*\/>/, `<link rel="canonical" href="${url}" />`);
    const og = `<meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(description)}" /><meta property="og:url" content="${url}" /><meta property="og:type" content="website" />`;
    out = out.replace("</head>", og + "</head>");
    return injectSeoBody(out, shopName, [description, intro]);
  } catch { return null; }
}
function injectStaticPageMeta(html: string, reqPath: string, _base: string): string | null {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const prodBase = CANONICAL_PROD_ORIGIN;
  const defaultOgImage = `${prodBase}/og-default.jpg`;

  const pages: Record<string, { title: string; description: string; canonical: string; crumbName?: string }> = {
    "/": {
      title: "hongxcollections.com | 香港錢幣拍賣 · 紀念鈔 · 評級幣即時成交",
      description: "香港專業錢幣網上拍賣及商戶直銷平台，匯聚古幣、香港錢幣、紀念鈔、PCGS／NGC 評級幣及 TCG 卡牌，免費登記立即競投。",
      canonical: `${prodBase}/`,
    },
    "/auctions": {
      title: "香港錢幣拍賣｜所有拍品 — hongxcollections",
      description: "瀏覽香港最齊全的錢幣拍賣列表，涵蓋古幣、PCGS／NGC 評級幣、紀念幣、紀念鈔與中港澳舊紙幣，免費登記即可出價競投。",
      canonical: `${prodBase}/auctions`,
      crumbName: "錢幣拍賣",
    },
    "/merchants": {
      title: "香港錢幣商戶市集 — hongxcollections",
      description: "香港認證錢幣商戶一覽，選購古幣、紀念幣、紀念鈔、評級幣及各類收藏品，直接與商戶安全交易。",
      canonical: `${prodBase}/merchants`,
      crumbName: "錢幣商戶",
    },
    "/guides": {
      title: "香港錢幣收藏知識庫 — hongxcollections",
      description: "由香港錢幣研究編輯部整理的原創收藏指南，涵蓋錢幣辨偽、PCGS 與 NGC 評級、保存防潮、香港硬幣、紀念鈔及拍賣出價實務。",
      canonical: `${prodBase}/guides`,
      crumbName: "錢幣知識庫",
    },
    "/plans": {
      title: "會員及商戶方案 — hongxcollections",
      description: "了解 hongxcollections 各級會員及商戶訂閱方案，享受更多錢幣競投優惠、優先預覽及商戶刊登功能。",
      canonical: `${prodBase}/plans`,
      crumbName: "會員及商戶方案",
    },
    "/about": {
      title: "關於我們｜香港錢幣拍賣平台 — hongxcollections",
      description: "認識 hongxcollections（大BB錢幣店協力打造）香港錢幣拍賣與藏家社群平台，專注古幣、紀念鈔、評級幣透明安全交易。",
      canonical: `${prodBase}/about`,
      crumbName: "關於我們",
    },
    "/collection-square": {
      title: "藏家天地｜香港錢幣收藏社群 — hongxcollections",
      description: "香港錢幣與紙鈔藏家交流廣場，分享古幣開箱、紀念鈔評級心得、珍稀藏品鑑賞與收藏故事。",
      canonical: `${prodBase}/collection-square`,
      crumbName: "藏家天地",
    },
    "/daily-challenge": {
      title: "每日錢幣知識挑戰 — hongxcollections",
      description: "每日參與香港錢幣與古幣趣味問答挑戰，累積會員積分並認識各類紀念鈔與評級幣知識。",
      canonical: `${prodBase}/daily-challenge`,
      crumbName: "每日挑戰",
    },
    "/group-auctions": {
      title: "商戶專場拍賣 — hongxcollections",
      description: "瀏覽各大香港錢幣商戶舉辦的專場拍賣會，集中競投精選評級幣、古幣及紀念鈔。",
      canonical: `${prodBase}/group-auctions`,
      crumbName: "專場拍賣",
    },
    "/cardzx": {
      title: "CardZx AI 卡片鑑定 — hongxcollections",
      description: "上傳卡片照片，AI 即時識別品名、套裝、稀有度及市場估值，支援 Pokémon、龍珠、One Piece、MTG 等主流 TCG。",
      canonical: `${prodBase}/cardzx`,
      crumbName: "CardZx AI 鑑定",
    },
    "/cardzx/market": {
      title: "CardZx 卡牌交易市集 — hongxcollections",
      description: "香港 TCG 卡牌買賣市集，瀏覽 Pokémon、龍珠、One Piece 等熱門卡牌現貨與求購資訊。",
      canonical: `${prodBase}/cardzx/market`,
      crumbName: "卡牌市集",
    },
    "/cardzx/collection": {
      title: "我的 CardZx 卡冊 — hongxcollections",
      description: "CardZx AI 卡片鑑定卡冊，記錄你的 TCG 收藏品名、稀有度及估值總覽。",
      canonical: `${prodBase}/cardzx/collection`,
    },
    "/privacy": {
      title: "隱私政策 — hongxcollections",
      description: "查閱 hongxcollections 香港錢幣拍賣平台的個人資料收集、使用及私隱保護政策。",
      canonical: `${prodBase}/privacy`,
      crumbName: "隱私政策",
    },
    "/terms": {
      title: "服務條款 — hongxcollections",
      description: "查閱 hongxcollections 香港錢幣拍賣平台的會員競投規則、商戶交易規範及服務條款。",
      canonical: `${prodBase}/terms`,
      crumbName: "服務條款",
    },
  };

  let page = pages[reqPath];
  // /merchants/:userId — 商戶店鋪頁（WeChat / 瀏覽器 tab title 用）
  if (!page && /^\/merchants\/\d+\/?$/.test(reqPath)) {
    const normalized = reqPath.replace(/\/$/, "");
    page = {
      title: "香港錢幣商戶店鋪｜hongxcollections",
      description: "香港錢幣商戶專頁 — 選購古幣、紀念幣、紀念鈔、評級幣及舊紙幣，即時競投，安心交收。",
      canonical: `${prodBase}${normalized}`,
      crumbName: "商戶店鋪",
    };
  }
  if (!page) return null;

  const jsonLdScripts: string[] = [];
  if (reqPath === "/") {
    const orgJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "hongxcollections",
      "alternateName": ["Hong X Collections", "hongxcollections.com", "大BB錢幣店"],
      "url": prodBase,
      "logo": defaultOgImage,
      "description": page.description,
      "areaServed": "HK",
      "contactPoint": {
        "@type": "ContactPoint",
        "contactType": "customer service",
        "availableLanguage": ["zh-HK", "zh-TW"],
      },
    });
    const websiteJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "hongxcollections",
      "url": prodBase,
      "inLanguage": "zh-HK",
      "potentialAction": {
        "@type": "SearchAction",
        "target": {
          "@type": "EntryPoint",
          "urlTemplate": `${prodBase}/auctions?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    });
    jsonLdScripts.push(
      `<script type="application/ld+json">${orgJsonLd}</script>`,
      `<script type="application/ld+json">${websiteJsonLd}</script>`
    );
  } else if (page.crumbName) {
    const breadcrumbJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "首頁", "item": `${prodBase}/` },
        { "@type": "ListItem", "position": 2, "name": page.crumbName, "item": page.canonical },
      ],
    });
    jsonLdScripts.push(`<script type="application/ld+json">${breadcrumbJsonLd}</script>`);
  }

  const metaTags = [
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}" />`,
    `<link rel="canonical" href="${esc(page.canonical)}" />`,
    `<meta property="og:title" content="${esc(page.title)}" />`,
    `<meta property="og:description" content="${esc(page.description)}" />`,
    `<meta property="og:url" content="${esc(page.canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="hongxcollections" />`,
    `<meta property="og:image" content="${esc(defaultOgImage)}" />`,
    `<meta property="og:locale" content="zh_HK" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(page.title)}" />`,
    `<meta name="twitter:description" content="${esc(page.description)}" />`,
    `<meta name="twitter:image" content="${esc(defaultOgImage)}" />`,
    ...jsonLdScripts,
  ].join("\n    ");

  let result = html
    .replace(/<title>[^<]*<\/title>/gi, "")
    .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
    .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
  // 一定要 inject 喺 <meta name="viewport"> 之後 / <script>/<link> 之前。
  // Facebook OG parser 撞到 <script type="module"> 或 <link> 之後嘅 og 標籤會
  // 直接忽略（佢假設 metadata 一定喺 head 頂部）。原本 inject 喺 </head> 前
  // 會排喺所有 script/link 之後 → FB silently drop og:title / og:description。
  const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
  // 用 function replacement 避免 String.replace `$1` `$&` substitution
  // （metaTags 入面如有 `$10` 之類會被當 capture group reference 替換）
  result = viewportRe.test(result)
    ? result.replace(viewportRe, (m) => `${m}\n    ${metaTags}`)
    : result.replace("</head>", () => `    ${metaTags}\n  </head>`);
  return result;
}

async function injectGuideArticleMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  const match = reqPath.match(/^\/guides\/([a-z0-9-]+)$/i);
  if (!match) return null;

  try {
    const article = await getArticleBySlug(match[1]);
    if (!article) return null;

    const esc = (value: string) => value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const plainContent = String(article.content ?? "")
      .replace(/[#|*_`>-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const description = String(article.excerpt ?? "").trim()
      || `${plainContent.slice(0, 155)}${plainContent.length > 155 ? "…" : ""}`;
    const fullUrl = `${protocol}://${host}${reqPath}`;
    const imageUrl = article.imageUrl
      ? (String(article.imageUrl).startsWith("http")
        ? String(article.imageUrl)
        : `${protocol}://${host}${String(article.imageUrl).startsWith("/") ? "" : "/"}${article.imageUrl}`)
      : `${protocol}://${host}/og-default.jpg`;
    const publishedAt = article.publishedAt ? new Date(article.publishedAt).toISOString() : undefined;
    const updatedAt = article.updatedAt ? new Date(article.updatedAt).toISOString() : publishedAt;
    const title = `${article.title}｜錢幣知識庫`;
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Article",
      "headline": article.title,
      "description": description,
      "url": fullUrl,
      "mainEntityOfPage": fullUrl,
      "image": imageUrl,
      "inLanguage": "zh-HK",
      "articleSection": article.category || "錢幣收藏",
      "author": {
        "@type": "Organization",
        "name": "香港錢幣研究編輯部",
      },
      "publisher": {
        "@type": "Organization",
        "name": "hongxcollections",
        "url": `${protocol}://${host}`,
      },
      ...(publishedAt ? { "datePublished": publishedAt } : {}),
      ...(updatedAt ? { "dateModified": updatedAt } : {}),
    });

    const metaTags = [
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}" />`,
      `<meta name="robots" content="index, follow, max-image-preview:large" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<meta property="og:type" content="article" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(title)}" />`,
      `<meta property="og:description" content="${esc(description)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:image" content="${esc(imageUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      publishedAt ? `<meta property="article:published_time" content="${esc(publishedAt)}" />` : "",
      updatedAt ? `<meta property="article:modified_time" content="${esc(updatedAt)}" />` : "",
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${esc(title)}" />`,
      `<meta name="twitter:description" content="${esc(description)}" />`,
      `<meta name="twitter:image" content="${esc(imageUrl)}" />`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:|article:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="(?:description|robots)"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (viewport) => `${viewport}\n    ${metaTags}`)
      : result.replace("</head>", () => `    ${metaTags}\n  </head>`);
    return injectSeoBody(result, article.title, [description, article.content]);
  } catch (error) {
    console.error("[SEO] Guide article meta injection failed:", error);
    return null;
  }
}

function shouldNoIndexRequest(reqPath: string, host?: string): boolean {
  if (host && isNonProductionHost(host)) return true;
  const noIndexPatterns = [
    /^\/admin(?:\/|$)/,
    /^\/login\/?$/,
    /^\/profile\/?$/,
    /^\/bid-history\/?$/,
    /^\/favorites\/?$/,
    /^\/messages(?:\/|$)/,
    /^\/merchant(?:\/|$)/,
    /^\/merchant-(?:center|apply|dashboard|orders|refund-requests|settings|auctions|sessions)(?:\/|$)/,
    /^\/merchant-products\/?$/,
    /^\/collection-square\/new\/?$/,
    /^\/cardzx\/collection\/?$/,
    /^\/cardzx\/market\/(?:my|sell|wtb)\/?$/,
    /^\/group\/\d+\/(?:edit|flyer)\/?$/,
    /^\/virtual-store(?:\/|$)/,
    /^\/v(?:\/|$)/, /^\/register\/?$/, /^\/subscriptions(?:\/|$)/, /^\/daily-challenge(?:\/|$)/, /^\/s\//,
  ];
  return noIndexPatterns.some((pattern) => pattern.test(reqPath));
}

function applyIndexingPolicy(html: string, reqPath: string, host?: string): string {
  if (host && host.startsWith("share.")) {
    const cleanPath = (reqPath || "/").replace(/\/$/, "") || "/";
    const mainUrl = CANONICAL_PROD_ORIGIN + cleanPath;
    html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/>/, `<link rel="canonical" href="${mainUrl}" />`);
    if (!html.includes('rel="canonical"'))
      html = html.replace("</head>", `<link rel="canonical" href="${mainUrl}" /></head>`);
  }
  if (!shouldNoIndexRequest(reqPath, host)) return html;

  const robotsTag = `<meta name="robots" content="noindex, nofollow, noarchive" />`;
  const cleaned = html.replace(/<meta\s+(?:name|property)="robots"[^>]*\/?>/gi, "");
  const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
  return viewportRe.test(cleaned)
    ? cleaned.replace(viewportRe, (viewport) => `${viewport}\n    ${robotsTag}`)
    : cleaned.replace("</head>", () => `    ${robotsTag}\n  </head>`);
}

async function injectSessionOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  // req.path 喺 Express 係原始 URL-encoded 路徑（唔自動 decode）。
  // 含中文 slug 時 %E5%A4%A7bb... 唔 match \u4e00-\u9fa5，必須先 decode。
  let decodedPath = reqPath;
  try { decodedPath = decodeURIComponent(reqPath); } catch { /* malformed encoding，保留原 path */ }
  const m = decodedPath.match(/^\/s\/(\d+)\/([A-Za-z0-9\-_\u4e00-\u9fa5]{1,80})$/);
  if (!m) return null;
  try {
    const merchantUserId = parseInt(m[1], 10);
    const slug = m[2];
    const { getDb } = await import("../db");
    const { merchantAuctionSessions } = await import("../../drizzle/schema");
    const { and, eq } = await import("drizzle-orm");
    const db = await getDb();
    const [session] = await db.select().from(merchantAuctionSessions)
      .where(and(eq(merchantAuctionSessions.merchantUserId, merchantUserId), eq(merchantAuctionSessions.slug, slug)))
      .limit(1);
    if (!session || session.status === "draft") return null;

    const stripHtml = (s: string) => s.replace(/<[^>]*>?/g, "").replace(/&lt;[^&]*?&gt;/gi, "");
    const rawTitle = stripHtml(session.title).replace(/\s+/g, " ").trim();
    // 同 auction/product 保持一致：title 截 25 字，避免過長被 FB parser drop
    const titleForOg = rawTitle.length > 25 ? rawTitle.slice(0, 25) + "…" : rawTitle;
    const ogTitle = `${titleForOg} | hongxcollections.com`;
    // 結束時間只用 M月D日（唔用 formatEndTime，避免括號+中文時間詞觸發 FB silent drop）
    const endD = new Date(session.endAt);
    const endStr = `${endD.getMonth() + 1}月${endD.getDate()}日`;
    const ogDesc = `專場拍賣 | ${rawTitle} | ${session.itemCount ?? 0} 件商品 | 結束 ${endStr} | 香港錢幣拍賣`;
    const fullUrl = `${protocol}://${host}${reqPath}`;
    // 同 auction / product / community 一樣：用 server proxy 繞過 S3 IP 封鎖
    // 直接用 session.coverImage（S3 URL）會令 FB 爬蟲拿到 403，無法顯示圖片
    const ogImageUrl = session.coverImage ? `${protocol}://${host}/api/og-image-session/${session.id}` : "";
    const imgMime = "image/jpeg";
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    // Use function callback to avoid `$1`/`$&` substitution if user's title contains $-tokens
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (mm) => `${mm}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for session /s/${merchantUserId}/${slug}: title="${ogTitle}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Session inject error:", err);
    return null;
  }
}

async function injectGroupAuctionOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  const m = reqPath.match(/^\/group\/(\d+)$/);
  if (!m) return null;
  try {
    const roundId = parseInt(m[1], 10);
    const { getGroupAuctionRoundForOg } = await import("../db");
    const round = await getGroupAuctionRoundForOg(roundId);
    if (!round || round.status === "draft") return null;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const rawTitle = round.title.replace(/\s+/g, " ").trim();
    const titleForOg = rawTitle.length > 25 ? rawTitle.slice(0, 25) + "…" : rawTitle;

    // 結束時間只用 M月D日（唔用括號+中文時間詞，避免 FB silent drop）
    let endStr = "";
    if (round.endAt) {
      const d = new Date(round.endAt);
      if (!isNaN(d.getTime())) endStr = `${d.getMonth() + 1}月${d.getDate()}日`;
    }

    const ogTitle = [
      titleForOg,
      `共${round.itemCount}件`,
      endStr ? `結拍${endStr}` : null,
      "hongxcollections.com",
    ].filter(Boolean).join(" | ");

    const ogDesc = `團購拍賣 | ${rawTitle} | ${round.itemCount} 件拍賣品${endStr ? ` | 結拍 ${endStr}` : ""} | 香港錢幣拍賣`;

    const fullUrl = `${protocol}://${host}${reqPath}`;
    const ogImageUrl = round.coverImage ? `${protocol}://${host}/api/og-image-group/${roundId}` : "";
    const imgMime = "image/jpeg";

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (mm) => `${mm}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for group auction /group/${roundId}: title="${ogTitle}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Group auction inject error:", err);
    return null;
  }
}

async function injectGroupAuctionItemOgMeta(html: string, reqPath: string, reqQuery: Record<string, string | string[] | undefined>, protocol: string, host: string): Promise<string | null> {
  const m = reqPath.match(/^\/group\/(\d+)\/bid$/);
  if (!m) return null;
  const rawItem = reqQuery["item"];
  const itemIdStr = Array.isArray(rawItem) ? rawItem[0] : rawItem;
  if (!itemIdStr) return null;
  const itemId = parseInt(itemIdStr, 10);
  if (isNaN(itemId) || itemId <= 0) return null;
  try {
    const { getGroupAuctionItemWithRoundForOg } = await import("../db");
    const item = await getGroupAuctionItemWithRoundForOg(itemId);
    if (!item || item.roundStatus === "draft") return null;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const titleTrimmed = item.title.length > 25 ? item.title.slice(0, 25) + "…" : item.title;
    const lotPart = item.lotNumber ? `。${item.lotNumber}` : "";

    let endStr = "";
    if (item.endAt) {
      const d = new Date(item.endAt);
      if (!isNaN(d.getTime())) endStr = `${d.getMonth() + 1}月${d.getDate()}日`;
    }

    const ogTitle = [
      `${titleTrimmed}${lotPart}`,
      endStr ? `結拍${endStr}` : null,
      "hongxcollections.com",
    ].filter(Boolean).join(" | ");

    const ogDesc = `${item.title}${item.lotNumber ? `。${item.lotNumber}` : ""}${endStr ? ` | 結拍 ${endStr}` : ""} | 香港錢幣拍賣 | 團購競拍`;
    const fullUrl = `${protocol}://${host}${reqPath}?item=${itemId}`;
    const ogImageUrl = item.firstImageUrl ? `${protocol}://${host}/api/og-image-group-item/${itemId}` : "";
    const imgMime = "image/jpeg";

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (mm) => `${mm}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for group auction item /group/${m[1]}/bid?item=${itemId}: title="${ogTitle}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Group auction item inject error:", err);
    return null;
  }
}

async function injectOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  // Merchant auction session 公開頁
  const sessionInjected = await injectSessionOgMeta(html, reqPath, protocol, host);
  if (sessionInjected) return sessionInjected;

  // 團拍場次公開頁
  const groupInjected = await injectGroupAuctionOgMeta(html, reqPath, protocol, host);
  if (groupInjected) return groupInjected;

  const auctionMatch = reqPath.match(/^\/auctions\/(\d+)$/);
  if (!auctionMatch) return null;

  try {
    const auctionId = parseInt(auctionMatch[1], 10);
    const auction = await getAuctionById(auctionId);
    if (!auction) return null;

    const images = await getAuctionImages(auctionId);
    const hasImage = images.length > 0 && !!images[0].imageUrl;
    // Facebook 爬蟲 IP 被 S3 bucket policy 阻擋，直接用 S3 URL 會 403。
    // 改用伺服器代理拉圖再轉發，讓 Facebook 始終能取得圖片。
    const ogImageUrl = hasImage
      ? `${protocol}://${host}/api/og-image/${auctionId}`
      : "";
    const imgMime = "image/jpeg";

    const currSymbol = getCurrencySymbol((auction as { currency?: string }).currency ?? "HKD");
    const startPrice = Number(auction.startingPrice).toLocaleString();
    const currPrice = Number(auction.currentPrice).toLocaleString();
    const endTimeStr = formatEndTime(new Date(auction.endTime));

    const stripHtmlA = (s: string) => s.replace(/<[^>]*>?/g, "").replace(/&lt;[^&]*?&gt;/gi, "");
    const rawTitle = stripHtmlA(auction.title).replace(/\s+/g, " ").trim();
    const titleForOg = rawTitle.length > 25 ? rawTitle.slice(0, 25) + "…" : rawTitle;
    const endDate = new Date(auction.endTime);
    const endMonthDay = `${endDate.getMonth() + 1}月${endDate.getDate()}日`;
    const ogTitle = (auction as any).isDisplayOnly ? rawTitle : `${titleForOg} | 起拍${currSymbol}${startPrice} | 目前${currSymbol}${currPrice} | 結標${endMonthDay} | hongxcollections.com`;
    const ogDesc = (auction as any).isDisplayOnly ? `FB競投｜現價 ${currSymbol}${currPrice}｜結標 ${endTimeStr}｜去 Facebook 原帖出價` : `${rawTitle} | 起拍 ${currSymbol}${startPrice} | 目前出價 ${currSymbol}${currPrice} | 結標 ${endTimeStr} | 香港錢幣拍賣 hongxcollections`;
    const fullUrl = `${protocol}://${host}${reqPath}`;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    // JSON-LD structured data for the auction (AuctionEvent + Product)
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      "name": auction.title,
      "description": ogDesc,
      "url": fullUrl,
      ...(ogImageUrl ? { "image": ogImageUrl } : {}),
      "offers": {
        "@type": "Offer",
        "priceCurrency": (auction as { currency?: string }).currency ?? "HKD",
        "price": Number(auction.currentPrice).toFixed(2),
        "availability": auction.status === "active"
          ? "https://schema.org/InStock"
          : "https://schema.org/SoldOut",
        "url": fullUrl,
        "seller": {
          "@type": "Organization",
          "name": "hongxcollections"
        }
      }
    });

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ].filter(Boolean).join("\n    ");

    // Strip ALL existing title, og:, twitter:, canonical, description, ld+json tags from index.html
    // before injecting auction-specific ones.
    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    // 用 function replacement 避免 String.replace `$1` substitution（ogMeta 入面 `$10` 之類會被當 capture group reference）
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for auction ${auctionId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return injectSeoBody(result, rawTitle, [ogDesc, auction.description]);
  } catch (err) {
    console.error("[OG Meta] Error generating OG tags:", err);
    return null;
  }
}

/**
 * Inject Open Graph meta tags into HTML for merchant product detail pages.
 * Mirrors injectOgMeta() above but for /merchant-products/:id URLs.
 * Independent function so existing auction OG / robots / bot code remains untouched.
 */
async function injectProductOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  const productMatch = reqPath.match(/^\/merchant-products\/(\d+)$/);
  if (!productMatch) return null;

  try {
    const productId = parseInt(productMatch[1], 10);
    const product = await getMerchantProduct(productId);
    if (!product) return null;
    // 私隱保護：hidden / sold 商品唔出 product OG meta（fall back 到 default index.html meta）
    if ((product as { status?: string }).status !== 'active') return null;

    let firstImage = "";
    try {
      const imgs = (product as { images?: string | null }).images;
      if (imgs) {
        const arr = JSON.parse(imgs);
        if (Array.isArray(arr) && arr.length > 0 && typeof arr[0] === "string") firstImage = arr[0];
      }
    } catch {}

    const ogImageUrl = firstImage
      ? `${protocol}://${host}/api/og-image-product/${productId}`
      : "";
    const imgMime = "image/jpeg";

    const currency = (product as { currency?: string }).currency ?? "HKD";
    const currSymbol = getCurrencySymbol(currency);
    const priceNum = Number((product as { price: string | number }).price);
    const priceText = priceNum === 0 ? "查詢格價" : `${currSymbol}${priceNum.toLocaleString()}`;
    const merchantName = (product as { merchantName?: string }).merchantName ?? "";

    const stripHtml = (s: string) => s.replace(/<[^>]*>?/g, "").replace(/&lt;[^&]*?&gt;/gi, "");
    const rawTitle = stripHtml(product.title).replace(/\s+/g, " ").trim();
    const titleForOg = rawTitle.length > 25 ? rawTitle.slice(0, 25) + "…" : rawTitle;
    const ogTitle = `${titleForOg} | ${priceText} | hongxcollections.com`;
    const rawDesc = stripHtml((product as { description?: string | null }).description?.toString() ?? "").replace(/\s+/g, " ").trim();
    const shortDesc = rawDesc.length > 100 ? rawDesc.slice(0, 100) + "…" : rawDesc;
    const ogDesc = `${rawTitle} | 出售價 ${priceText}${merchantName ? ` | ${merchantName}` : ""}${shortDesc ? ` | ${shortDesc}` : " | 歡迎查詢"} | hongxcollections`;
    const fullUrl = `${protocol}://${host}${reqPath}`;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      "name": rawTitle,
      "description": ogDesc,
      "url": fullUrl,
      ...(ogImageUrl ? { "image": ogImageUrl } : {}),
      "offers": {
        "@type": "Offer",
        "priceCurrency": currency,
        "price": Number((product as { price: string | number }).price).toFixed(2),
        "availability": (product as { status?: string }).status === "active"
          ? "https://schema.org/InStock"
          : "https://schema.org/SoldOut",
        "url": fullUrl,
        "seller": {
          "@type": "Organization",
          "name": merchantName || "hongxcollections"
        }
      }
    });

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    // 用 function replacement 避免 String.replace `$1` substitution（ogMeta 入面 `$10` 之類會被當 capture group reference）
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for product ${productId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return injectSeoBody(result, rawTitle, [ogDesc, priceText ? "售價 " + priceText : null, merchantName, rawDesc]);
  } catch (err) {
    console.error("[OG Meta] Error generating product OG tags:", err);
    return null;
  }
}

/**
 * Inject Open Graph meta tags for collection square (藏品社區) post detail pages.
 * Mirrors injectProductOgMeta() pattern but for /collection-square/:id URLs.
 * Independent function so existing auction / product OG / robots / bot code remains untouched.
 */
async function injectCollectionPostOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  const m = reqPath.match(/^\/collection-square\/(\d+)$/);
  if (!m) return null;

  try {
    const postId = parseInt(m[1], 10);
    const post = await getCollectionPostForOg(postId);
    if (!post) return null;

    const ogImageUrl = post.firstImageUrl
      ? `${protocol}://${host}/api/og-image-community/${postId}`
      : "";
    const imgMime = "image/jpeg";

    // 同 auction / product injectOgMeta() 一致：og:title 短 + 純標題（避 Facebook parser drop tag）。
    // 防護：用戶 paste HTML / og 標籤入 title / body 會令 og 標籤穿崩 leak 入 body。
    const stripHtmlC = (s: string) => s.replace(/<[^>]*>?/g, "").replace(/&lt;[^&]*?&gt;/gi, "");
    const intentLabel = post.intent === "seek_value" ? "求估價" : post.intent === "for_sale" ? "想出讓" : "藏品分享";
    const author = post.authorName ? ` | ${stripHtmlC(post.authorName)}` : "";
    const rawTitle = stripHtmlC(post.title).replace(/\s+/g, " ").trim();
    const titleForOg = rawTitle.length > 55 ? rawTitle.slice(0, 55) + "…" : rawTitle;
    const ogTitle = `${titleForOg} | 藏品社區`;
    const rawBody = stripHtmlC(post.body).replace(/\s+/g, " ").trim();
    const shortBody = rawBody.length > 120 ? rawBody.slice(0, 120) + "…" : rawBody;
    const tagPart = post.tags.length > 0 ? ` | #${post.tags.slice(0, 5).join(" #")}` : "";
    const ogDesc = `${rawTitle} | ${intentLabel}${author}${shortBody ? ` | ${shortBody}` : ""}${tagPart} | hongxcollections 藏品社區`;
    const fullUrl = `${protocol}://${host}${reqPath}`;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Article",
      "headline": post.title,
      "description": ogDesc,
      "url": fullUrl,
      ...(ogImageUrl ? { "image": ogImageUrl } : {}),
      ...(post.authorName ? { "author": { "@type": "Person", "name": post.authorName } } : {}),
      ...(post.createdAt ? { "datePublished": new Date(post.createdAt).toISOString() } : {}),
      ...(post.updatedAt ? { "dateModified": new Date(post.updatedAt).toISOString() } : {}),
      "publisher": {
        "@type": "Organization",
        "name": "hongxcollections"
      }
    });

    const ogMeta = [
      `<meta property="og:type" content="article" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    // 用 function replacement 避免 String.replace `$1` substitution（ogMeta 入面 `$10` 之類會被當 capture group reference）
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for collection post ${postId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating collection-post OG tags:", err);
    return null;
  }
}

async function injectCardZzzzOgMeta(html: string, reqPath: string, protocol: string, host: string): Promise<string | null> {
  const m = reqPath.match(/^\/cardzx\/card\/(\d+)$/);
  if (!m) return null;
  try {
    const cardId = parseInt(m[1], 10);
    const { getDb } = await import("../db");
    const db = getDb();
    const [rows] = await (db as any).execute(
      'SELECT cardName, cardNameJa, cardSet, rarity, marketPriceHKD, cardGame, imageThumb FROM pokeloverCards WHERE id = ? LIMIT 1',
      [cardId]
    );
    const card = (rows as any[])[0];
    if (!card) return null;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const name = (card.cardName ?? "CardZzz 卡片").toString();
    const nameForOg = name.length > 25 ? name.slice(0, 25) + "…" : name;
    const game = card.cardGame ? ` (${card.cardGame})` : "";
    const setPart = card.cardSet ? ` | ${card.cardSet}` : "";
    const pricePart = card.marketPriceHKD ? ` | HKD$${Number(card.marketPriceHKD).toLocaleString("en-HK")}` : "";
    const ogTitle = `${nameForOg}${game}${setPart}${pricePart} | hongxcollections.com`;
    const ogDesc = `AI 卡片鑑定：${name}${card.cardNameJa ? `（${card.cardNameJa}）` : ""}${setPart}${pricePart} | CardZzz by hongxcollections`;
    const fullUrl = `${protocol}://${host}${reqPath}`;
    const hasImage = !!card.imageThumb;
    const ogImageUrl = hasImage ? `${protocol}://${host}/api/og-image-card/${cardId}` : "";

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="image/jpeg" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m2) => `${m2}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for CardZzz card ${cardId}: title="${ogTitle}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating CardZzz card OG tags:", err);
    return null;
  }
}

/**
 * Inject OG meta for CardZx market browse page when ?cardName= query param is present.
 * Reads cardName, setName, setNumber, rarity, game, img from query params.
 * og:image served via /api/og-image-card-browse?url= proxy.
 */
function injectCardMarketBrowseOgMeta(html: string, reqPath: string, reqQuery: Record<string, string | string[] | undefined>, protocol: string, host: string): string | null {
  if (reqPath !== "/cardzx/market/browse") return null;
  const cardName = typeof reqQuery.cardName === "string" ? reqQuery.cardName.trim() : "";
  if (!cardName) return null;

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const gameIdMap: Record<string, string> = {
    pokemon: "Pokémon 寶可夢", yugioh: "遊戲王 Yu-Gi-Oh!", mtg: "MTG 萬智牌",
    digimon: "數碼暴龍 Digimon", lorcana: "Disney Lorcana",
  };
  const gameId = typeof reqQuery.game === "string" ? reqQuery.game.trim() : "";
  const gameLabel = gameIdMap[gameId] ?? "TCG 卡牌";
  const setName = typeof reqQuery.setName === "string" ? reqQuery.setName.trim() : "";
  const setNumber = typeof reqQuery.setNumber === "string" ? reqQuery.setNumber.trim() : "";
  const rarity = typeof reqQuery.rarity === "string" ? reqQuery.rarity.trim() : "";
  const imgUrl = typeof reqQuery.img === "string" ? reqQuery.img.trim() : "";

  const titleParts = [cardName.length > 20 ? cardName.slice(0, 20) + "…" : cardName, rarity, setNumber].filter(Boolean);
  const ogTitle = `${titleParts.join(" | ")} | ${gameLabel} | CardZx | hongxcollections.com`;
  const descParts = [cardName, rarity, setNumber, setName, gameLabel].filter(Boolean);
  const ogDesc = `${descParts.join(" · ")} | CardZx 卡牌市場 hongxcollections`;

  const fullUrl = `${protocol}://${host}${reqPath}?${Object.entries(reqQuery).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}`;
  const ogImageUrl = imgUrl ? `${protocol}://${host}/api/og-image-card-browse?url=${encodeURIComponent(imgUrl)}` : "";

  const ogMeta = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="hongxcollections" />`,
    `<meta property="og:title" content="${esc(ogTitle)}" />`,
    `<meta property="og:description" content="${esc(ogDesc)}" />`,
    `<meta property="og:url" content="${esc(fullUrl)}" />`,
    `<meta property="og:locale" content="zh_HK" />`,
    ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
    ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
    ogImageUrl ? `<meta property="og:image:type" content="image/jpeg" />` : "",
    ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
    ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
    `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
    `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
    ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
    `<meta name="description" content="${esc(ogDesc)}" />`,
    `<link rel="canonical" href="${esc(fullUrl)}" />`,
    `<title>${esc(ogTitle)}</title>`,
  ].filter(Boolean).join("\n    ");

  let result = html
    .replace(/<title>[^<]*<\/title>/gi, "")
    .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
    .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
  const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
  result = viewportRe.test(result)
    ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
    : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
  console.log(`[OG Meta] Injected for CardZx market browse: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
  return result;
}

async function injectCardMarketListingOgMeta(
  html: string, reqPath: string,
  reqQuery: Record<string, string | string[] | undefined>,
  protocol: string, host: string
): Promise<string | null> {
  if (reqPath !== "/cardzx/market") return null;
  const listingIdStr = typeof reqQuery.listing === "string" ? reqQuery.listing.trim() : "";
  if (!listingIdStr) return null;
  const listingId = parseInt(listingIdStr, 10);
  if (isNaN(listingId) || listingId <= 0) return null;

  try {
    const { getRawPool } = await import('../db') as any;
    const pool = await getRawPool();
    const [rows]: any = await pool.execute(
      'SELECT cardName, game, rarity, setName, setNumber, `condition`, priceHKD, photoUrlsJson, officialImageUrl FROM cardListings WHERE id = ? LIMIT 1',
      [listingId]
    );
    const row = (rows as any[])[0];
    if (!row) return null;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const gameIdMap: Record<string, string> = {
      pokemon: "Pokémon 寶可夢", yugioh: "遊戲王 Yu-Gi-Oh!", mtg: "MTG 萬智牌",
      onepiece: "航海王", dragonball: "龍珠", digimon: "數碼暴龍 Digimon", other: "其他",
    };
    const gameLabel = gameIdMap[row.game] ?? "TCG 卡牌";
    const cardName: string = row.cardName ?? "";
    const titleName = cardName.length > 25 ? cardName.slice(0, 25) + "…" : cardName;
    const price = Number(row.priceHKD).toLocaleString();
    const rarity: string = row.rarity ?? "";
    const setName: string = row.setName ?? "";
    const condition: string = row.condition ?? "";

    const ogTitle = `${titleName} | HKD $${price} | ${gameLabel} | CardZx | hongxcollections.com`;
    const infoParts = [cardName, rarity, setName, condition, gameLabel].filter(Boolean);
    const ogDesc = `${infoParts.join(" · ")}\nHKD $${price}\n@每個人 歡迎登入網站齊來選購`;

    const photoUrlsParsed: string[] = (() => {
      try {
        const v = row.photoUrlsJson;
        if (!v) return [];
        if (Array.isArray(v)) return v;
        return JSON.parse(v);
      } catch { return []; }
    })();

    let ogImageUrl = "";
    if (photoUrlsParsed.length > 0 && photoUrlsParsed[0]) {
      ogImageUrl = `${protocol}://${host}/api/og-image-card-listing/${listingId}`;
    } else if (row.officialImageUrl) {
      ogImageUrl = `${protocol}://${host}/api/og-image-card-browse?url=${encodeURIComponent(row.officialImageUrl)}`;
    }

    const fullUrl = `${protocol}://${host}/cardzx/market?listing=${listingId}`;

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="image/jpeg" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for CardZx listing ${listingId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating CardZx listing OG tags:", err);
    return null;
  }
}

async function injectCardMarketWTBOgMeta(
  html: string, reqPath: string, reqQuery: Record<string, string | string[] | undefined>,
  protocol: string, host: string
): Promise<string | null> {
  if (reqPath !== "/cardzx/market") return null;
  const wtbIdStr = typeof reqQuery.wtb === "string" ? reqQuery.wtb.trim() : "";
  if (!wtbIdStr) return null;
  const wtbId = parseInt(wtbIdStr, 10);
  if (isNaN(wtbId) || wtbId <= 0) return null;

  try {
    const { getRawPool } = await import('../db') as any;
    const pool = await getRawPool();
    const [rows]: any = await pool.execute(
      'SELECT w.cardName, w.game, w.setName, w.maxPriceHKD, w.minCondition, w.officialImageUrl, w.photoUrlsJson, u.name as buyerName FROM cardWantToBuy w LEFT JOIN users u ON u.id = w.userId WHERE w.id = ? LIMIT 1',
      [wtbId]
    );
    const row = (rows as any[])[0];
    if (!row) return null;

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const gameIdMap: Record<string, string> = {
      pokemon: "Pokémon 寶可夢", yugioh: "遊戲王 Yu-Gi-Oh!", mtg: "MTG 萬智牌",
      onepiece: "航海王", dragonball: "龍珠", digimon: "數碼暴龍 Digimon", other: "其他",
    };
    const gameLabel = gameIdMap[row.game] ?? "TCG 卡牌";
    const cardName: string = row.cardName ?? "";
    const titleName = cardName.length > 25 ? cardName.slice(0, 25) + "…" : cardName;
    const price = (row.maxPriceHKD && Number(row.maxPriceHKD) > 0)
      ? `上限 HKD $${Number(row.maxPriceHKD).toLocaleString()}`
      : "HKD 價格面議";

    const ogTitle = `[求購] ${titleName} | ${price} | ${gameLabel} | CardZx | hongxcollections.com`;
    const descParts = [cardName, row.setName, price, row.minCondition ? `最低 ${row.minCondition}` : null, gameLabel].filter(Boolean);
    const ogDesc = `${descParts.join(" · ")} | CardZx 求購清單 hongxcollections`;

    const photoUrlsParsed: string[] = (() => {
      try {
        const v = row.photoUrlsJson;
        if (!v) return [];
        if (Array.isArray(v)) return v;
        return JSON.parse(v);
      } catch { return []; }
    })();

    let ogImageUrl = "";
    if (photoUrlsParsed.length > 0 && photoUrlsParsed[0]) {
      ogImageUrl = `${protocol}://${host}/api/og-image-card-wtb/${wtbId}`;
    } else if (row.officialImageUrl) {
      ogImageUrl = `${protocol}://${host}/api/og-image-card-browse?url=${encodeURIComponent(row.officialImageUrl)}`;
    }

    const fullUrl = `${protocol}://${host}/cardzx/market?wtb=${wtbId}`;

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="image/jpeg" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for CardZx WTB ${wtbId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating CardZx WTB OG tags:", err);
    return null;
  }
}

async function injectGalleryOgMeta(html: string, reqPath: string, reqQuery: Record<string, string | string[] | undefined>, protocol: string, host: string): Promise<string | null> {
  const galleryMatch = reqPath.match(/^\/gallery\/(\d+)$/);
  if (!galleryMatch) return null;

  try {
    const galleryId = parseInt(galleryMatch[1], 10);
    const gallery = await getProductGallery(galleryId);
    if (!gallery || gallery.status !== 'active') return null;

    const items = await listProductGalleryItems(galleryId);
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    // ── Item-specific OG when ?item= present ──
    const itemIdParam = typeof reqQuery.item === 'string' ? parseInt(reqQuery.item, 10) : NaN;
    if (!isNaN(itemIdParam) && itemIdParam > 0) {
      const item = await getProductGalleryItem(itemIdParam);
      if (item && item.galleryId === galleryId && item.imageUrl) {
        const priceNum = parseFloat(item.price ?? '0');
        const priceStr = priceNum > 0 ? `HK$${priceNum.toLocaleString('en-HK')}` : '面議';
        const itemLabel = item.itemNumber ? `# ${item.itemNumber}` : (item.itemName ?? '圖集商品');
        const ogTitle = `${itemLabel} | ${priceStr} | hongxcollections.com`;
        const ogDesc = `${item.itemName ?? itemLabel} | ${priceStr} | ${gallery.title ?? '圖片集'} | 香港錢幣 hongxcollections`;
        const ogImageUrl = `${protocol}://${host}/api/og-image-gallery-item/${item.id}`;
        const fullUrl = `${protocol}://${host}${reqPath}?item=${item.id}`;
        const ogMeta = [
          `<meta property="og:type" content="website" />`,
          `<meta property="og:site_name" content="hongxcollections" />`,
          `<meta property="og:title" content="${esc(ogTitle)}" />`,
          `<meta property="og:description" content="${esc(ogDesc)}" />`,
          `<meta property="og:url" content="${esc(fullUrl)}" />`,
          `<meta property="og:locale" content="zh_HK" />`,
          `<meta property="og:image" content="${esc(ogImageUrl)}" />`,
          `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />`,
          `<meta property="og:image:type" content="image/jpeg" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
          `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
          `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
          `<meta name="twitter:image" content="${esc(ogImageUrl)}" />`,
          `<meta name="description" content="${esc(ogDesc)}" />`,
          `<link rel="canonical" href="${esc(fullUrl)}" />`,
          `<title>${esc(ogTitle)}</title>`,
        ].join("\n    ");
        let result = html
          .replace(/<title>[^<]*<\/title>/gi, "")
          .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
          .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
          .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
          .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
        const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
        result = viewportRe.test(result)
          ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
          : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
        console.log(`[OG Meta] Injected for gallery item ${item.id}: title="${ogTitle}"`);
        return result;
      }
    }

    // ── Gallery-level OG (no item param) ──
    const firstImage = items.find(i => i.imageUrl)?.imageUrl ?? null;
    const ogImageUrl = (gallery.coverImageUrl || firstImage) ? `${protocol}://${host}/api/og-image-gallery/${galleryId}` : "";
    const imgMime = "image/jpeg";

    const rawTitle = (gallery.title ?? '圖片集').replace(/\s+/g, " ").trim();
    const titleForOg = rawTitle.length > 25 ? rawTitle.slice(0, 25) + "…" : rawTitle;
    const merchantPart = gallery.merchantName ? ` | ${gallery.merchantName}` : "";
    const activeCount = items.filter(i => i.status === 'active').length;
    const ogTitle = `${titleForOg}${merchantPart} | ${activeCount}件商品 | hongxcollections.com`;
    const ogDesc = `${rawTitle}${merchantPart ? " — " + gallery.merchantName : ""} | 圖片集 ${activeCount} 件 | 香港錢幣 hongxcollections`;
    const fullUrl = `${protocol}://${host}${reqPath}`;

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      ogImageUrl ? `<meta property="og:image" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />` : "",
      ogImageUrl ? `<meta property="og:image:type" content="${imgMime}" />` : "",
      ogImageUrl ? `<meta property="og:image:width" content="1200" />` : "",
      ogImageUrl ? `<meta property="og:image:height" content="630" />` : "",
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      ogImageUrl ? `<meta name="twitter:image" content="${esc(ogImageUrl)}" />` : "",
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].filter(Boolean).join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    console.log(`[OG Meta] Injected for gallery ${galleryId}: title="${ogTitle}" imageUrl="${ogImageUrl}"`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating gallery OG tags:", err);
    return null;
  }
}

/**
 * 虛擬商店專屬 OG meta 注入（/virtual-store/:merchantId 及 ?cover={coverId}）
 * 不影響既有拍賣／商品／圖集 FB sharing 實作；分享連結絕不帶入訪客 token 或私人參數。
 */
async function injectVirtualStoreOgMeta(
  html: string,
  reqPath: string,
  reqQuery: Record<string, string | string[] | undefined>,
  protocol: string,
  host: string
): Promise<string | null> {
  try {
    const match = reqPath.match(/^\/virtual-store\/(\d+)$/);
    if (!match) return null;
    const merchantUserId = parseInt(match[1], 10);
    if (!Number.isInteger(merchantUserId) || merchantUserId <= 0) return null;

    const coverParamRaw = typeof reqQuery.cover === "string" ? reqQuery.cover : undefined;
    const parsedCoverId = coverParamRaw && /^\d+$/.test(coverParamRaw) ? parseInt(coverParamRaw, 10) : null;
    const itemParamRaw = typeof reqQuery.item === "string" ? reqQuery.item : undefined;
    const parsedItemId = itemParamRaw && /^\d+$/.test(itemParamRaw) ? parseInt(itemParamRaw, 10) : null;

    const { getVirtualShopOgData } = await import("../virtualShop");
    const data = await getVirtualShopOgData({
      merchantUserId,
      coverId: parsedCoverId,
      itemId: parsedItemId,
    });
    if (!data) return null;

    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const itemOgName = data.itemOg ? data.itemOg.name.replace(/\s+/g, " ").trim() : "";
    const ogTitle = data.itemOg
      ? `${itemOgName} | ${data.itemOg.priceLabel} | ${data.shopName}`
      : `${data.shopName} 虛擬商店 | hongxcollections.com`;
    const ogDesc = data.itemOg
      ? `${data.itemOg.name} · ${data.itemOg.priceLabel} · ${data.shopName} 線上實景展櫃 | 香港錢幣 hongxcollections`
      : `歡迎瀏覽 ${data.shopName} 線上實景展櫃（共 ${data.caseCount} 個展櫃 · ${data.itemCount} 件藏品）| 香港錢幣 hongxcollections`;
    const fullUrl = data.itemOg
      ? `${protocol}://${host}/virtual-store/${merchantUserId}?item=${data.itemOg.itemId}`
      : data.matchedCoverId
        ? `${protocol}://${host}/virtual-store/${merchantUserId}?cover=${data.matchedCoverId}`
        : `${protocol}://${host}/virtual-store/${merchantUserId}`;
    const ogImageUrl = (data.itemOg?.imageUrl || data.coverUrl) || `${protocol}://${host}/og-default.jpg`;
    const imgMime = ogImageUrl.toLowerCase().endsWith(".png")
      ? "image/png"
      : ogImageUrl.toLowerCase().endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";

    const ogMeta = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      `<meta property="og:image" content="${esc(ogImageUrl)}" />`,
      `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />`,
      `<meta property="og:image:type" content="${imgMime}" />`,
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="630" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      `<meta name="twitter:image" content="${esc(ogImageUrl)}" />`,
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<link rel="canonical" href="${esc(fullUrl)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ].join("\n    ");

    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");

    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);

    console.log(`[OG Meta] Injected for virtual-store/${merchantUserId} (cover=${data.matchedCoverId ?? "default"}): image=${ogImageUrl}`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating virtual-store OG tags:", err);
    return null;
  }
}

/**
 * 公開單件貨品連結專屬 OG meta 注入（/v/:token）
 * 僅在 token 有效且未過期未撤銷時回傳該貨品首圖＋品名＋價錢；
 * 失效／過期／篡改 token 一律回傳通用不可用標題，絕不外洩任何貨品資料或私人備註。
 */
async function injectPublicItemLinkOgMeta(
  html: string,
  reqPath: string,
  protocol: string,
  host: string
): Promise<string | null> {
  try {
    const match = reqPath.match(/^\/v\/([A-Za-z0-9_-]{1,200})$/);
    if (!match) return null;
    const token = match[1];
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const { getPublicItemLinkOgData } = await import("../virtualShop");
    const data = await getPublicItemLinkOgData(token);

    const fullUrl = `${protocol}://${host}/v/${encodeURIComponent(token)}`;
    const ogTitle = data ? data.name : "貨品連結已失效";
    const ogDesc = data
      ? [data.priceLabel, data.statusLabel, data.shopName].filter(Boolean).join(" · ")
      : "此公開貨品連結已失效或已過期。";
    const ogImageUrl = data?.imageUrl
      ? (data.imageUrl.startsWith("http") ? data.imageUrl : `${protocol}://${host}${data.imageUrl}`)
      : null;

    const tags = [
      `<meta name="robots" content="noindex, nofollow" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="hongxcollections" />`,
      `<meta property="og:title" content="${esc(ogTitle)}" />`,
      `<meta property="og:description" content="${esc(ogDesc)}" />`,
      `<meta property="og:url" content="${esc(fullUrl)}" />`,
      `<meta property="og:locale" content="zh_HK" />`,
      `<meta name="twitter:card" content="${ogImageUrl ? "summary_large_image" : "summary"}" />`,
      `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
      `<meta name="twitter:description" content="${esc(ogDesc)}" />`,
      `<meta name="description" content="${esc(ogDesc)}" />`,
      `<title>${esc(ogTitle)}</title>`,
    ];
    if (ogImageUrl) {
      const imgMime = ogImageUrl.toLowerCase().endsWith(".png")
        ? "image/png"
        : ogImageUrl.toLowerCase().endsWith(".webp")
          ? "image/webp"
          : "image/jpeg";
      tags.push(
        `<meta property="og:image" content="${esc(ogImageUrl)}" />`,
        `<meta property="og:image:secure_url" content="${esc(ogImageUrl)}" />`,
        `<meta property="og:image:type" content="${imgMime}" />`,
        `<meta name="twitter:image" content="${esc(ogImageUrl)}" />`
      );
    }

    const ogMeta = tags.join("\n    ");
    let result = html
      .replace(/<title>[^<]*<\/title>/gi, "")
      .replace(/<meta\s+(?:property|name)="(?:og:|twitter:)[^"]*"[^>]*\/?>/gi, "")
      .replace(/<meta\s+(?:name|property)="description"[^>]*\/?>/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, "")
      .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");

    const viewportRe = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    result = viewportRe.test(result)
      ? result.replace(viewportRe, (m) => `${m}\n    ${ogMeta}`)
      : result.replace("</head>", () => `    ${ogMeta}\n  </head>`);
    return result;
  } catch (err) {
    console.error("[OG Meta] Error generating public-item-link OG tags:", err);
    return null;
  }
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );

      // Inject OG meta for social media bots (dev mode)
      const forwardedProto = req.headers["x-forwarded-proto"];
      const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
      const host = req.get("host") || "";
      const base = `${protocol}://${host}`;

      // Try auction-specific OG injection first, then static page meta
      const _cleanPath = req.originalUrl.split("?")[0].replace(/\/+$/, "") || "/";
      const ogHtml = await injectOgMeta(template, _cleanPath, protocol, host)
        ?? await injectProductOgMeta(template, _cleanPath, protocol, host)
        ?? await injectCollectionPostOgMeta(template, _cleanPath, protocol, host)
        ?? await injectGuideArticleMeta(template, _cleanPath, protocol, host)
        ?? await injectCardZzzzOgMeta(template, _cleanPath, protocol, host)
        ?? await injectGroupAuctionItemOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? await injectGalleryOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? await injectVirtualStoreOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? await injectPublicItemLinkOgMeta(template, _cleanPath, protocol, host)
        ?? await injectCardMarketListingOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? await injectCardMarketWTBOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? injectCardMarketBrowseOgMeta(template, _cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
        ?? injectStaticPageMeta(template, _cleanPath, base);
      const indexedHtml = applyIndexingPolicy(ogHtml ?? template, _cleanPath, host);
      if (shouldNoIndexRequest(_cleanPath, host)) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
      }
      if (ogHtml || indexedHtml !== template) {
        // For bots: serve injected HTML directly (skip Vite transform to preserve tags)
        const ua = req.headers["user-agent"] ?? "";
        const isBot = /facebookexternalhit|Twitterbot|LinkedInBot|WhatsApp|Discordbot|TelegramBot|Slackbot|ia_archiver|msnbot|googlebot|bingbot/i.test(ua);
        if (isBot) {
          res.status(200).set({ "Content-Type": "text/html" }).end(indexedHtml);
          return;
        }
      }

      const page = await vite.transformIndexHtml(url, indexedHtml);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  // In Railway, dist/index.js is the entry point.
  // The static files are in dist/public.
  // We try several common paths to ensure we find the public directory.
  const possiblePaths = [
    path.resolve(import.meta.dirname, "public"), // Relative to dist/index.js
    path.resolve(process.cwd(), "dist", "public"), // Relative to project root
    path.resolve(process.cwd(), "public"),
  ];

  let distPath = "";
  for (const p of possiblePaths) {
    console.log(`[Static] Checking path: ${p}`);
    if (fs.existsSync(p) && fs.existsSync(path.join(p, "index.html"))) {
      distPath = p;
      console.log(`[Static] Found valid public directory at: ${distPath}`);
      break;
    }
  }

  if (!distPath) {
    distPath = possiblePaths[0];
    console.error(
      `[Static] ERROR: Could not find a valid build directory with index.html. Defaulting to: ${distPath}`
    );
  }

  // Workaround for Facebook crawler 403 bug (known issue since Jan 2026).
  // Facebook's crawler expects robots.txt to support Range requests and return 206.
  // When robots.txt returns 200 instead of 206, Facebook incorrectly reports 403.
  // This handler explicitly serves robots.txt with Range request support.
  app.get("/robots.txt", (req, res) => {
    const robotsPath = path.resolve(distPath, "robots.txt");
    if (!fs.existsSync(robotsPath)) {
      // Serve a default permissive robots.txt if file doesn't exist
      const defaultRobots = "User-agent: *\nAllow: /\n";
      const buf = Buffer.from(defaultRobots, "utf-8");
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = parseInt(match[1], 10);
          const end = match[2] ? parseInt(match[2], 10) : buf.length - 1;
          const chunk = buf.subarray(start, end + 1);
          res.status(206).set({
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Range": `bytes ${start}-${end}/${buf.length}`,
            "Content-Length": chunk.length.toString(),
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
            "Surrogate-Control": "no-store",
          }).end(chunk);
          return;
        }
      }
      res.status(200).set({
        "Content-Type": "text/plain; charset=utf-8",
        "Accept-Ranges": "bytes",
        "Content-Length": buf.length.toString(),
        "Cache-Control": "no-store",
        "Surrogate-Control": "no-store",
      }).end(buf);
      return;
    }

    const content = fs.readFileSync(robotsPath);
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
      if (match) {
        const start = parseInt(match[1], 10);
        const end = match[2] ? parseInt(match[2], 10) : content.length - 1;
        const chunk = content.subarray(start, end + 1);
        res.status(206).set({
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Range": `bytes ${start}-${end}/${content.length}`,
          "Content-Length": chunk.length.toString(),
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
          "Surrogate-Control": "no-store",
        }).end(chunk);
        return;
      }
    }
    // 故意唔出 Content-Length，用 chunked transfer encoding。
    // Cloudflare 喺 robots.txt body inject Managed Content (~1.7KB AI bot
    // directives)，但唔會 update Content-Length header — 結果 declared length
    // 同 actual body bytes 唔啱，FB scraper strict parse 時會判 protocol
    // violation 然後對所有 URL 報 403。Chunked 之後 Cloudflare 加任何嘢都唔影響
    // header truth-value，FB 就唔會 mis-judge。
    res.status(200).set({
      "Content-Type": "text/plain; charset=utf-8",
      "Accept-Ranges": "bytes",
      "Transfer-Encoding": "chunked",
      "Cache-Control": "no-store",
      "Surrogate-Control": "no-store",
    });
    res.write(content);
    res.end();
  });

  // Hashed asset files (JS/CSS chunks) — cache 1 year, immutable
  app.use('/assets', express.static(path.join(distPath, 'assets'), {
    maxAge: '1y',
    immutable: true,
    etag: false,
    lastModified: false,
  }));
  // Everything else (favicon, robots.txt, etc.) — short cache
  app.use(express.static(distPath, { maxAge: '1h', index: false }));

  // For all non-API routes, serve index.html to support React Router client-side routing
  app.use(async (req, res, next) => {
    // Let API routes fall through to their handlers
    if (req.path.startsWith("/api")) {
      return next();
    }
    
    const indexPath = path.resolve(distPath, "index.html");
    if (!fs.existsSync(indexPath)) {
      console.error(`[Static] index.html not found at: ${indexPath}`);
      res.status(500).send("Server error: index.html not found");
      return;
    }

    // Try to inject OG meta for auction detail pages
    const forwardedProto = req.headers["x-forwarded-proto"];
    const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
    const host = req.get("host") || "";

    // Cache headers strategy:
    // - Normal users: prevent Railway/Fastly CDN from caching HTML (avoid stale 403 / SPA asset hash mismatch)
    // - Social crawlers (Facebook/Threads/Twitter/LinkedIn/WhatsApp): allow short cache so Facebook
    //   can properly update its og_object cache. `no-store` was preventing FB Sharing Debugger from
    //   refreshing cached invalid og_objects even after server returned 200 + correct OG.
    const ua = String(req.headers["user-agent"] ?? "");
    const isSocialCrawler = /facebookexternalhit|meta-externalagent|facebot|Twitterbot|LinkedInBot|WhatsApp|TelegramBot|Slackbot|Discordbot|Pinterest/i.test(ua);
    const noCacheHeaders = isSocialCrawler
      ? {
          "Cache-Control": "public, max-age=300, must-revalidate",
          "CDN-Cache-Control": "no-store",
          "Surrogate-Control": "no-store",
        }
      : {
          "Cache-Control": "private, no-store, no-cache, must-revalidate",
          "Surrogate-Control": "no-store",
          "CDN-Cache-Control": "no-store",
          "Pragma": "no-cache",
          "Vary": "*",
        };

    const base = `${protocol}://${host}`;
    const cleanPath = req.path.split("?")[0].replace(/\/+$/, "") || "/";
    let html = await fs.promises.readFile(indexPath, "utf-8");
    const ogHtml = await injectOgMeta(html, cleanPath, protocol, host)
      ?? await injectProductOgMeta(html, cleanPath, protocol, host)
      ?? await injectCollectionPostOgMeta(html, cleanPath, protocol, host)
      ?? await injectGuideArticleMeta(html, cleanPath, protocol, host)
      ?? await injectCardZzzzOgMeta(html, cleanPath, protocol, host)
      ?? await injectGroupAuctionItemOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? await injectGalleryOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? await injectVirtualStoreOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? await injectPublicItemLinkOgMeta(html, cleanPath, protocol, host)
      ?? await injectCardMarketListingOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? await injectCardMarketWTBOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? injectCardMarketBrowseOgMeta(html, cleanPath, req.query as Record<string, string | string[] | undefined>, protocol, host)
      ?? (await injectMerchantPageMeta(html, cleanPath, base))
        ?? injectStaticPageMeta(html, cleanPath, base);
    const indexedHtml = applyIndexingPolicy(ogHtml ?? html, cleanPath, host);
    if (shouldNoIndexRequest(cleanPath, host)) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
    }
    if (ogHtml || indexedHtml !== html) {
      res.status(200).set({ "Content-Type": "text/html", ...noCacheHeaders }).end(indexedHtml);
      return;
    }

    res.set(noCacheHeaders).sendFile(indexPath, (err) => {
      if (err && !res.headersSent) {
        console.error("[Static] sendFile error:", err);
        res.status(500).send("Server error");
      }
    });
  });
}
