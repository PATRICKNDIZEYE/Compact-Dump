// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE BRAND, IN ONE PLACE.
//
// The product is Compact (compact.so). The brand MARK is not final: every page, meta tag, OG image, favicon,
// structured-data block and legal page on this site reads its brand facts from this file, so the final mark is
// swapped here, in one place:
//
//     paste the outlined SVG paths of the new wordmark, symbol and favicon cut into the `compact` entry
//     (outlines, no live text), add `slot` if the mark has one, and run `pnpm build`.
//
// Favicons, touch icons, the manifest, the brand page's downloads and OG images are regenerated from these paths.
// Today's marks are temporary: the wordmark "compact" in Hanken Grotesk 800 with plain c's, and a neutral symbol
// (a rounded square with the wordmark's c). The web app's equivalent is apps/web/src/brand/brand.ts.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Mark {
  /** SVG viewBox of the outlined artwork. The paths are in font units with y pointing up, so they are drawn
   *  inside `<g transform="scale(1 -1)">`, exactly as exported by the brand generator. */
  viewBox: string
  paths: string[]
}

export interface Brand {
  /** Lower-case key, used for storage keys and file names. */
  key: string
  /** The name as written in sentences. */
  name: string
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
  /** The full wordmark (outlined). */
  wordmark: Mark
  /** The symbol on its own (outlined), for small spaces. */
  symbol: Mark
  /** The 16–48 px favicon cut: a tile and the symbol knocked out of it. */
  favicon: { viewBox: string; tile: string; symbol: string }
  /** A sentence on what the mark means. */
  story: string
  /** Optional: the letterbox slot inside the symbol, in the symbol's drawn coordinates (y down, after the flip).
   *  The hero animates a letter into it. Leave it out for a mark without a slot and the hero shows the mark still. */
  slot?: { x: number; y: number; w: number; h: number }
}

