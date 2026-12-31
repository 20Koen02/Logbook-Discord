import type { GraphRow } from "./graph-utils.js";
import {
  colors,
  drawHeader,
  DUTCH_MONTH_ABBREVIATIONS,
  type GraphHeader,
  loadAvatar,
  reportCanvas,
} from "./report-canvas.js";
import {
  getReportingPeriod,
  reportingDay,
  toSqliteTimestamp,
} from "./reporting-time.js";

export function dailyActivity(data: GraphRow[]) {
  const days = new Map<string, number>();
  for (const row of data) {
    const date = reportingDay(row.created_at);
    days.set(date, (days.get(date) ?? 0) + row.amount);
  }
  return days;
}

function scaleFor(peak: number) {
  const shades = ["#393c42", "#814c26", "#af6423", "#d67d1e", colors.accent];
  if (peak <= 4)
    return Array.from({ length: peak + 1 }, (_, n) => ({
      min: n,
      label: String(n),
      color: shades[Math.round((n * 4) / peak)]!,
    }));
  // Use four intensity bands with rounded boundaries for large amounts.
  const power = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.floor(peak / 4 / power) * power;
  const starts =
    peak <= 10 ? [0, 1, 2, 4, 7] : [0, 1, step, step * 2, step * 3];
  const format = new Intl.NumberFormat("nl-NL", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return starts.map((min, i) => {
    const next = starts[i + 1];
    const label =
      peak >= 1000 && min > 0
        ? "≥" + format.format(min)
        : next === undefined
          ? format.format(min) + "+"
          : next === min + 1
            ? String(min)
            : `${format.format(min)}–${format.format(next - 1)}`;
    return { min, label, color: shades[i]! };
  });
}

export async function renderHeatmap(
  data: GraphRow[],
  header: GraphHeader,
  now: Date,
) {
  const { year } = getReportingPeriod(now);
  const today = reportingDay(toSqliteTimestamp(now));
  const days = dailyActivity(data);
  const scale = scaleFor(Math.max(...days.values()));
  const { canvas, ctx, text } = reportCanvas(596);
  const avatar = header.user ? await loadAvatar(header.user.avatarURL) : null;
  ctx.save();
  ctx.translate(24, 100);
  ctx.scale(2 / 3, 2 / 3);
  drawHeader(ctx, 948, header, year, avatar);
  ctx.restore();

  for (const half of [0, 6]) {
    const y = half === 0 ? 133 : 335;
    const date = new Date(Date.UTC(year, half, 1));
    const shift = (date.getUTCDay() + 6) % 7;
    for (const [index, label] of ["ma", "wo", "vr", "zo"].entries()) {
      text(label, 46, y + index * 44 + 9, 20, {
        color: colors.mutedText,
        align: "right",
        numeric: true,
      });
    }
    for (
      let index = shift;
      date.getUTCFullYear() === year && date.getUTCMonth() < half + 6;
      index++, date.setUTCDate(date.getUTCDate() + 1)
    ) {
      const key = date.toISOString().slice(0, 10);
      const x = 58 + Math.floor(index / 7) * 22;
      const top = y + (index % 7) * 22;
      if (date.getUTCDate() === 1)
        text(DUTCH_MONTH_ABBREVIATIONS[date.getUTCMonth()]!, x, y - 19, 21, {
          color: colors.subtleText,
          weight: 500,
        });
      ctx.beginPath();
      ctx.roundRect(x, top, 19, 19, 3);
      if (key > today) {
        ctx.strokeStyle = colors.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        const amount = days.get(key) ?? 0;
        ctx.fillStyle = scale.findLast((level) => level.min <= amount)!.color;
        ctx.fill();
      }
    }
  }
  const width = Math.min(
    625 / scale.length,
    Math.max(80, ...scale.map((l) => l.label.length * 12 + 41)),
  );
  for (const [i, level] of scale.entries()) {
    const x = 340 + width * (i - scale.length / 2) + 10;
    ctx.fillStyle = level.color;
    ctx.beginPath();
    ctx.roundRect(x, 510, 19, 19, 3);
    ctx.fill();
    text(level.label, x + 26, 520, 20, {
      color: colors.subtleText,
      numeric: true,
      maxWidth: width - 36,
    });
  }
  const total = data.reduce((sum, row) => sum + row.amount, 0);
  const number = total.toLocaleString("nl-NL");
  const count = header.category
    ? `Totaal: ${number}`
    : `${number} ${total === 1 ? "log" : "logs"}`;
  const active = `${days.size} actieve ${days.size === 1 ? "dag" : "dagen"}`;
  const until = `${Number(today.slice(8))} ${DUTCH_MONTH_ABBREVIATIONS[Number(today.slice(5, 7)) - 1]}`;
  const stats = `${count}  •  ${active}  •  t/m ${until}`;
  text(stats, 340, 562, 20, {
    color: colors.mutedText,
    align: "center",
    maxWidth: 628,
  });
  return {
    image: canvas.toBuffer("image/png"),
    description: `${header.subject}${header.user ? " van " + header.user.username : ""} in ${year}: ${stats}`,
  };
}
