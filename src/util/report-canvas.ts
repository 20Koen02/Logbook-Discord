import {
  GlobalFonts,
  loadImage,
  type SKRSContext2D,
  createCanvas,
  type Image,
} from "canvas";
import { fileURLToPath } from "node:url";

export type GraphHeader = {
  subject: string;
  category?: string;
  user: { username: string; avatarURL: string } | null;
};

export const AVATAR_SIZE = 56;
export const SUBTITLE_SIZE = 32;
export const SUBTITLE_GAP = 8;
export const PLOT_GAP = 24;
export const GRAPH_FONT_FAMILY = "Montserrat";
// Preserve the old Linux tick-label font and its equal-width digits.
export const GRAPH_LABEL_FONT_FAMILY = "DejaVu Sans";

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

export const colors = {
  background: "#202225",
  panel: "#292b2f",
  plot: "#2f3136",
  border: "#40444b",
  accent: "#f89b29",
  text: "#ffffff",
  mutedText: "#b9bbbe",
  subtleText: "#dcddde",
} as const;

export const DUTCH_MONTH_ABBREVIATIONS = [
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

export const drawHeader = (
  ctx: SKRSContext2D,
  maxWidth: number,
  { category, subject, user }: GraphHeader,
  year: number,
  avatar: Image | null,
) => {
  const subtitle = `${category ?? (user ? subject : "Alle subcategorieën")} • YTD ${year}`;
  const title = category || !user ? subject : "";
  const radius = AVATAR_SIZE / 2;
  const gap = 14;

  ctx.save();
  ctx.translate(maxWidth / 2, -PLOT_GAP - SUBTITLE_SIZE / 2);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `${SUBTITLE_SIZE}px ${GRAPH_FONT_FAMILY}`;
  ctx.fillStyle = colors.mutedText;
  ctx.fillText(subtitle, 0, 0, maxWidth);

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
  const scale = Math.min(1, maxWidth / width);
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
  if (avatar) drawAvatar(ctx, avatar, avatarX, -radius, AVATAR_SIZE);
  ctx.restore();
};

export function drawAvatar(
  ctx: SKRSContext2D,
  image: Image,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(image, x, y, size, size);
  ctx.restore();
}

// Leave time for Discord's initial reply even if the avatar CDN stalls.
export function loadAvatar(url: string) {
  return loadImage(url, {
    requestOptions: { signal: AbortSignal.timeout(1000) },
  }).catch(() => null);
}

export function reportCanvas(height: number) {
  const canvas = createCanvas(1360, height * 2);
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, 680, height);
  ctx.textBaseline = "middle";
  function text(
    value: string | number,
    x: number,
    y: number,
    size: number,
    options: {
      color?: string;
      align?: "left" | "center" | "right";
      weight?: number;
      maxWidth?: number;
      numeric?: boolean;
    } = {},
  ) {
    ctx.font = `${options.weight ?? 400} ${size}px "${options.numeric ? GRAPH_LABEL_FONT_FAMILY : GRAPH_FONT_FAMILY}"`;
    ctx.textAlign = options.align ?? "left";
    ctx.fillStyle = options.color ?? colors.text;
    ctx.fillText(String(value), x, y, options.maxWidth ?? 680);
  }
  return { canvas, ctx, text };
}
