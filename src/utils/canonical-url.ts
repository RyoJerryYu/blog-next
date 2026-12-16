import { BASE_PATH, PROD_SITE_URL } from "@/utils/env-var";

/**
 * Build the canonical URL for a page.
 *
 * The same content is deployed to production, the preview site and GitHub
 * Pages, so every deployment points search engines at production. `asPath`
 * may carry the deployment base path, a query string or a hash, none of which
 * belong in the canonical URL.
 */
export const getCanonicalUrl = (
  asPath: string,
  basePath: string = BASE_PATH,
): string => {
  const pathname = asPath.split(/[?#]/, 1)[0] || "/";
  let canonicalPath = pathname.startsWith("/") ? pathname : `/${pathname}`;

  if (
    basePath &&
    canonicalPath.startsWith(basePath) &&
    (canonicalPath.length === basePath.length ||
      canonicalPath[basePath.length] === "/")
  ) {
    canonicalPath = canonicalPath.slice(basePath.length) || "/";
  }

  canonicalPath = canonicalPath.replace(/\/+$/, "") || "/";
  return `${PROD_SITE_URL}${canonicalPath}`;
};
