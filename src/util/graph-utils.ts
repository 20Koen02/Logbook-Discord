import type { Canvas } from "canvas";
import {
  type GraphHeader,
  AVATAR_SIZE,
  SUBTITLE_SIZE,
  SUBTITLE_GAP,
  PLOT_GAP,
  GRAPH_FONT_FAMILY,
  GRAPH_LABEL_FONT_FAMILY,
  colors,
  DUTCH_MONTH_ABBREVIATIONS,
  drawHeader,
  loadAvatar,
} from "./report-canvas.js";
import { View, parse as vegaParse } from "vega";
import { compile, type TopLevelSpec } from "vega-lite";
import {
  getReportingMonthStart,
  getReportingPeriod,
  toUtcIsoString,
} from "./reporting-time.js";

export type GraphRow = {
  amount: number;
  created_at: string;
};

type GraphPoint = {
  amount: number;
  date: string;
};

export const GRAPH_FILE_NAME = "graph.png";
const PLOT_WIDTH = 1300;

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
    const avatar = header.user ? loadAvatar(header.user.avatarURL) : null;
    // Vega leaves the canvas origin at the top left of the plot.
    const canvas = (await view.toCanvas(2)) as unknown as Canvas;
    drawHeader(canvas.getContext("2d"), PLOT_WIDTH, header, year, await avatar);
    return canvas.toBuffer("image/png");
  } finally {
    view.finalize();
  }
};
