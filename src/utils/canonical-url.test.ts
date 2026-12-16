import { getCanonicalUrl } from "@/utils/canonical-url";

describe("getCanonicalUrl", () => {
  it("points a production page at itself", () => {
    expect(getCanonicalUrl("/articles/junior-vector-introduction", "")).toBe(
      "https://blog.ryo-okami.xyz/articles/junior-vector-introduction",
    );
  });

  it("drops the GitHub Pages base path", () => {
    expect(
      getCanonicalUrl("/blog-next/articles/junior-vector-introduction", "/blog-next"),
    ).toBe("https://blog.ryo-okami.xyz/articles/junior-vector-introduction");
    expect(getCanonicalUrl("/blog-next", "/blog-next")).toBe(
      "https://blog.ryo-okami.xyz/",
    );
  });

  it("drops query strings and hashes", () => {
    expect(
      getCanonicalUrl("/articles/junior-vector-introduction?utm_source=x#part-2", ""),
    ).toBe("https://blog.ryo-okami.xyz/articles/junior-vector-introduction");
  });

  it("normalizes trailing slashes", () => {
    expect(getCanonicalUrl("/", "")).toBe("https://blog.ryo-okami.xyz/");
    expect(getCanonicalUrl("/articles/x/", "")).toBe(
      "https://blog.ryo-okami.xyz/articles/x",
    );
    expect(getCanonicalUrl("/blog-next/", "/blog-next")).toBe(
      "https://blog.ryo-okami.xyz/",
    );
  });

  it("does not strip a path that only starts with the base path", () => {
    expect(getCanonicalUrl("/blog-next-archive/x", "/blog-next")).toBe(
      "https://blog.ryo-okami.xyz/blog-next-archive/x",
    );
  });
});
