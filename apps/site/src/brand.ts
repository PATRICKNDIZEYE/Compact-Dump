// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE BRAND, IN ONE PLACE.
//
// Locked identity: Compact — "Dispatch" (Round 2, Shortlist A).
// The C is a 20×20 continuous-corner block on the 24-module grid; the negative space carved through its counter
// and converging 23.8° jaws is an outbound forward arrow (→). Put the Signature Blue arrow back into the C and
// the 20×20 block is whole again, with nothing wasted. Wordmark boolean-cut from Hanken Grotesk 800 (SIL OFL 1.1)
// with matching 23.8° dispatch jaws on both c's. Zero live text: all artwork is pure outlined SVG paths.
//
// Favicons, touch icons, the manifest, the brand page's downloads and OG images regenerate from this file on
// `pnpm build` (`scripts/og.mjs`). The web app's equivalent is `apps/web/src/brand/brand.ts`.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Mark {
  /** SVG viewBox of the outlined artwork. Paths sit in font/grid units with y pointing up, drawn inside
   *  `<g transform="scale(1 -1)">`. */
  viewBox: string
  paths: string[]
}

export interface Brand {
  /** Lower-case key, used for storage keys and file names. */
  key: string
  /** The name as written in sentences (never used as a lowercase adjective). */
  name: string
  /** Descriptor form for first/legal mention. */
  descriptor: string
  /** How to say it, for the FAQ and press. */
  pronounce?: string
  /** Apex domain of the marketing site. */
  domain: string
  /** Canonical origin of the marketing site (no trailing slash). */
  siteUrl: string
  /** The product web app: Sign in goes here, and invitation codes are redeemed at `${appUrl}/signup`. */
  appUrl: string
  email: { sales: string; support: string; security: string; privacy: string; legal: string }
  /** The company that operates the service, as it should appear in the footer and legal notice. */
  legalEntity: string
  /** One line used in meta descriptions and the footer. */
  tagline: string
  /** The full custom wordmark (outlined). */
  wordmark: Mark
  /** Horizontal lockup: Dispatch symbol + custom wordmark (outlined). */
  lockup: Mark
  /** The standalone Dispatch C symbol (outlined). */
  symbol: Mark
  /** The negative-space forward dispatch arrow inside the C (`C + arrow = solid 20×20 block`), for flat motion. */
  arrow: string
  /** The <=32 px optical favicon cut: continuous-corner block + knocked-out dispatch arrow. */
  favicon: { viewBox: string; tile: string; symbol: string }
  /** One-sentence story of the mark, used on `/brand`. */
  story: string
}

