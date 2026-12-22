/**
 * Build-time PWA icon generator for YUDI ARENA — zero external dependencies.
 *
 * The four manifest icons are rendered deterministically from geometry that
 * mirrors the UI design language (deep navy HUD background, cyan corner
 * glow, faint grid, glowing rings around a bold "Y" glyph) and written as
 * PNG files. vite.config.ts runs it at `buildStart`, so every environment —
 * local dev, CI, Vercel — produces the icons without keeping binary assets
 * in the repository.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Plugin } from "vite";

type Rgb = [number, number, number];

interface IconSpec {
  /** Output file name inside the icons directory. */
  name: string;
  /** Canvas size in pixels (square icons). */
  size: number;
  /** Glyph/ring size fraction; 0.62 is the regular, authored geometry. */
  contentScale: number;
}

const ICON_SPECS: ReadonlyArray<IconSpec> = [
  { name: "icon-512.png", size: 512, contentScale: 0.62 },
  { name: "icon-192.png", size: 192, contentScale: 0.62 },
  { name: "maskable-512.png", size: 512, contentScale: 0.52 },
  { name: "apple-touch-icon.png", size: 180, contentScale: 0.6 },
];

const BACKGROUND: Rgb = [5, 10, 22];
const CYAN: Rgb = [56, 189, 248];
const WHITE: Rgb = [226, 240, 252];

/** Vertical center of the authored glyph (unit coordinates). */
const GLYPH_CENTER_Y = 0.489;
/** The "Y" as three capsule strokes, authored at contentScale 0.62. */
const GLYPH_STROKES: ReadonlyArray<
  readonly [readonly [number, number], readonly [number, number]]
> = [
  [
    [0.381, 0.373],
    [0.5, 0.518],
  ],
  [
    [0.617, 0.373],
    [0.5, 0.518],
  ],
  [
    [0.5, 0.518],
    [0.5, 0.605],
  ],
];
const GLYPH_STROKE_RADIUS = 0.024;

/** Glow rings behind the glyph: [radius multiplier, alpha 0..1]. */
const RINGS: ReadonlyArray<readonly [number, number]> = [
  [1.0, 90 / 255],
  [1.18, 40 / 255],
  [1.38, 18 / 255],
];
const RING_BASE_RADIUS = 0.36;
const RING_SIGMA = 0.006;

/** Corner glow (unit coordinates and radius). */
const GLOW_CENTER: readonly [number, number] = [0.22, 0.18];
const GLOW_RADIUS = 0.75;
const GLOW_ALPHA = 34 / 255;

const GRID_STEP_FRACTION = 1 / 6;
const GRID_ALPHA = 14 / 255;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Distance from point (px, py) to the segment (ax, ay)-(bx, by). */
function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lengthSquared = abx * abx + aby * aby;
  const t =
    lengthSquared === 0
      ? 0
      : Math.min(
          1,
          Math.max(0, ((px - ax) * abx + (py - ay) * aby) / lengthSquared),
        );
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}

function blend(source: Rgb, dest: Rgb, alpha: number): Rgb {
  const a = Math.min(1, Math.max(0, alpha));
  return [
    Math.round(source[0] * a + dest[0] * (1 - a)),
    Math.round(source[1] * a + dest[1] * (1 - a)),
    Math.round(source[2] * a + dest[2] * (1 - a)),
  ];
}

