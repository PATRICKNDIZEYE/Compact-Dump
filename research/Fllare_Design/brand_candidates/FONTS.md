# Fonts and licences

Every font is under the **SIL Open Font License 1.1**, which allows use in logos and commercial products. Fonts were downloaded from the Google Fonts repository (`https://github.com/google/fonts/tree/main/ofl/<family>`) to `/tmp/brand_fonts/`. The generators read them from there; set the `BRAND_FONTS` environment variable to use a different folder.

| Family | Used for | Source file | Licence |
|---|---|---|---|
| Inter Tight (The Inter Project Authors) | Wordmarks D1, D3, T1, T2, T3, C1, C2, C3 and all symbols | `ofl/intertight/InterTight[wght].ttf` | OFL 1.1 (`assets/fonts/OFL-InterTight.txt`) |
| Newsreader (Production Type) | Wordmark D2 "Signed by" | `ofl/newsreader/Newsreader[opsz,wght].ttf` | OFL 1.1 |
| Geist and Geist Mono (Vercel) | Board and mockup interface text only, not in any mark | `ofl/geist/…`, `ofl/geistmono/…` | OFL 1.1 (`assets/fonts/OFL-Geist*.txt`) |

Also downloaded for comparison but not used in any mark: Manrope, Instrument Sans, Schibsted Grotesk, Sora, IBM Plex Sans, Hanken Grotesk, Familjen Grotesk and Fraunces. All are OFL 1.1.

The exported SVG files contain outlined paths only, with no live text, so no font is needed to display them.
