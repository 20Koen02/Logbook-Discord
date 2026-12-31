import { GlobalFonts, loadImage, type Canvas, type Image } from "canvas";
import { fileURLToPath } from "node:url";
import { View, parse as vegaParse } from "vega";
import { compile, type TopLevelSpec } from "vega-lite";
import {
  getReportingMonthStart,
  getReportingPeriod,
} from "./reporting-time.js";

export type GraphRow = {
  amount: number;
  created_at: string;
};

type GraphHeader = {
  subject: string;
  category?: string;
  user: { username: string; avatarURL: string } | null;
};

type GraphPoint = {
  amount: number;
  date: string;
};

export const GRAPH_FILE_NAME = "graph.png";
const PLOT_WIDTH = 1300;
const AVATAR_SIZE = 56;
const SUBTITLE_SIZE = 32;
const SUBTITLE_GAP = 8;
const PLOT_GAP = 24;
const GRAPH_FONT_FAMILY = "Montserrat";
// Preserve the old Linux tick-label font and its equal-width digits.
const GRAPH_LABEL_FONT_FAMILY = "DejaVu Sans";

for (const [file, family] of [
  ["Montserrat-VariableFont_wght.ttf", GRAPH_FONT_FAMILY],
  ["DejaVuSans.ttf", GRAPH_LABEL_FONT_FAMILY],
] as const) {
  const font = GlobalFonts.registerFromPath(
    fileURLToPath(new URL(`../../fonts/${file}`, import.meta.url)),
    family,
  );
  if (!font) throw new Error(`Could not load graph font: ${file}`);
}

const colors = {
  background: "#202225",
  panel: "#292b2f",
  plot: "#2f3136",
  border: "#40444b",
  accent: "#f89b29",
  text: "#ffffff",
  mutedText: "#b9bbbe",
  subtleText: "#dcddde",
} as const;

const DUTCH_MONTH_ABBREVIATIONS = [
  "jan",
  "feb",
  "mrt",
  "apr",
  "mei",
  "jun",
  "jul",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
] as const;

const toUtcIsoString = (timestamp: string) => `${timestamp.replace(" ", "T")}Z`;

const getMonthTicks = (year: number, currentMonth: number) => {
  const ticks: string[] = [];

  for (let month = 0; month <= currentMonth; month++) {
    ticks.push(getReportingMonthStart(year, month).toISOString());
  }

  return ticks;
};

const toCumulativeGraphData = (data: GraphRow[]): GraphPoint[] => {
  let runningAmount = 0;

  const cumulativeData = data.map((row) => {
    runningAmount += row.amount;

    return {
      amount: runningAmount,
      date: toUtcIsoString(row.created_at),
    };
  });

  const [firstPoint] = cumulativeData;
  if (!firstPoint) {
    return cumulativeData;
  }

  return [
    {
      amount: 0,
      date: firstPoint.date,
    },
    ...cumulativeData,
  ];
};

const createGraphSpec = (
  data: GraphRow[],
  ticks: string[],
  startOfYear: Date,
  now: Date,
): TopLevelSpec => {
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    width: PLOT_WIDTH,
    height: 600,
    padding: {
      top: 32 + AVATAR_SIZE + SUBTITLE_GAP + SUBTITLE_SIZE + PLOT_GAP,
      right: 32,
      bottom: 32,
      left: 32,
    },
    background: colors.background,
    data: {
      values: toCumulativeGraphData(data),
    },
    mark: {
      type: "line",
      interpolate: "step-after",
      color: colors.accent,
      strokeWidth: 6,
    },
    encoding: {
      x: {
        field: "date",
        type: "temporal",
        scale: {
          type: "utc",
          domain: [startOfYear.toISOString(), now.toISOString()],
        },
        axis: {
          title: null,
          values: ticks,
          labelExpr: `['${DUTCH_MONTH_ABBREVIATIONS.join("','")}'][indexof([${ticks.map((tick) => Date.parse(tick)).join(",")}], toNumber(datum.value))]`,
          labelAngle: 0,
          labelColor: colors.subtleText,
          tickColor: colors.border,
          tickSize: 8,
          grid: false,
          domainColor: colors.border,
        },
      },
      y: {
        field: "amount",
        type: "quantitative",
        axis: {
          title: "Aantal",
          tickMinStep: 1,
          tickCount: 10,
          format: "d",
          titleColor: colors.text,
          titlePadding: 14,
          labelColor: colors.subtleText,
          labelPadding: 8,
          tickColor: colors.border,
          domainColor: colors.border,
          grid: true,
          gridColor: colors.border,
          gridOpacity: 0.75,
          gridDash: [8, 6],
        },
      },
    },
    config: {
      view: {
        fill: colors.plot,
        stroke: colors.border,
        strokeOpacity: 1,
      },
      axis: {
        labelFont: GRAPH_LABEL_FONT_FAMILY,
        labelFontSize: 32,
        titleFont: GRAPH_FONT_FAMILY,
        titleFontSize: 32,
        titleFontWeight: "normal",
      },
      style: {
        "guide-label": {
          fill: colors.subtleText,
        },
        "guide-title": {
          fill: colors.text,
        },
      },
      background: colors.panel,
    },
  };
};

