import { createCanvas } from "canvas";
import { View } from "vega";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderGraph } from "../src/util/graph-utils.js";

it.each([
  { now: "2025-12-31T23:30:00Z", months: ["jan"] },
  { now: "2026-03-31T22:30:00Z", months: ["jan", "feb", "mrt", "apr"] },
])(
  "renders Amsterdam year and month labels at $now",
  async ({ now, months }) => {
    let svg = "";
    // Inspect the rendered chart text without platform-dependent pixel comparisons.
    const canvas = createCanvas(1, 1);
    const rasterize = vi
      .spyOn(View.prototype, "toCanvas")
      .mockImplementation(async function (this: View) {
        svg = await this.toSVG();
        return canvas as unknown as Awaited<ReturnType<View["toCanvas"]>>;
      });
    onTestFinished(() => {
      rasterize.mockRestore();
    });

    await renderGraph(
      [{ amount: 1, created_at: "2025-12-31 23:00:00" }],
      "Community",
      "Events",
      new Date("2025-12-31T23:00:00Z"),
      new Date(now),
    );

    expect(svg).toContain("YTD 2026");
    for (const month of months) expect(svg).toContain(`>${month}</text>`);
    expect(svg).not.toContain(">dec</text>");
  },
);
