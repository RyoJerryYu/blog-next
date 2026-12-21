import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const production = "https://blog.ryo-okami.xyz";
const updated = "2025-09-11T08:00:00.000Z";
const wikiPath = "/ygowiki/光翼 之龙";
let cwd: string;

beforeEach(() => {
  cwd = fs.mkdtempSync(join(tmpdir(), "blog-sitemap-"));
  fs.mkdirSync(join(cwd, ".next"));
  fs.mkdirSync(join(cwd, ".cache"));
  const pages = [
    "/", "/tags/c++", "/articles/post", wikiPath,
    "/prev", "/testwiki", "/testwiki/a/b", "/testwiki-notes",
  ];
  fs.writeFileSync(
    join(cwd, ".next/build-manifest.json"),
    JSON.stringify({ pages: Object.fromEntries(pages.map((p) => [p, []])) }),
  );
  fs.writeFileSync(
    join(cwd, ".cache/resource-pool.json"),
    JSON.stringify({
      articles: [
        { pathMapping: { pagePath: "/articles/post" }, meta: { updated_at: null } },
      ],
      ygowiki: [
        { pathMapping: { pagePath: wikiPath }, meta: { updated_at: updated } },
      ],
    }),
  );
});

afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

function generate(origin: string, basePath = "") {
  execFileSync(
    process.execPath,
    [
      resolve("node_modules/.bin/next-sitemap"),
      "--config",
      resolve("next-sitemap.config.js"),
    ],
    {
      cwd,
      env: {
        ...process.env,
        NEXT_PUBLIC_SITE_ORIGIN: origin,
        NEXT_PUBLIC_SITE_BASE_PATH: basePath,
      },
    },
  );
  return fs.readFileSync(join(cwd, "out/robots.txt"), "utf8");
}

it("publishes one production sitemap with only known content modification dates", () => {
  const robots = generate(production);
  expect(robots.match(/^Sitemap: .+$/gm)).toEqual([
    `Sitemap: ${production}/sitemap.xml`,
  ]);
  expect(fs.readdirSync(join(cwd, "out")).sort()).toEqual([
    "robots.txt", "sitemap.xml",
  ]);
  const xml = fs.readFileSync(join(cwd, "out/sitemap.xml"), "utf8");
  expect(xml).toContain("<urlset ");
  expect(xml).not.toMatch(/<priority>|<changefreq>/);
  const paths = [
    "/", "/tags/c++", "/articles/post", encodeURI(wikiPath), "/testwiki-notes",
  ];
  expect(xml.match(/<loc>.*?<\/loc>/g)?.sort()).toEqual(
    paths.map((path) => `<loc>${production}${path}</loc>`).sort(),
  );
  expect(xml.match(/<lastmod>/g)).toHaveLength(1);
  expect(xml).toContain(
    `${encodeURI(wikiPath)}</loc><lastmod>${updated}</lastmod>`,
  );
});

it.each([
  ["https://test.ryo-okami.xyz", ""],
  ["https://ryojerryyu.github.io", "/blog-next"],
  ["", ""],
])("keeps %s crawlable without advertising copies", (origin, basePath) => {
  const robots = generate(origin, basePath);
  expect(robots).toContain("Allow: /");
  expect(robots).not.toContain("Sitemap:");
  expect(fs.readdirSync(join(cwd, "out"))).toEqual(["robots.txt"]);
});
