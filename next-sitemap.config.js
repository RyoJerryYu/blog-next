import { readFileSync } from "node:fs";
import { PROD_SITE_URL, SITE_URL } from "./src/utils/env-var.ts";

const isProduction = SITE_URL === PROD_SITE_URL;
const pathname = (path) => new URL(path, PROD_SITE_URL).pathname;

// Prebuild collects content dates from front matter and Git. Listing pages and
// resources without a known update should not inherit the build time.
const lastModified = new Map();
if (isProduction) {
  const pool = JSON.parse(readFileSync(".cache/resource-pool.json", "utf8"));
  for (const { pathMapping, meta } of Object.values(pool).flat()) {
    if (meta.updated_at) {
      lastModified.set(pathname(pathMapping.pagePath), meta.updated_at);
    }
  }
}

/** @type {import('next-sitemap').IConfig} */
export default {
  siteUrl: SITE_URL,
  outDir: "./out",
  generateRobotsTxt: true,
  generateIndexSitemap: false,
  exclude: isProduction ? ["/prev", "/testwiki", "/testwiki/*"] : ["*"],
  transform: async (_, path) => {
    const loc = pathname(path);
    return { loc, trailingSlash: loc === "/", lastmod: lastModified.get(loc) };
  },
};