const drawHeader = (
  canvas: Canvas,
  { category, subject, user }: GraphHeader,
  year: number,
  avatar: Image | null,
) => {
  const ctx = canvas.getContext("2d");
  const subtitle = `${category ?? subject} • YTD ${year}`;
  const title = category ? subject : "";
  const radius = AVATAR_SIZE / 2;
  const gap = 14;

  // Vega leaves the canvas origin at the top left of the plot, with scaling applied.
  ctx.save();
  ctx.translate(PLOT_WIDTH / 2, -PLOT_GAP - SUBTITLE_SIZE / 2);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `${SUBTITLE_SIZE}px ${GRAPH_FONT_FAMILY}`;
  ctx.fillStyle = colors.mutedText;
  ctx.fillText(subtitle, 0, 0, PLOT_WIDTH);

  ctx.translate(0, -SUBTITLE_SIZE / 2 - SUBTITLE_GAP - radius);
  ctx.textAlign = "left";
  const titleFont = `bold 48px ${GRAPH_FONT_FAMILY}`;
  const creditFont = `36px ${GRAPH_FONT_FAMILY}`;
  const credit = title ? "gelogd door" : "Gelogd door";
  const username = user?.username ?? "";

  ctx.font = titleFont;
  const titleWidth = ctx.measureText(title).width;
  const usernameWidth = ctx.measureText(username).width;
  ctx.font = creditFont;
  const creditX = title ? titleWidth + gap : 0;
  const avatarX = creditX + ctx.measureText(credit).width + gap;
  const usernameX = avatarX + (avatar ? AVATAR_SIZE + gap : 0);
  const width = user ? usernameX + usernameWidth : titleWidth;
  const scale = Math.min(1, PLOT_WIDTH / width);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, 0);

  ctx.font = titleFont;
  ctx.fillStyle = colors.text;
  if (title) ctx.fillText(title, 0, 0);
  if (user) {
    ctx.fillText(username, usernameX, 0);
    ctx.font = creditFont;
    ctx.fillStyle = colors.subtleText;
    ctx.fillText(credit, creditX, 0);
  }
  if (avatar) {
    ctx.beginPath();
    ctx.arc(avatarX + radius, 0, radius, 0, 2 * Math.PI);
    ctx.clip();
    ctx.drawImage(avatar, avatarX, -radius, AVATAR_SIZE, AVATAR_SIZE);
  }
  ctx.restore();
};

export const renderGraph = async (
  data: GraphRow[],
  header: GraphHeader,
  startOfYear: Date,
  now: Date,
) => {
  const { year, month } = getReportingPeriod(now);
  const spec = createGraphSpec(
    data,
    getMonthTicks(year, month),
    startOfYear,
    now,
  );
  const compiled = compile(spec).spec;
  const view = new View(vegaParse(compiled), { renderer: "none" });

  try {
    // Leave time for Discord's initial reply even if the avatar CDN stalls.
    const avatar = header.user
      ? loadImage(header.user.avatarURL, {
          requestOptions: { signal: AbortSignal.timeout(1000) },
        }).catch(() => null)
      : null;
    const canvas = (await view.toCanvas(2)) as unknown as Canvas;
    drawHeader(canvas, header, year, await avatar);
    return canvas.toBuffer("image/png");
  } finally {
    view.finalize();
  }
};