const WORDMARK_PATHS = [
  "M1952.6 -204H2089.4V63.7Q2092.4 58.7 2095.8 54Q2120 20.4 2154.2 5Q2188.4 -10.4 2225 -10.4Q2282.2 -10.4 2328.8 19.8Q2375.4 50 2403 107.5Q2430.6 165 2430.6 246Q2430.6 319.8 2406.2 378.1Q2381.8 436.4 2335.7 469.9Q2289.6 503.4 2225 503.4Q2191.6 503.4 2158.2 490.6Q2124.8 477.8 2098.5 444.1Q2093.7 438 2089.4 430.9V493H1952.6ZM1120.6 0H1258.4V244.2Q1258.4 291.8 1268.4 322.6Q1278.4 353.4 1298.4 368.7Q1318.4 384 1348 384Q1382.8 384 1402 358.6Q1421.2 333.2 1421.2 282.2V0H1558.2V244.2Q1558.2 291.8 1567.7 322.7Q1577.2 353.6 1596.3 368.8Q1615.4 384 1644.2 384Q1669.4 384 1686.3 372.8Q1703.2 361.6 1712.1 338.6Q1721 315.6 1721 280.8V0H1858.6V314.4Q1858.6 361.4 1839.6 404.5Q1820.6 447.6 1780.8 475.5Q1741 503.4 1676.8 503.4Q1637.6 503.4 1599.1 486.1Q1563.6 470.2 1534.9 433Q1532.1 437.1 1529.2 440.9Q1502 475.8 1466.4 489.6Q1430.8 503.4 1394.6 503.4Q1370 503.4 1343.9 496.2Q1317.8 489 1294 470.9Q1274 455.7 1258.4 430.1V493H1120.6ZM787.8 -10.4Q860.1 -10.4 916.6 23Q973.1 56.5 1005.6 114.7Q1038 173 1038 247Q1038 321.7 1005.4 379.7Q972.8 437.8 916.5 470.6Q860.2 503.4 787.8 503.4Q715.4 503.4 658.5 470.5Q601.6 437.6 569.1 379.7Q536.6 321.8 536.6 247.4Q536.6 172.9 569.2 114.6Q601.8 56.2 658.7 22.9Q715.6 -10.4 787.8 -10.4ZM2811.4 0H2937.4V312.2Q2937.4 401 2879.2 452.2Q2821 503.4 2717.6 503.4Q2653.8 503.4 2598.8 486.5Q2543.8 469.6 2488.4 428.8L2551.8 333.6Q2582.4 358.2 2624.6 373.1Q2666.8 388 2706 388Q2748 388 2774.3 369.8Q2800.6 351.6 2800.6 312.2V302.2H2661.4Q2627.6 302.2 2597.7 296.1Q2567.8 290 2544.2 276.2Q2514.2 259.4 2496.1 228.1Q2478 196.8 2478 154.2Q2478 105 2502.9 67.6Q2527.8 30.2 2570.9 9.9Q2614 -10.4 2667.6 -10.4Q2700.6 -10.4 2732.3 2.1Q2764 14.6 2790.4 44.4Q2796.3 51.1 2801.8 58.9ZM3709.8 -10.4Q3732.6 -10.4 3754.1 -6.6Q3775.6 -2.8 3797 5V110.2Q3782.6 106.2 3770.2 104.1Q3757.8 102 3747.8 102Q3714.6 102 3703.2 124.1Q3691.8 146.2 3691.8 189.6V386.2H3797V493H3691.8V676.2L3553 601.8V493H3467V386.2H3553V150.8Q3553 91 3575 55.8Q3597 20.6 3633.1 5.1Q3669.2 -10.4 3709.8 -10.4ZM3246.8 -10.4Q3319.1 -10.4 3375.6 23Q3432.1 56.5 3464.6 114.7Q3471.4 127 3476.8 139.9L3301.3 98.5V122.5Q3278.1 110.2 3247.1 110.2Q3210.8 110.2 3185.4 126.3Q3160 142.4 3146.6 173.3Q3133.2 204.2 3133.2 247.1Q3133.2 290.8 3146.6 320.8Q3160 350.8 3185.4 366.9Q3210.8 383 3247.1 383Q3278.1 383 3301.3 370.8V394.5L3477.3 352.9Q3471.7 366.8 3464.4 379.7Q3431.8 437.8 3375.5 470.6Q3319.2 503.4 3246.8 503.4Q3174.4 503.4 3117.5 470.5Q3060.6 437.6 3028.1 379.7Q2995.6 321.8 2995.6 247.4Q2995.6 172.9 3028.2 114.6Q3060.8 56.2 3117.7 22.9Q3174.6 -10.4 3246.8 -10.4ZM285.8 -10.4Q358.1 -10.4 414.6 23Q471.1 56.5 503.6 114.7Q510.4 127 515.8 139.9L340.3 98.5V122.5Q317.1 110.2 286.1 110.2Q249.8 110.2 224.4 126.3Q199 142.4 185.6 173.3Q172.2 204.2 172.2 247.1Q172.2 290.8 185.6 320.8Q199 350.8 224.4 366.9Q249.8 383 286.1 383Q317.1 383 340.3 370.8V394.5L516.3 352.9Q510.7 366.8 503.4 379.7Q470.8 437.8 414.5 470.6Q358.2 503.4 285.8 503.4Q213.4 503.4 156.5 470.5Q99.6 437.6 67.1 379.7Q34.6 321.8 34.6 247.4Q34.6 172.9 67.2 114.6Q99.8 56.2 156.7 22.9Q213.6 -10.4 285.8 -10.4ZM788.1 110.2Q751.8 110.2 726.4 126.3Q701 142.4 687.6 173.3Q674.2 204.2 674.2 247.1Q674.2 290.8 687.6 320.8Q701 350.8 726.4 366.9Q751.8 383 788.1 383Q823.6 383 848.9 367Q874.2 351 887.2 320.9Q900.2 290.8 900.2 247.1Q900.2 204.2 887.2 173.3Q874.2 142.4 848.9 126.3Q823.6 110.2 788.1 110.2ZM2184.6 115.4Q2151.6 115.4 2127.2 131.5Q2102.8 147.6 2089.8 176.8Q2076.8 206 2076.8 246Q2076.8 286.8 2089.8 316Q2102.8 345.2 2127.2 361.3Q2151.6 377.4 2184.6 377.4Q2218.4 377.4 2242.5 361.7Q2266.6 346 2279.7 316.4Q2292.8 286.8 2292.8 246Q2292.8 206 2279.7 176.4Q2266.6 146.8 2242.5 131.1Q2218.4 115.4 2184.6 115.4ZM2800.6 200.6Q2800.5 171.5 2785.3 148.9Q2770 126.2 2744.5 113.2Q2719 100.2 2688.4 100.2Q2655.4 100.2 2635.6 114.8Q2615.8 129.4 2615.8 154Q2615.8 165.2 2620.5 174.2Q2625.2 183.2 2633.4 189.2Q2642.6 195.8 2655 198.2Q2667.4 200.6 2681.4 200.6Z",
]

