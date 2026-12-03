// @ts-check
import { defineConfig } from "astro/config"
import sitemap from "@astrojs/sitemap"
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from "node:url"
import { brand } from "./src/brand.ts"

export default defineConfig({
  site: brand.siteUrl,
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "always" },
  compressHTML: true,
  prefetch: { prefetchAll: false, defaultStrategy: "hover" },
  integrations: [sitemap({ filter: (page) => !page.endsWith("/404") })],
  image: { responsiveStyles: false },
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      // The product's legal documents are the single source of truth; the site renders them, it doesn't copy them.
      alias: { "@web": fileURLToPath(new URL("../web/src", import.meta.url)) },
    },
    server: { fs: { allow: [".."] } },
  },
})
