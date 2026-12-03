import type { APIRoute } from "astro"
import { brand } from "../brand.ts"
export const GET: APIRoute = () => new Response(`User-agent: *\nAllow: /\n\nSitemap: ${brand.siteUrl}/sitemap-index.xml\n`, { headers: { "content-type": "text/plain; charset=utf-8" } })
