// The Plan's empty day and the MOVE sheet's empty day read "Rest" with class "rest". A bare `.rest { … }` rule
// anywhere (the first app's rest timer had one: fixed, yellow) turns that label into a yellow bar over the tabs.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(__dirname, "..");
const sheets = [join(src, "index.css"), ...readdirSync(__dirname).filter((f) => f.endsWith(".css")).map((f) => join(__dirname, f))];

describe("global CSS", () => {
  it("has no bare .rest rule: \"rest\" is only styled inside its parent", () => {
    for (const f of sheets) {
      const bare = readFileSync(f, "utf8").split("\n").filter((l) => /(^|[,{}]\s*)\.rest(\.[\w-]+)*(\s+[^{,]*)?\s*[{,]/.test(l.trim()));
      expect(bare, f).toEqual([]);
    }
  });
});
