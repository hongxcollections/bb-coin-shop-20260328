#!/usr/bin/env tsx
/**
 * Virtual Shop Package Importer (UAT-safe, idempotent)
 *
 * Usage:
 *   cd bb-coin-shop && npx tsx scripts/import-virtual-shop.ts /path/to/virtual-shop-import.zip
 *   cd bb-coin-shop && npx tsx scripts/import-virtual-shop.ts /path/to/virtual-shop-import.zip --dry-run
 *   cd bb-coin-shop && npx tsx scripts/import-virtual-shop.ts /path/to/folder --merchant-name="大BB錢幣店"
 *   cd bb-coin-shop && npx tsx scripts/import-virtual-shop.ts /path/to/virtual-shop-import.zip --merchant-id=1
 */
import "dotenv/config";
import path from "node:path";
import { importVirtualShopPackage } from "../server/virtualShop";

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  let sourcePath = "";
  let merchantUserId: number | undefined;
  let merchantName: string | undefined;
  let dryRun = false;
  let allowProd = false;

  for (const arg of args) {
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--allow-prod") allowProd = true;
    else if (arg.startsWith("--merchant-id=")) {
      const n = Number(arg.slice("--merchant-id=".length));
      if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid --merchant-id: ${arg}`);
      merchantUserId = n;
    } else if (arg.startsWith("--merchant-name=")) {
      merchantName = arg.slice("--merchant-name=".length).trim();
    } else if (!arg.startsWith("-") && !sourcePath) {
      sourcePath = arg;
    }
  }
  return { sourcePath, merchantUserId, merchantName, dryRun, allowProd };
}

async function main() {
  const { sourcePath, merchantUserId, merchantName, dryRun, allowProd } = parseArgs(process.argv);

  if (!sourcePath) {
    console.error("Usage: npx tsx scripts/import-virtual-shop.ts <zip-or-dir-path> [--merchant-id=N] [--merchant-name=NAME] [--dry-run]");
    process.exit(1);
  }

  if (process.env.NODE_ENV === "production" && !allowProd) {
    console.error("[ABORT] Refusing to run import when NODE_ENV=production without explicit --allow-prod flag.");
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), sourcePath);
  console.log(`[VirtualShop Import] Source: ${resolved}`);
  console.log(`[VirtualShop Import] Mode: ${dryRun ? "DRY RUN (no S3/DB writes)" : "LIVE UAT IMPORT"}`);

  const summary = await importVirtualShopPackage({
    sourcePath: resolved,
    merchantUserId,
    merchantName,
    dryRun,
  });

  console.log("[VirtualShop Import] Completed:");
  console.log(JSON.stringify(summary, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error("[VirtualShop Import] Failed:", err?.message || err);
  process.exit(1);
});
