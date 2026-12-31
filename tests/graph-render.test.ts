import { createCanvas } from "canvas";
import { View } from "vega";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderGraph } from "../src/util/graph-utils.js";

function captureGraph() {
  let svg = "";
  // Inspect the rendered chart text without platform-dependent pixel comparisons.
  const canvas = createCanvas(1, 1);
  const ctx = canvas.getContext("2d");
  const text = vi.spyOn(ctx, "fillText");
  const drawImage = vi.spyOn(ctx, "drawImage");
  const rasterize = vi
    .spyOn(View.prototype, "toCanvas")
    .mockImplementation(async function (this: View) {
      svg = await this.toSVG();
      return canvas as unknown as Awaited<ReturnType<View["toCanvas"]>>;
    });
  onTestFinished(() => {
    rasterize.mockRestore();
  });

  return { text, drawImage, getSvg: () => svg };
}

it.each([
  { now: "2025-12-31T23:30:00Z", months: ["jan"] },
  { now: "2026-03-31T22:30:00Z", months: ["jan", "feb", "mrt", "apr"] },
])(
  "renders Amsterdam year and month labels at $now",
  async ({ now, months }) => {
    const { text, drawImage, getSvg } = captureGraph();
    await renderGraph(
      [{ amount: 1, created_at: "2025-12-31 23:00:00" }],
      { category: "Community", subject: "Events", user: null },
      new Date("2025-12-31T23:00:00Z"),
      new Date(now),
    );

    const svg = getSvg();
    expect(text).toHaveBeenCalledWith("Events", 0, 0);
    expect(drawImage).not.toHaveBeenCalled();
    expect(text).toHaveBeenCalledWith(
      "Community • YTD 2026",
      0,
      0,
      expect.any(Number),
    );
    for (const month of months) expect(svg).toContain(`>${month}</text>`);
    expect(svg).not.toContain(">dec</text>");
  },
);

it.each([
  {
    category: "Dranken",
    avatarURL: createCanvas(8, 8).toDataURL("image/png"),
    images: 1,
    subtitle: "Dranken • YTD 2026",
    heading: ["Koffie", "gelogd door", "koen"],
  },
  {
    category: undefined,
    avatarURL: "data:image/png;base64,invalid",
    images: 0,
    subtitle: "Logactiviteit • YTD 2026",
    heading: ["Gelogd door", "koen"],
  },
])(
  "shows the logger in the heading above $subtitle",
  async ({ category, avatarURL, images, subtitle, heading }) => {
    const { text, drawImage } = captureGraph();
    const subject = category ? "Koffie" : "Logactiviteit";
    await renderGraph(
      [{ amount: 1, created_at: "2025-12-31 23:00:00" }],
      { subject, category, user: { username: "koen", avatarURL } },
      new Date("2025-12-31T23:00:00Z"),
      new Date("2026-03-31T22:30:00Z"),
    );

    const [caption, ...labels] = text.mock.calls;
    expect(caption?.[0]).toBe(subtitle);
    expect(labels.sort((a, b) => a[1] - b[1]).map(([label]) => label)).toEqual(
      heading,
    );
    expect(drawImage).toHaveBeenCalledTimes(images);
  },
);
