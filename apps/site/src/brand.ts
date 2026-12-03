// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE BRAND, IN ONE PLACE.
//
// The product name is not final. Every page, meta tag, OG image, favicon, structured-data block and legal page on
// this site reads its brand facts from this file, so a rename is a one-line change:
//
//     export const brand = BRANDS.dernby   →   export const brand = BRANDS.<other>
//
// To add a candidate, copy the `dernby` entry, paste the outlined SVG paths of its marks (from
// Fllare_Design/brand_candidates/<name>/final/svg/, which are outlines with no live text), and change the strings.
// Then run `pnpm build`: favicons and OG images are regenerated from these paths. See apps/site/README.md.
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

const dernby: Brand = {
  key: "dernby",
  name: "Dernby",
  pronounce: "DERN-bee",
  domain: "dernby.com",
  siteUrl: "https://dernby.com",
  appUrl: "https://app.dernby.com",
  email: {
    sales: "hello@dernby.com",
    support: "support@dernby.com",
    security: "security@dernby.com",
    privacy: "privacy@dernby.com",
    legal: "legal@dernby.com",
  },
  legalEntity: "[COMPANY LEGAL NAME]",
  tagline: "The independent workspace: email, calendar, contacts and files on your own domain.",
  wordmark: {
    viewBox: "102 -1490 6694 1908.1",
    paths: [
      "M619 0Q846 0 1008.2 89.5Q1170.5 179 1257.2 346.2Q1344 513.5 1344 746Q1344 978 1257.5 1144.8Q1171 1311.5 1010.2 1400.8Q849.5 1490 626 1490H102V0ZM441 685C399.6 685 366 718.6 366 760C366 801.4 399.6 835 441 835H1009C1050.4 835 1084 801.4 1084 760C1084 718.6 1050.4 685 1009 685Z",
      "M2016 -22Q2150 -22 2252.8 19Q2355.5 60 2421 134.5Q2486.5 209 2509 309L2243 333Q2226.5 288.5 2194.5 257.8Q2162.5 227 2118.2 211.5Q2074 196 2020 196Q1939.5 196 1878.5 232.2Q1817.5 268.5 1783.8 337Q1753.4 398.7 1750.3 483H2520V566Q2520 711 2479.5 817.5Q2439 924 2367.2 993.8Q2295.5 1063.5 2201.2 1097.8Q2107 1132 2000 1132Q1838 1132 1718.2 1059Q1598.5 986 1532.8 855.8Q1467 725.5 1467 553Q1467 377 1533 247.8Q1599 118.5 1722.5 48.2Q1846 -22 2016 -22ZM1751.5 667Q1756.8 726.1 1779.5 775.2Q1809 839 1865.2 876.5Q1921.5 914 2002 914Q2082.5 914 2136.8 876.8Q2191 839.5 2218.5 772.8Q2237.9 725.7 2243.6 667H1751.5Z",
      "M2637 0H2923V644Q2923 714 2954.5 767.2Q2986 820.5 3041.5 850.8Q3097 881 3167 881Q3200 881 3237.2 876.8Q3274.5 872.5 3294 866V1124Q3274.5 1128.5 3247.5 1130.8Q3220.5 1133 3198 1133Q3103.5 1133 3030 1080Q2956.5 1027 2926 926H2914V1118H2637Z",
      "M3698 650Q3698 727 3726.8 780.8Q3755.5 834.5 3806.2 863.2Q3857 892 3922.5 892Q4020 892 4075.5 831Q4131 770 4131 663V0H4417V711Q4417 843.5 4369.2 937.8Q4321.5 1032 4235.2 1082Q4149 1132 4033 1132Q3907.5 1132 3825.2 1075.8Q3743 1019.5 3705 923H3693V1118H3412V0H3698Z",
      "M5205 -19Q5335 -19 5438.5 47.8Q5542 114.5 5602 243.2Q5662 372 5662 557Q5662 746.5 5600.2 874.5Q5538.5 1002.5 5435.2 1067.2Q5332 1132 5206 1132Q5110 1132 5046.8 1099.8Q4983.5 1067.5 4945.5 1020.8Q4907.5 974 4887 931H4877V1490H4591V0H4872V178H4887Q4908 134.5 4947 89Q4986 43.5 5049.2 12.2Q5112.5 -19 5205 -19ZM5120 212Q5041 212 4985.2 255.5Q4929.5 299 4900.2 376.8Q4871 454.5 4871 558Q4871 662.5 4900 739.5Q4929 816.5 4984.5 858.8Q5040 901 5120 901Q5202.5 901 5257.5 857Q5312.5 813 5340.8 735.8Q5369 658.5 5369 558Q5369 457.5 5340.5 379.2Q5312 301 5256.8 256.5Q5201.5 212 5120 212Z",
      "M5954 -418Q6063.5 -418 6141.5 -383Q6219.5 -348 6271.8 -282.8Q6324 -217.5 6355 -128L6796 1118H6492L6246 285H6234L5990 1118H5688L6090 -28L6070 -82Q6038.5 -165.5 5982.5 -180.8Q5926.5 -196 5847.5 -174L5836 -171L5770 -389Q5800.5 -401.5 5849 -410.2Q5897.5 -419 5954 -418Z"
    ],
  },
  symbol: {
    viewBox: "0 -1000 1000 1000",
    paths: ["M464.2 208.3Q553.1 208.3 617.5 243.3Q681.9 278.2 716.7 343.6Q751.6 409 751.6 499.9Q751.6 591 716.7 656.3Q681.7 721.7 617.3 756.7Q552.9 791.7 463.9 791.7H248.4V208.3ZM416.4 473.4C396.3 473.4 380 489.7 380 509.8C380 529.9 396.3 546.2 416.4 546.2H583.9C604 546.2 620.3 529.9 620.3 509.8C620.3 489.7 604 473.4 583.9 473.4Z"],
  },
  favicon: {
    viewBox: "0 -1000 1000 1000",
    tile: "M1000 500 999.9 613.5 999.8 649.7 999.5 676.1 999 697.5 998.5 715.8 997.8 732 997 746.7 996.1 760.1 995.1 772.4 994 783.9 992.7 794.7 991.3 804.9 989.7 814.5 988.1 823.6 986.3 832.2 984.4 840.5 982.4 848.4 980.2 855.9 977.9 863.2 975.5 870.1 972.9 876.8 970.2 883.2 967.4 889.3 964.4 895.2 961.3 900.9 958 906.4 954.6 911.7 951.1 916.8 947.4 921.7 943.5 926.4 939.5 930.9 935.3 935.3 930.9 939.5 926.4 943.5 921.7 947.4 916.8 951.1 911.7 954.6 906.4 958 900.9 961.3 895.2 964.4 889.3 967.4 883.2 970.2 876.8 972.9 870.1 975.5 863.2 977.9 855.9 980.2 848.4 982.4 840.5 984.4 832.2 986.3 823.6 988.1 814.5 989.7 804.9 991.3 794.7 992.7 783.9 994 772.4 995.1 760.1 996.1 746.7 997 732 997.8 715.8 998.5 697.5 999 676.1 999.5 649.7 999.8 613.5 999.9 500 1000 386.5 999.9 350.3 999.8 323.9 999.5 302.5 999 284.2 998.5 268 997.8 253.3 997 239.9 996.1 227.6 995.1 216.1 994 205.3 992.7 195.1 991.3 185.5 989.7 176.4 988.1 167.8 986.3 159.5 984.4 151.6 982.4 144.1 980.2 136.8 977.9 129.9 975.5 123.2 972.9 116.8 970.2 110.7 967.4 104.8 964.4 99.1 961.3 93.6 958 88.3 954.6 83.2 951.1 78.3 947.4 73.6 943.5 69.1 939.5 64.7 935.3 60.5 930.9 56.5 926.4 52.6 921.7 48.9 916.8 45.4 911.7 42 906.4 38.7 900.9 35.6 895.2 32.6 889.3 29.8 883.2 27.1 876.8 24.5 870.1 22.1 863.2 19.8 855.9 17.6 848.4 15.6 840.5 13.7 832.2 11.9 823.6 10.3 814.5 8.7 804.9 7.3 794.7 6 783.9 4.9 772.4 3.9 760.1 3 746.7 2.2 732 1.5 715.8 1 697.5 0.5 676.1 0.2 649.7 0.1 613.5 0 500 0.1 386.5 0.2 350.3 0.5 323.9 1 302.5 1.5 284.2 2.2 268 3 253.3 3.9 239.9 4.9 227.6 6 216.1 7.3 205.3 8.7 195.1 10.3 185.5 11.9 176.4 13.7 167.8 15.6 159.5 17.6 151.6 19.8 144.1 22.1 136.8 24.5 129.9 27.1 123.2 29.8 116.8 32.6 110.7 35.6 104.8 38.7 99.1 42 93.6 45.4 88.3 48.9 83.2 52.6 78.3 56.5 73.6 60.5 69.1 64.7 64.7 69.1 60.5 73.6 56.5 78.3 52.6 83.2 48.9 88.3 45.4 93.6 42 99.1 38.7 104.8 35.6 110.7 32.6 116.8 29.8 123.2 27.1 129.9 24.5 136.8 22.1 144.1 19.8 151.6 17.6 159.5 15.6 167.8 13.7 176.4 11.9 185.5 10.3 195.1 8.7 205.3 7.3 216.1 6 227.6 4.9 239.9 3.9 253.3 3 268 2.2 284.2 1.5 302.5 1 323.9 0.5 350.3 0.2 386.5 0.1 500 0 613.5 0.1 649.7 0.2 676.1 0.5 697.5 1 715.8 1.5 732 2.2 746.7 3 760.1 3.9 772.4 4.9 783.9 6 794.7 7.3 804.9 8.7 814.5 10.3 823.6 11.9 832.2 13.7 840.5 15.6 848.4 17.6 855.9 19.8 863.2 22.1 870.1 24.5 876.8 27.1 883.2 29.8 889.3 32.6 895.2 35.6 900.9 38.7 906.4 42 911.7 45.4 916.8 48.9 921.7 52.6 926.4 56.5 930.9 60.5 935.3 64.7 939.5 69.1 943.5 73.6 947.4 78.3 951.1 83.2 954.6 88.3 958 93.6 961.3 99.1 964.4 104.8 967.4 110.7 970.2 116.8 972.9 123.2 975.5 129.9 977.9 136.8 980.2 144.1 982.4 151.6 984.4 159.5 986.3 167.8 988.1 176.4 989.7 185.5 991.3 195.1 992.7 205.3 994 216.1 995.1 227.6 996.1 239.9 997 253.3 997.8 268 998.5 284.2 999 302.5 999.5 323.9 999.8 350.3 999.9 386.5Z",
    symbol: "M459.1 166.7Q560.7 166.7 634.3 206.6Q707.9 246.5 747.7 321.3Q787.5 396 787.5 499.9Q787.5 604 747.6 678.7Q707.7 753.3 634.1 793.3Q560.5 833.3 458.7 833.3H212.5V166.7ZM440.7 444.1C403.6 444.1 373.6 474.1 373.6 511.2C373.6 548.3 403.6 578.3 440.7 578.3H559.7C596.8 578.3 626.8 548.3 626.8 511.2C626.8 474.1 596.8 444.1 559.7 444.1Z",
  },
  slot: { x: 380, y: -546.2, w: 240.3, h: 72.8 },
  story: "The D is a front door with one letterbox slot cut through it: mail enters the name the way it enters a house.",
}

export const BRANDS = { dernby } as const

/** ← The one line to change when the name is decided. */
export const brand: Brand = BRANDS.dernby
