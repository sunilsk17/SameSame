import type { MetadataRoute } from "next";
import { BASE_PATH, SITE } from "@/lib/site";

export const dynamic = "force-static";

/** Lets browsers install SameSame as an app that opens straight into the tool. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE.name}: reconcile two spreadsheets privately`,
    short_name: SITE.name,
    description: SITE.description,
    id: `${BASE_PATH}/app/`,
    start_url: `${BASE_PATH}/app/`,
    scope: `${BASE_PATH}/`,
    display: "standalone",
    background_color: "#f8f8f6",
    theme_color: "#4338ca",
    icons: [
      { src: `${BASE_PATH}/icon-192.png`, sizes: "192x192", type: "image/png" },
      { src: `${BASE_PATH}/icon-512.png`, sizes: "512x512", type: "image/png" },
      { src: `${BASE_PATH}/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
