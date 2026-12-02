/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Renders the link preview image (public/og-image.png) shown when the site is shared.
// Run after changing the logo or the tagline: npx tsx scripts/make-social-image.tsx
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";

const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="#fff" stroke-width="2.4"/>
  <rect x="12" y="12" width="16" height="16" rx="4" fill="#fff"/>
  <path d="M15.6 20.2l3 3 5.8-6.4" fill="none" stroke="#4338ca" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const image = new ImageResponse(
  (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        background: "linear-gradient(135deg, #3730a3 0%, #4338ca 55%, #6366f1 100%)",
        color: "#fff",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <img width={88} height={88} src={`data:image/svg+xml,${encodeURIComponent(mark)}`} alt="" />
        <div style={{ fontSize: 56, letterSpacing: -1 }}>SameSame</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ fontSize: 64, lineHeight: 1.1, letterSpacing: -1.5 }}>Two spreadsheets in.</div>
        <div style={{ fontSize: 64, lineHeight: 1.1, letterSpacing: -1.5 }}>Every match, gap and mismatch out.</div>
      </div>
      <div style={{ display: "flex", fontSize: 30, opacity: 0.92 }}>Payments · bank statements · payouts · nothing uploaded</div>
    </div>
  ),
  { width: 1200, height: 630 },
);

const out = join(import.meta.dirname, "..", "public", "og-image.png");
writeFileSync(out, Buffer.from(await image.arrayBuffer()));
console.log(`Written ${out}`);