function renderIcon(spec: IconSpec): Uint8Array {
  const { size, contentScale } = spec;
  const rgba = new Uint8Array(size * size * 4);
  /** Geometry scale relative to the authored contentScale of 0.62. */
  const scale = contentScale / 0.62;

  const glowCx = GLOW_CENTER[0] * size;
  const glowCy = GLOW_CENTER[1] * size;
  const glowRadius = GLOW_RADIUS * size;
  const gridStep = GRID_STEP_FRACTION * size;
  const glyphRadiusPx = GLYPH_STROKE_RADIUS * size;
  const ringRadius = RING_BASE_RADIUS * contentScale * size;
  const ringSigma = RING_SIGMA * size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let color: Rgb = BACKGROUND;

      // Cyan corner glow (top-left).
      const glowDistance = Math.hypot(x - glowCx, y - glowCy);
      const glow = Math.pow(Math.max(0, 1 - glowDistance / glowRadius), 1.6);
      color = blend(CYAN, color, glow * GLOW_ALPHA);

      // Faint HUD grid.
      const gx = Math.min(x % gridStep, gridStep - (x % gridStep));
      const gy = Math.min(y % gridStep, gridStep - (y % gridStep));
      const grid = Math.min(gx, gy) < 1 ? GRID_ALPHA : 0;
      color = blend(CYAN, color, grid);

      // Soft glow rings around the glyph.
      for (const [multiplier, alpha] of RINGS) {
        const radius = ringRadius * multiplier;
        const distance = Math.hypot(x - size / 2, y - size / 2);
        const band = Math.exp(-((distance - radius) ** 2) / (2 * ringSigma * ringSigma));
        color = blend(CYAN, color, band * alpha);
      }

      // The "Y" glyph — maximum coverage over the three strokes.
      let glyphAlpha = 0;
      for (const [[ax, ay], [bx, by]] of GLYPH_STROKES) {
        const axScaled = 0.5 + (ax - 0.5) * scale;
        const ayScaled = GLYPH_CENTER_Y + (ay - GLYPH_CENTER_Y) * scale;
        const bxScaled = 0.5 + (bx - 0.5) * scale;
        const byScaled = GLYPH_CENTER_Y + (by - GLYPH_CENTER_Y) * scale;
        const distance = segmentDistance(
          x,
          y,
          axScaled * size,
          ayScaled * size,
          bxScaled * size,
          byScaled * size,
        );
        const coverage = 1 - smoothstep(
          glyphRadiusPx - 1,
          glyphRadiusPx + 1,
          distance,
        );
        glyphAlpha = Math.max(glyphAlpha, coverage);
      }
      color = blend(CYAN, color, glyphAlpha);
      // Brighter core pass over the glyph body.
      color = blend(WHITE, color, glyphAlpha * 0.28);

      const index = (y * size + x) * 4;
      rgba[index] = color[0];
      rgba[index + 1] = color[1];
      rgba[index + 2] = color[2];
      rgba[index + 3] = 255;
    }
  }
  return rgba;
}

/* ------------------------------ PNG encoding ----------------------------- */

const CRC_TABLE: ReadonlyArray<number> = (() => {
  const table = new Array<number>(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBytes, Buffer.from(data)]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBytes.copy(out, 4);
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(crcInput), 8 + data.length);
  return out;
}

/** Encode a square RGBA raster as a minimal 8-bit PNG (filter 0 per row). */
function encodePng(size: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA

  const stride = size * 4;
  const raw = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowStart + 1);
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

/* ------------------------------- Public API ------------------------------- */

/** Render and write all PWA icons into `outDir`. */
export function generatePwaIcons(outDir: string): void {
  mkdirSync(outDir, { recursive: true });
  for (const spec of ICON_SPECS) {
    const png = encodePng(spec.size, renderIcon(spec));
    writeFileSync(join(outDir, spec.name), png);
    console.log(
      `[pwa-icons] ${spec.name}: ${spec.size}x${spec.size}, ${png.length} bytes`,
    );
  }
}

/**
 * Vite plugin: regenerate the PWA icons on every build/dev start, so the
 * repository stays free of binary assets while `public/icons/` is always
 * complete for `manifest.webmanifest`, `sw.js` and apple-touch-icon.
 */
export function yudiPwaIcons(outDir: string): Plugin {
  return {
    name: "yudi-pwa-icons",
    buildStart() {
      generatePwaIcons(outDir);
    },
  };
}