const compact: Brand = {
  key: "compact",
  name: "Compact",
  domain: "compact.so",
  siteUrl: "https://compact.so",
  appUrl: "https://app.compact.so",
  email: {
    sales: "hello@compact.so",
    support: "support@compact.so",
    security: "security@compact.so",
    privacy: "privacy@compact.so",
    legal: "legal@compact.so",
  },
  legalEntity: "[COMPANY LEGAL NAME]",
  tagline: "The independent workspace: email, calendar, contacts and files on your own domain.",
  wordmark: {
    viewBox: "34.6 -676.2 3766.4 880.2",
    paths: [
      "M1954.6 -204H2091.4V63.7Q2094.4 58.7 2097.8 54Q2122 20.4 2156.2 5Q2190.4 -10.4 2227 -10.4Q2284.2 -10.4 2330.8 19.8Q2377.4 50 2405 107.5Q2432.6 165 2432.6 246Q2432.6 319.8 2408.2 378.1Q2383.8 436.4 2337.7 469.9Q2291.6 503.4 2227 503.4Q2193.6 503.4 2160.2 490.6Q2126.8 477.8 2100.5 444.1Q2095.7 438 2091.4 430.9V493H1954.6ZM1122.6 0H1260.4V244.2Q1260.4 291.8 1270.4 322.6Q1280.4 353.4 1300.4 368.7Q1320.4 384 1350 384Q1384.8 384 1404 358.6Q1423.2 333.2 1423.2 282.2V0H1560.2V244.2Q1560.2 291.8 1569.7 322.7Q1579.2 353.6 1598.3 368.8Q1617.4 384 1646.2 384Q1671.4 384 1688.3 372.8Q1705.2 361.6 1714.1 338.6Q1723 315.6 1723 280.8V0H1860.6V314.4Q1860.6 361.4 1841.6 404.5Q1822.6 447.6 1782.8 475.5Q1743 503.4 1678.8 503.4Q1639.6 503.4 1601.1 486.1Q1565.6 470.2 1536.9 433Q1534.1 437.1 1531.2 440.9Q1504 475.8 1468.4 489.6Q1432.8 503.4 1396.6 503.4Q1372 503.4 1345.9 496.2Q1319.8 489 1296 470.9Q1276 455.7 1260.4 430.1V493H1122.6ZM789.8 -10.4Q862.1 -10.4 918.6 23Q975.1 56.5 1007.6 114.7Q1040 173 1040 247Q1040 321.7 1007.4 379.7Q974.8 437.8 918.5 470.6Q862.2 503.4 789.8 503.4Q717.4 503.4 660.5 470.5Q603.6 437.6 571.1 379.7Q538.6 321.8 538.6 247.4Q538.6 172.9 571.2 114.6Q603.8 56.2 660.7 22.9Q717.6 -10.4 789.8 -10.4ZM2813.4 0H2939.4V312.2Q2939.4 401 2881.2 452.2Q2823 503.4 2719.6 503.4Q2655.8 503.4 2600.8 486.5Q2545.8 469.6 2490.4 428.8L2553.8 333.6Q2584.4 358.2 2626.6 373.1Q2668.8 388 2708 388Q2750 388 2776.3 369.8Q2802.6 351.6 2802.6 312.2V302.2H2663.4Q2629.6 302.2 2599.7 296.1Q2569.8 290 2546.2 276.2Q2516.2 259.4 2498.1 228.1Q2480 196.8 2480 154.2Q2480 105 2504.9 67.6Q2529.8 30.2 2572.9 9.9Q2616 -10.4 2669.6 -10.4Q2702.6 -10.4 2734.3 2.1Q2766 14.6 2792.4 44.4Q2798.3 51.1 2803.8 58.9ZM3241.6 -10.4Q3318 -10.4 3374.1 26.1Q3430.2 62.6 3457.6 137.4L3337.8 184.8Q3327 151.4 3304.4 130.3Q3281.8 109.2 3241.6 109.2Q3203.8 109.2 3180.2 129.1Q3156.6 149 3145.9 180.9Q3135.2 212.8 3135.2 247Q3135.2 281.2 3145.9 312.6Q3156.6 344 3180.2 364Q3203.8 384 3241.6 384Q3281.8 384 3304.4 362.8Q3327 341.6 3337.8 308.4L3457.6 355.8Q3430.2 430.6 3374.1 467Q3318 503.4 3241.6 503.4Q3180.2 503.4 3134.5 481.8Q3088.8 460.2 3058.2 423.9Q3027.6 387.6 3012.6 341.6Q2997.6 295.6 2997.6 247Q2997.6 198.2 3012.6 152.2Q3027.6 106.2 3058.2 69.5Q3088.8 32.8 3134.5 11.2Q3180.2 -10.4 3241.6 -10.4ZM278.6 -10.4Q355 -10.4 411.1 26.1Q467.2 62.6 494.6 137.4L374.8 184.8Q364 151.4 341.4 130.3Q318.8 109.2 278.6 109.2Q240.8 109.2 217.2 129.1Q193.6 149 182.9 180.9Q172.2 212.8 172.2 247Q172.2 281.2 182.9 312.6Q193.6 344 217.2 364Q240.8 384 278.6 384Q318.8 384 341.4 362.8Q364 341.6 374.8 308.4L494.6 355.8Q467.2 430.6 411.1 467Q355 503.4 278.6 503.4Q217.2 503.4 171.5 481.8Q125.8 460.2 95.2 423.9Q64.6 387.6 49.6 341.6Q34.6 295.6 34.6 247Q34.6 198.2 49.6 152.2Q64.6 106.2 95.2 69.5Q125.8 32.8 171.5 11.2Q217.2 -10.4 278.6 -10.4ZM3713.8 -10.4Q3736.6 -10.4 3758.1 -6.6Q3779.6 -2.8 3801 5V110.2Q3786.6 106.2 3774.2 104.1Q3761.8 102 3751.8 102Q3718.6 102 3707.2 124.1Q3695.8 146.2 3695.8 189.6V386.2H3801V493H3695.8V676.2L3557 601.8V493H3471V386.2H3557V150.8Q3557 91 3579 55.8Q3601 20.6 3637.1 5.1Q3673.2 -10.4 3713.8 -10.4ZM790.1 110.2Q753.8 110.2 728.4 126.3Q703 142.4 689.6 173.3Q676.2 204.2 676.2 247.1Q676.2 290.8 689.6 320.8Q703 350.8 728.4 366.9Q753.8 383 790.1 383Q825.6 383 850.9 367Q876.2 351 889.2 320.9Q902.2 290.8 902.2 247.1Q902.2 204.2 889.2 173.3Q876.2 142.4 850.9 126.3Q825.6 110.2 790.1 110.2ZM2186.6 115.4Q2153.6 115.4 2129.2 131.5Q2104.8 147.6 2091.8 176.8Q2078.8 206 2078.8 246Q2078.8 286.8 2091.8 316Q2104.8 345.2 2129.2 361.3Q2153.6 377.4 2186.6 377.4Q2220.4 377.4 2244.5 361.7Q2268.6 346 2281.7 316.4Q2294.8 286.8 2294.8 246Q2294.8 206 2281.7 176.4Q2268.6 146.8 2244.5 131.1Q2220.4 115.4 2186.6 115.4ZM2802.6 200.6Q2802.5 171.5 2787.3 148.9Q2772 126.2 2746.5 113.2Q2721 100.2 2690.4 100.2Q2657.4 100.2 2637.6 114.8Q2617.8 129.4 2617.8 154Q2617.8 165.2 2622.5 174.2Q2627.2 183.2 2635.4 189.2Q2644.6 195.8 2657 198.2Q2669.4 200.6 2683.4 200.6Z",
    ],
  },
  symbol: {
    viewBox: "0 -1000 1000 1000",
    paths: ["M233.3 41.7H766.7C872.5 41.7 958.3 127.5 958.3 233.3V766.7C958.3 872.5 872.5 958.3 766.7 958.3H233.3C127.5 958.3 41.7 872.5 41.7 766.7V233.3C41.7 127.5 127.5 41.7 233.3 41.7ZM527.3 220Q460.3 220 410.5 243.5Q360.7 267.1 327.4 307.1Q294 347.1 277.7 397.2Q261.3 447.4 261.3 500.5Q261.3 553.5 277.7 603.7Q294 653.8 327.4 693.4Q360.7 732.9 410.5 756.5Q460.3 780 527.3 780Q610.5 780 671.7 740.3Q732.8 700.7 762.7 619.1L632.1 567.5Q620.3 603.7 595.7 626.8Q571.1 649.9 527.3 649.9Q486.1 649.9 460.3 628.1Q434.6 606.3 423 572Q411.3 537.8 411.3 500.5Q411.3 463.3 423 428.5Q434.6 393.7 460.3 372Q486.1 350.4 527.3 350.4Q571.1 350.4 595.7 373.4Q620.3 396.3 632.1 432.8L762.7 381.1Q732.8 299.6 671.7 259.8Q610.5 220 527.3 220Z"],
  },
  favicon: {
    viewBox: "0 -1000 1000 1000",
    tile: "M233.3 41.7H766.7C872.5 41.7 958.3 127.5 958.3 233.3V766.7C958.3 872.5 872.5 958.3 766.7 958.3H233.3C127.5 958.3 41.7 872.5 41.7 766.7V233.3C41.7 127.5 127.5 41.7 233.3 41.7Z",
    symbol: "M527.3 220Q610.5 220 671.7 259.8Q732.8 299.6 762.7 381.1L632.1 432.8Q620.3 396.3 595.7 373.4Q571.1 350.4 527.3 350.4Q486.1 350.4 460.3 372Q434.6 393.7 423 428.5Q411.3 463.3 411.3 500.5Q411.3 537.8 423 572Q434.6 606.3 460.3 628.1Q486.1 649.9 527.3 649.9Q571.1 649.9 595.7 626.8Q620.3 603.7 632.1 567.5L762.7 619.1Q732.8 700.7 671.7 740.3Q610.5 780 527.3 780Q460.3 780 410.5 756.5Q360.7 732.9 327.4 693.4Q294 653.8 277.7 603.7Q261.3 553.5 261.3 500.5Q261.3 447.4 277.7 397.2Q294 347.1 327.4 307.1Q360.7 267.1 410.5 243.5Q460.3 220 527.3 220Z",
  },
  story: "Compact puts a company’s communication back in its own hands: one workspace on the company’s own domain, with nothing wasted.",
}

export const BRANDS = { compact } as const

/** ← The one line that picks the brand entry. */
export const brand: Brand = BRANDS.compact
