// @vitest-environment node
// Every kind of link the app can share must have a branded web page and its own
// preview text. Adding a kind to the app without these fails here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test, expect } from "vitest";
import { DEFAULT_SHARE_META, shareMeta } from "../../shareMeta";

const links = readFileSync("../mobile/src/utils/shareLinks.js", "utf8");
const kinds = JSON.parse(links.match(/const KINDS = (\[[^\]]*\])/)[1]);
const anyRow = async () => [{ name: "Name", title: "Title" }];

test("each shareable kind has a branded page and preview text", async () => {
  expect(kinds.length).toBeGreaterThan(0);
  for (const kind of kinds) {
    const dir = `src/app/${kind}`;
    expect(existsSync(dir), `no web page for ${kind}`).toBe(true);
    const [param] = readdirSync(dir);
    expect(readFileSync(`${dir}/${param}/page.jsx`, "utf8")).toContain("PublicShare");
    // Any id works, so items added later are covered automatically.
    const meta = await shareMeta(anyRow, `/${kind}/987654`);
    expect(meta, `no preview text for ${kind}`).not.toEqual(DEFAULT_SHARE_META);
  }
  expect(readFileSync("src/components/share/PublicShare.jsx", "utf8")).toContain("<BrandedPage>");
});
