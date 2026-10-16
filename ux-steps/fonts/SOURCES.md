# Bundled fonts

Both families are SIL Open Font License 1.1. Files were downloaded from the Fontsource CDN (jsDelivr) on 2026-10-01 and are the latin subset, variable builds. Fallback stacks are in design-tokens.css.

| File | Family, axes | Download URL | Licence | Specimen |
|---|---|---|---|---|
| newsreader-latin-standard-normal.woff2 | Newsreader, opsz 6 to 72, wght 200 to 800, roman (Fontsource v26) | https://cdn.jsdelivr.net/fontsource/fonts/newsreader:vf@latest/latin-standard-normal.woff2 | OFL 1.1, https://raw.githubusercontent.com/productiontype/Newsreader/master/OFL.txt | https://fonts.google.com/specimen/Newsreader |
| newsreader-latin-standard-italic.woff2 | Newsreader, opsz 6 to 72, wght 200 to 800, italic (Fontsource v26) | https://cdn.jsdelivr.net/fontsource/fonts/newsreader:vf@latest/latin-standard-italic.woff2 | OFL 1.1, same file | same |
| commissioner-latin-wght-normal.woff2 | Commissioner, wght 100 to 900 (Fontsource v24) | https://cdn.jsdelivr.net/fontsource/fonts/commissioner:vf@latest/latin-wght-normal.woff2 | OFL 1.1, https://raw.githubusercontent.com/kosbarts/Commissioner/master/OFL.txt | https://fonts.google.com/specimen/Commissioner |

Designers: Newsreader by Production Type (Google Fonts commission). Commissioner by Kostas Bartsokas.

If the latin-ext subset is ever needed (Portuguese diacritics in owner notes), add `latin-ext-standard-normal.woff2`, `latin-ext-standard-italic.woff2` and `latin-ext-wght-normal.woff2` from the same CDN paths and declare them with `unicode-range: U+0100-024F, U+1E00-1EFF`.

Re-download: `curl -sL -o <file> <url>` for each row, run from this folder.
