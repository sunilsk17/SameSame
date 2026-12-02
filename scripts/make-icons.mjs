// Renders the app icons from the logo. Run after changing the logo: node scripts/make-icons.mjs
// Uses sharp, which Next.js already installs for image handling.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const root = join(import.meta.dirname, "..");
const ACCENT = "#4338ca";

/** Two sheets: one outlined behind, one solid in front with a check mark. */
const mark = (line, solid, check) => `
  <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="${line}" stroke-width="2.4"/>
  <rect x="12" y="12" width="16" height="16" rx="4" fill="${solid}"/>
  <path d="M15.6 20.2l3 3 5.8-6.4" fill="none" stroke="${check}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;

/** For browser tabs: transparent background. */
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${mark(ACCENT, ACCENT, "#fff")}
</svg>
`;

/** White mark on the accent colour; `scale` keeps it inside the safe zone of maskable icons. */
const appIcon = (scale, rounded = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="${rounded ? 7 : 0}" fill="${ACCENT}"/>
  <g transform="translate(${16 - 16 * scale} ${16 - 16 * scale}) scale(${scale})">${mark("#fff", "#fff", ACCENT)}</g>
</svg>`;

writeFileSync(join(root, "src", "app", "icon.svg"), favicon);
const png = (svg, size, file) => sharp(Buffer.from(svg), { density: 72 * (size / 32) }).resize(size, size).png().toFile(file);
await png(appIcon(0.78, false), 180, join(root, "src", "app", "apple-icon.png"));
await png(appIcon(0.78), 192, join(root, "public", "icon-192.png"));
await png(appIcon(0.78), 512, join(root, "public", "icon-512.png"));
await png(appIcon(0.62, false), 512, join(root, "public", "icon-maskable-512.png"));
console.log("Icons written.");