const LOCKUP_SYMBOL_PATH =
  "M-808.1 -133.1H-398.2C-301.7 -133.1 -223.5 -54.9 -223.5 41.5V147.8L-572.8 22.5V106H-732.2C-778.3 106 -815.7 143.4 -815.7 189.6V303.4C-815.7 349.6 -778.3 387 -732.2 387H-572.8V470.5L-223.5 345.2V451.5C-223.5 547.9 -301.7 626.1 -398.2 626.1H-808.1C-904.6 626.1 -982.8 547.9 -982.8 451.5V41.5C-982.8 -54.9 -904.6 -133.1 -808.1 -133.1Z"

const compact: Brand = {
  key: "compact",
  name: "Compact",
  descriptor: "Compact Workspace",
  domain: "mail.runcompact.com",
  siteUrl: "https://mail.runcompact.com",
  appUrl: "https://mail.runcompact.com/app",
  email: {
    sales: "hello@runcompact.com",
    support: "support@runcompact.com",
    security: "security@runcompact.com",
    privacy: "privacy@runcompact.com",
    legal: "legal@runcompact.com",
  },
  legalEntity: "[COMPANY LEGAL NAME]",
  tagline: "The independent workspace: email, calendar, contacts and files on your own domain.",
  wordmark: {
    viewBox: "34.6 -676.2 3762.4 880.2",
    paths: WORDMARK_PATHS,
  },
  lockup: {
    viewBox: "-982.8 -676.2 4779.8 880.2",
    paths: [LOCKUP_SYMBOL_PATH, ...WORDMARK_PATHS],
  },
  symbol: {
    viewBox: "0 -1000 1000 1000",
    paths: [
      "M275 83.3H725C830.9 83.3 916.7 169.1 916.7 275V391.7L533.3 254.2V345.8H358.3C307.7 345.8 266.7 386.9 266.7 437.5V562.5C266.7 613.1 307.7 654.2 358.3 654.2H533.3V745.8L916.7 608.3V725C916.7 830.9 830.9 916.7 725 916.7H275C169.1 916.7 83.3 830.9 83.3 725V275C83.3 169.1 169.1 83.3 275 83.3Z",
    ],
  },
  arrow: "M358.3 345.8H533.3V254.2L916.7 391.7V608.3L533.3 745.8V654.2H358.3C307.7 654.2 266.7 613.1 266.7 562.5V437.5C266.7 386.9 307.7 345.8 358.3 345.8Z",
  favicon: {
    viewBox: "0 -1000 1000 1000",
    tile: "M254.2 50H745.8C858.6 50 950 141.4 950 254.2V745.8C950 858.6 858.6 950 745.8 950H254.2C141.4 950 50 858.6 50 745.8V254.2C50 141.4 141.4 50 254.2 50Z",
    symbol: "M350 333.3H516.7V237.5L950 377.1V622.9L516.7 762.5V666.7H350C294.8 666.7 250 621.9 250 566.7V433.3C250 378.1 294.8 333.3 350 333.3Z",
  },
  story: "The C is a 20×20 continuous-corner block on the 24-module grid; the negative space inside its counter and 23.8° jaws is a forward dispatch arrow. Put the Signature Blue arrow back and the block is whole, with nothing wasted.",
}

export const BRANDS = { compact } as const

/** ← The one line that picks the brand entry. */
export const brand: Brand = BRANDS.compact
