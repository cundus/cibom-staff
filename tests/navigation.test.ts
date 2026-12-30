// Murni: tidak membutuhkan database maupun server.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { navGroups } from "../src/lib/navigation";

const APP = path.join(process.cwd(), "src/app/(app)");
const items = navGroups.flatMap((group) => group.items);
const leaves = items.flatMap((item) => item.children ?? [item]);

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? pages(path.join(dir, entry.name))
      : entry.name === "page.tsx"
        ? [`/${path.relative(APP, dir).replaceAll(path.sep, "/")}`]
        : [],
  );
}

test("setiap halaman admin dan dapur ada tepat sekali di menu", () => {
  const hrefs = leaves.map((item) => item.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  const expected = [
    ...pages(path.join(APP, "admin")),
    ...pages(path.join(APP, "produksi")),
  ].filter((href) => !href.includes("["));
  assert.deepEqual(expected.filter((href) => !hrefs.includes(href)), []);
  for (const href of hrefs) {
    assert.ok(existsSync(path.join(APP, href, "page.tsx")), `${href} ada halamannya`);
  }
});

test("nama menu tidak ada yang kembar", () => {
  const labels = leaves.map((item) => item.label);
  assert.deepEqual(labels.filter((label, i) => labels.indexOf(label) !== i), []);
});
