import type { Image } from "canvas";
import type { Ranking, Summary } from "./monthly-recap.js";
import { colors, drawAvatar, reportCanvas } from "./report-canvas.js";

type Profile = Ranking & { avatar: Image | null };

export function renderRecap(
  summary: Omit<Summary, "loggers"> & { loggers: Profile[] },
) {
  const { days, previousMonth, highlights, milestones } = summary;
  const height =
    300 +
    2 * 64 +
    (summary.categories.length + summary.loggers.length) * 40 +
    (highlights.length ? 46 + highlights.length * 38 : 0) +
    (milestones.length
      ? 46 + milestones.length * 38 + (highlights.length ? 18 : 0)
      : 0);
  const { canvas, ctx, text } = reportCanvas(height);
  const muted = { color: colors.mutedText };
  const right = { align: "right", numeric: true } as const;
  text(summary.title, 340, 36, 31, { weight: 700, align: "center" });
  text(summary.subtitle, 340, 71, 21, {
    ...muted,
    align: "center",
    maxWidth: 620,
  });
  const peak = Math.max(...days);
  const max = peak === 1 ? 1 : Math.ceil(peak / 2) * 2;
  ctx.fillStyle = colors.plot;
  ctx.fillRect(61, 113, 590, 128);
  for (const n of max === 1 ? [0, 1] : [0, max / 2, max]) {
    const y = 241 - (n / max) * 128;
    text(n, 49, y, 17, { ...muted, ...right, maxWidth: 46 });
    ctx.fillStyle = colors.border;
    for (let x = 61; x < 650; x += 10) ctx.fillRect(x, y, 6, 1);
  }
  days.forEach((value, i) => {
    const x = 61 + ((i + 0.5) * 590) / days.length;
    if (value) {
      const bar = (value / max) * 128;
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.roundRect(x - 6, 241 - bar, 12, bar, [2, 2, 0, 0]);
      ctx.fill();
    }
    if ([1, 5, 10, 15, 20, 25, days.length].includes(i + 1))
      text(i + 1, x, 262, 20, { ...muted, align: "center", numeric: true });
  });

  let y = 308;
  function section(title: string) {
    text(title, 31, y, 23, { weight: 700 });
    ctx.fillStyle = colors.border;
    ctx.fillRect(31, y + 20, 617, 1);
  }
  function ranking(title: string, rows: (Ranking | Profile)[]) {
    const countX = previousMonth ? 475 : 646;
    section(title);
    text("Logs", countX, y, 19, { ...muted, align: "right" });
    if (previousMonth)
      text("t.o.v. " + previousMonth, 646, y, 19, {
        ...muted,
        align: "right",
        maxWidth: 154,
      });
    y += 46;
    rows.forEach((row, i) => {
      text(i + 1, 31, y, 20, { ...muted, numeric: true });
      let x = 65;
      if ("avatar" in row) {
        if (row.avatar) drawAvatar(ctx, row.avatar, x, y - 16, 32);
        else {
          ctx.fillStyle = colors.border;
          ctx.beginPath();
          ctx.arc(x + 16, y, 16, 0, 2 * Math.PI);
          ctx.fill();
          text(row.name[0]!.toUpperCase(), x + 16, y, 18, { align: "center" });
        }
        x += 43;
      }
      text(row.name, x, y, 22, {
        weight: 500,
        color: colors.subtleText,
        maxWidth: countX - x - 72,
      });
      text(row.count, countX, y, 22, { ...right, maxWidth: 60 });
      if (previousMonth) {
        const diff = row.count - row.previous;
        text(
          !row.previous ? "Nieuw" : diff > 0 ? "+" + diff : diff,
          646,
          y,
          21,
          { ...right, color: diff > 0 ? colors.accent : colors.mutedText },
        );
      }
      y += 40;
    });
    y += 18;
  }
  ranking("Actiefste subcategorieën", summary.categories);
  ranking("Actiefste loggers", summary.loggers);
  if (highlights.length) {
    section("Hoogtepunten");
    y += 46;
    for (const item of highlights) {
      text(item.label, 31, y, 20, { weight: 600, color: colors.accent });
      text(item.value, 216, y, 21, { color: colors.subtleText, maxWidth: 432 });
      y += 38;
    }
  }
  if (milestones.length) {
    if (highlights.length) y += 18;
    section("Mijlpalen");
    y += 46;
    for (const { date, title } of milestones) {
      text(date, 31, y, 20, {
        weight: 600,
        color: colors.accent,
        maxWidth: 152,
      });
      text(title, 198, y, 21, { color: colors.subtleText, maxWidth: 450 });
      y += 38;
    }
  }
  return canvas.toBuffer("image/png");
}
