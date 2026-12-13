[← Markets Index](../index.md) · [← Research Root](../../README.md)

# Pan-European Market Research Master Index (32 Countries, 251 Regions)

**Research Date:** December 2026 (figures retain original reference years across 2021–2026) · **Coverage:** 32 sovereign European countries (EU-27 + EFTA-4 + United Kingdom), 251 regional dossiers, 100% of the app's 27 enabled locales (`packages/i18n/locales.json`).

## Scope & Methodology

This study evaluates every major NUTS-2 / statistical region across all **32 sovereign European countries** covered by the application's **27 enabled locales** — **EU-27**, **EFTA-4** (Switzerland, Norway, Iceland, Liechtenstein), and the **United Kingdom** — producing **251 regional dossiers** backed by 32 national statistical baselines.

### Composite Score Formulas (out of 100)

Every regional dossier is scored on eight 1–5 integer criteria (`F, L, R, C, X, E, S, P`), which deterministically compute four strategic `/100` composites:

- **Owner-Managed Baseline (`markets.md` rubric):** `owner_score_100 = round((25*F + 20*L + 15*R + 15*C + 10*X + 15*E) / 5)`
- **First-Cluster Beachhead Fit:** `beachhead_score_100 = round((25*F + 20*L + 15*P + 15*E + 15*R + 10*X) / 5)`
- **Multi-Year Scale Ceiling:** `scale_score_100 = round((25*S + 20*F + 20*R + 15*C + 10*L + 10*X) / 5)`
- **Foreman / Crew SaaS Fit:** `foreman_saas_100 = round((35*C + 25*R + 20*S + 10*E + 10*L) / 5)`

### 1–5 Criterion Anchor Summary

| Code | Criterion | `5` (Highest) | `3` (Moderate / Mid) | `1` (Lowest) |
|---|---|---|---|---|
| **F** | International property demand | Verified exceptional foreign/non-resident concentration & material volume (e.g., Alicante 43.8%, Málaga 32.4%, Balearics 32.6%, Tenerife 33.1%, Algarve, Paphos/Limassol) | Localized international pocket (5–15% share or small island/resort volume: Madeira, Porto/Norte, Apulia, Tyrol, Zeeland, Prague, Burgas) | Negligible international residential demand |
| **L** | Owner ↔ local-trade language mismatch | Low English (<30%, Eurobarometer 540: Spain 26%, France 25%, Italy 28%, Portugal 29%, Poland 22%, Hungary, Bulgaria, Romania, Slovakia) with non-local-speaking owners | Moderate English (38–55%: Germany 42%, Belgium 49%, Switzerland, Slovenia, Baltics urban, Luxembourg) | Native or near-native English (UK, Ireland 93%, Netherlands 86%) — translation is not the primary client wedge |
| **R** | Residential renovation / repair base | Huge, high-value active renovation market (Île-de-France, PACA, Bavaria, NRW, Baden-Württemberg, London, South East UK, Lombardy, Zurich, Lake Geneva, North/South Holland) | Solid medium/mixed base or strong growth on small stock (Madeira, Cyprus, Malta, Istria, Crete) | Very small or depressed renovation base |
| **C** | Crew / migrant-workforce coordination need | Very high migrant/posted construction share (>30–50%) + multi-language crews + acute shortages (DE hubs, AT, CH, LU, BE, NL Randstad, London/SE UK, CY, MT, IS, NO Oslo/Vestlandet, Stockholm) | Moderate migrant workforce or shared-language migrant crews (e.g., Brazilian crews in PT; moderate inflows in GR, SI, SK, HU, RO urban, Baltics) | Homogeneous local workforce |
| **X** | Adjacent tourism, STR & wellness demand | Premier tourism/STR/wellness intensity (>25M annual nights OR >80k nights/1,000 residents OR top year-round leisure hub) | Moderate tourism or solid urban wellness/coaching demand (3–8M nights) | Minimal adjacent visitor demand |
| **E** | Entry & delivery practicality *(higher = easier)* | Rare: exceptionally compact year-round mainland hub with very light licensing friction | Workable mainland region with moderate licensing or seasonality (Andalusia, Algarve, Lisbon, Catalonia, NL, DK, SE, PL, CZ, RO, BG, SK, BE) | Severe structural barriers (extreme multi-island dispersion, tiny labour pool, or remote Arctic sparsity) |
| **S** | Absolute scale & multi-year ceiling | Massive regional/metro market (>3M pop OR >20,000+ foreign/high-value sales/yr) | Medium regional market (500k–1.5M pop) | Micro market (<200k pop: Liechtenstein, Gozo, Åland, Ceuta/Melilla, Aosta Valley, Molise, Burgenland) |
| **P** | First-cluster beachhead compactness | Tight 20–40 km drivable coastal/metro cluster with high target density AND year-round/long-season demand | Serviceable regional cluster with moderate geographic spread or seasonality | Very sparse or remote territory |

### Critical Methodological Guardrails

- **Cross-Country Definition-Comparability Warning:** National registries do **not** measure the same universe — raw foreign-buyer percentages and migrant-labour ratios must **never** be blended into a single naive ranking without reading each country's definition:
  - *Property demand:* Spain's Registradores measures **buyer citizenship** (including resident foreigners); Portugal's INE measures **buyer tax domicile** (including Portuguese emigrants abroad and excluding tax-resident foreigners); UK HMRC tracks **2% non-resident SDLT surcharge filings** (<183 days in England & NI only, excluding Scotland/Wales); Cyprus DLS reports **deposited sale contracts** (not title transfers); Greece's Bank of Greece reports **real-estate FDI capital flows** (not dwelling-count shares); Italy has no official national completed-purchase buyer-nationality series (portal enquiries are not deeds); Denmark, Switzerland (*Lex Koller*), Austria (*Grundverkehrsgesetz*), Poland (MSWiA permits), and Åland (*hembygdsrätt*) impose statutory acquisition restrictions on non-residents.
  - *Second-home stock:* France's INSEE isolates *résidences secondaires et logements occasionnels*; Spain's INE infers occasional dwellings via electricity meters; Malta's census merges secondary, seasonal, and vacant units into one bucket.
  - *Migrant construction labour:* Foreign-born (birthplace), foreign-national (citizenship), migration background (1st+2nd gen), PD A1 posting episodes, and third-country work permits are distinct statistical concepts and cannot be compared 1-to-1.
- **Microstates Scope Note:** **Andorra, Monaco, and San Marino** (as well as Vatican City) fall outside the 32-country EU-27 + EFTA-4 + UK sovereign scope tied to `packages/i18n/locales.json` and are intentionally excluded from the 251-region matrix (**Liechtenstein** is included as an EFTA-4 member). Because Andorra, Monaco, and San Marino share `es`, `fr`, and `it` locales with adjacent markets, they can be assessed as standalone high-net-worth micro-pockets if local operator demand arises.
- **Ground-Truth Validation Caveat:** No official pan-European statistic directly measures *"foreign property owners unable to hire trusted local trades"* or the exact probability that a homeowner, foreman, and site crew share no common language. All scores are structured comparative proxies anchored to official statistics, with every unverified regional sub-series explicitly tagged `[unverified]` and scored conservatively (never inflated to 5 or zeroed out). **Final first-cluster selection must always be validated by direct ground-truth contractor and operator discovery.**

## App-Locale Coverage Matrix (All 27 Enabled Locales)

Maps every enabled locale in [`packages/i18n/locales.json`](../../../packages/i18n/locales.json) to its European country research folders:

| Locale Tag | Autonym | Flag | Countries Covered | Regional Dossiers |
|---|---|---|---|---:|
| `en` | English | `GB` | [Cyprus](cyprus/index.md), [Malta](malta/index.md), [United Kingdom](united-kingdom/index.md), [Ireland](ireland/index.md) | 23 |
| `bg` | Български | `BG` | [Bulgaria](bulgaria/index.md) | 6 |
| `cs` | Čeština | `CZ` | [Czechia](czechia/index.md) | 8 |
| `da` | Dansk | `DK` | [Denmark](denmark/index.md) | 5 |
| `de` | Deutsch | `DE` | [Germany](germany/index.md), [Austria](austria/index.md), [Liechtenstein](liechtenstein/index.md), [Belgium](belgium/index.md), [Luxembourg](luxembourg/index.md) | 34 |
| `de-CH` | Deutsch (Schweiz) | `CH` | [Switzerland](switzerland/index.md), [Liechtenstein](liechtenstein/index.md) | 9 |
| `et` | Eesti | `EE` | [Estonia](estonia/index.md) | 5 |
| `el` | Ελληνικά | `GR` | [Greece](greece/index.md), [Cyprus](cyprus/index.md) | 18 |
| `es` | Español | `ES` | [Spain](spain/index.md) | 18 |
| `fr` | Français | `FR` | [France](france/index.md), [Switzerland](switzerland/index.md), [Belgium](belgium/index.md), [Luxembourg](luxembourg/index.md) | 27 |
| `ga` | Gaeilge | `IE` | [Ireland](ireland/index.md) | 4 |
| `hr` | Hrvatski | `HR` | [Croatia](croatia/index.md) | 5 |
| `is` | Íslenska | `IS` | [Iceland](iceland/index.md) | 4 |
| `it` | Italiano | `IT` | [Italy](italy/index.md), [Switzerland](switzerland/index.md) | 27 |
| `lv` | Latviešu | `LV` | [Latvia](latvia/index.md) | 5 |
| `lt` | Lietuvių | `LT` | [Lithuania](lithuania/index.md) | 4 |
| `hu` | Magyar | `HU` | [Hungary](hungary/index.md) | 8 |
| `mt` | Malti | `MT` | [Malta](malta/index.md) | 2 |
| `nl` | Nederlands | `NL` | [Belgium](belgium/index.md), [Netherlands](netherlands/index.md) | 15 |
| `nb` | Norsk | `NO` | [Norway](norway/index.md) | 7 |
| `pl` | Polski | `PL` | [Poland](poland/index.md) | 16 |
| `pt-PT` | Português | `PT` | [Portugal](portugal/index.md) | 9 |
| `ro` | Română | `RO` | [Romania](romania/index.md) | 8 |
| `sk` | Slovenčina | `SK` | [Slovakia](slovakia/index.md) | 4 |
| `sl` | Slovenščina | `SI` | [Slovenia](slovenia/index.md) | 4 |
| `fi` | Suomi | `FI` | [Finland](finland/index.md) | 5 |
| `sv` | Svenska | `SE` | [Sweden](sweden/index.md), [Finland](finland/index.md) | 13 |

## 32-Country Directory

Sorted by **Best Owner /100** descending (tie-broken by **Best Beachhead /100**, **Best Scale /100**, **Best Foreman /100**, then country name). Click any country for its national baseline synthesis and full regional scorecard.

| Country | ISO2 | Bloc | App Locales | Regions | Top Region (Owner) | Best Owner | Best Beachhead | Best Scale | Best Foreman | English Summary |
|---|---|---|---|---:|---|---:|---:|---:|---:|---|
| [Spain](spain/index.md) | `ES` | EU-27 | `es` | 18 | [Valencian Community](spain/valencian-community.md) | **91** | 94 | 93 | 86 | 26% (EB 540; L=3–5) |
| [Portugal](portugal/index.md) | `PT` | EU-27 | `pt-PT` | 9 | [Algarve](portugal/algarve.md) | **83** | 89 | 80 | 78 | 29% (EB 540; L=4–5) |
| [France](france/index.md) | `FR` | EU-27 | `fr` | 13 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | **83** | 86 | 94 | 92 | 25% (EB 540; L=4–5) |
| [Italy](italy/index.md) | `IT` | EU-27 | `it` | 20 | [Lombardy](italy/lombardy.md) | **83** | 83 | 93 | 87 | 28% (EB 540; L=4–5) |
| [Poland](poland/index.md) | `PL` | EU-27 | `pl` | 16 | [Masovian (Mazowieckie)](poland/masovian.md) | **76** | 76 | 83 | 84 | 22% (EB 540; L=5) |
| [Croatia](croatia/index.md) | `HR` | EU-27 | `hr` | 5 | [Istria and Kvarner](croatia/istria-and-kvarner.md) | **76** | 76 | 73 | 74 | 34% (EB 540; L=4) |
| [United Kingdom](united-kingdom/index.md) | `GB` | UK (Non-EU) | `en` | 12 | [London](united-kingdom/london.md) | **76** | 73 | 88 | 90 | Native English (L=1) |
| [Switzerland](switzerland/index.md) | `CH` | EFTA-4 | `de-CH`, `fr`, `it` | 7 | [Lake Geneva Region](switzerland/lake-geneva-region.md) | **76** | 70 | 85 | 86 | Non-EU (no EB 540 `[unverified]`; L=3) |
| [Greece](greece/index.md) | `GR` | EU-27 | `el` | 13 | [Attica](greece/attica.md) | **74** | 77 | 82 | 75 | 35% (EB 540; L=4) |
| [Belgium](belgium/index.md) | `BE` | EU-27 | `nl`, `fr`, `de` | 3 | [Brussels-Capital Region](belgium/brussels-capital.md) | **74** | 74 | 84 | 87 | 49% (EB 540; L=3) |
| [Romania](romania/index.md) | `RO` | EU-27 | `ro` | 8 | [Bucharest-Ilfov](romania/bucharest-ilfov.md) | **74** | 74 | 76 | 80 | 16% (EB 540; L=5) |
| [Cyprus](cyprus/index.md) | `CY` | EU-27 | `el`, `en` | 5 | [Limassol District](cyprus/limassol.md) | **74** | 74 | 73 | 71 | 67% rubric / 55% daily (EB 540; L=2) |
| [Luxembourg](luxembourg/index.md) | `LU` | EU-27 | `fr`, `de` | 4 | [Luxembourg City and Center](luxembourg/luxembourg-city-and-center.md) | **74** | 74 | 69 | 75 | 60% (EB 540; L=3) |
| [Hungary](hungary/index.md) | `HU` | EU-27 | `hu` | 8 | [Budapest](hungary/budapest.md) | **73** | 76 | 75 | 73 | 19% (EB 540; L=5) |
| [Germany](germany/index.md) | `DE` | EU-27 | `de` | 16 | [Berlin](germany/berlin.md) | **73** | 73 | 86 | 90 | 42% (EB 540; L=3) |
| [Czechia](czechia/index.md) | `CZ` | EU-27 | `cs` | 8 | [Prague](czechia/prague.md) | **72** | 72 | 76 | 78 | 32% (EB 540; L=4) |
| [Austria](austria/index.md) | `AT` | EU-27 | `de` | 9 | [Vienna](austria/vienna.md) | **72** | 69 | 79 | 83 | 38% (EB 540; L=4) |
| [Sweden](sweden/index.md) | `SE` | EU-27 | `sv` | 8 | [West Sweden (Västsverige)](sweden/west-sweden.md) | **69** | 66 | 76 | 81 | 76% (EB 540; L=2) |
| [Bulgaria](bulgaria/index.md) | `BG` | EU-27 | `bg` | 6 | [South-West (Yugozapaden)](bulgaria/south-west.md) | **68** | 70 | 69 | 68 | 24% (EB 540; L=5) |
| [Netherlands](netherlands/index.md) | `NL` | EU-27 | `nl` | 12 | [North Holland](netherlands/north-holland.md) | **66** | 66 | 82 | 88 | 86% (EB 540; L=1) |
| [Lithuania](lithuania/index.md) | `LT` | EU-27 | `lt` | 4 | [Vilnius Region](lithuania/vilnius-region.md) | **66** | 66 | 67 | 72 | 31% (EB 540; L=3–4) |
| [Norway](norway/index.md) | `NO` | EFTA-4 | `nb` | 7 | [Oslo and Akershus](norway/oslo-and-akershus.md) | **65** | 62 | 73 | 81 | High Nordic tier, non-EU (L=2) |
| [Denmark](denmark/index.md) | `DK` | EU-27 | `da` | 5 | [Capital Region (Region Hovedstaden)](denmark/capital-region.md) | **64** | 64 | 72 | 74 | 73% (EB 540; L=2) |
| [Slovakia](slovakia/index.md) | `SK` | EU-27 | `sk` | 4 | [Bratislava Region](slovakia/bratislava.md) | **63** | 66 | 60 | 64 | 30% (EB 540; L=5) |
| [Estonia](estonia/index.md) | `EE` | EU-27 | `et` | 5 | [Northern Estonia (Harju / Tallinn)](estonia/northern-estonia.md) | **63** | 66 | 60 | 62 | 44% (EB 540; L=3–4) |
| [Finland](finland/index.md) | `FI` | EU-27 | `fi`, `sv` | 5 | [Helsinki-Uusimaa](finland/helsinki-uusimaa.md) | **61** | 61 | 68 | 69 | 53% (EB 540; L=2) |
| [Malta](malta/index.md) | `MT` | EU-27 | `mt`, `en` | 2 | [Malta Island](malta/malta-island.md) | **61** | 61 | 66 | 70 | 79% / Official English (L=2) |
| [Slovenia](slovenia/index.md) | `SI` | EU-27 | `sl` | 4 | [Littoral and Karst (Primorska)](slovenia/littoral-and-karst.md) | **60** | 63 | 60 | 65 | 45% (EB 540; L=3) |
| [Latvia](latvia/index.md) | `LV` | EU-27 | `lv` | 5 | [Riga and Pierīga](latvia/riga-and-pieriga.md) | **60** | 63 | 60 | 60 | 32% (EB 540; L=3–4) |
| [Ireland](ireland/index.md) | `IE` | EU-27 | `en`, `ga` | 4 | [Dublin](ireland/dublin.md) | **60** | 60 | 70 | 72 | 93% / Native English (EB 540; L=1) |
| [Iceland](iceland/index.md) | `IS` | EFTA-4 | `is` | 4 | [Capital Region (Höfuðborgarsvæðið)](iceland/capital-region.md) | **56** | 53 | 57 | 66 | High Nordic tier, non-EU (L=2) |
| [Liechtenstein](liechtenstein/index.md) | `LI` | EFTA-4 | `de`, `de-CH` | 2 | [Oberland (Upper Country)](liechtenstein/oberland.md) | **56** | 53 | 50 | 64 | Non-EU (no EB 540 `[unverified]`; L=3) |

## Pan-European Top-25 Rankings

### Top 25 — Owner-Managed Baseline (`markets.md` Rubric)

Formula: `round((25*F + 20*L + 15*R + 15*C + 10*X + 15*E) / 5)`

| Rank | Region | Country | NUTS | F | L | R | C | X | E | S | P | Owner /100 | Beachhead /100 | Scale /100 | Foreman /100 | Seasonality | Primary Fit |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | [Valencian Community](spain/valencian-community.md) | [Spain](spain/index.md) | `ES52` | 5 | 5 | 4 | 4 | 5 | 4 | 5 | 5 | **91** | 94 | 93 | 86 | `moderate` | `owner-managed-beachhead` |
| 2 | [Andalusia](spain/andalusia.md) | [Spain](spain/index.md) | `ES61` | 5 | 5 | 4 | 4 | 5 | 3 | 5 | 5 | **88** | 91 | 93 | 84 | `moderate` | `owner-managed-beachhead` |
| 3 | [Balearic Islands](spain/balearic-islands.md) | [Spain](spain/index.md) | `ES53` | 5 | 5 | 4 | 4 | 5 | 2 | 3 | 5 | **85** | 88 | 83 | 74 | `summer-peak` | `owner-managed-niche` |
| 4 | [Algarve](portugal/algarve.md) | [Portugal](portugal/index.md) | `PT15` | 5 | 5 | 4 | 3 | 4 | 3 | 3 | 5 | **83** | 89 | 78 | 69 | `moderate` | `owner-managed-beachhead` |
| 5 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | [France](france/index.md) | `FRL0` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 5 | **83** | 86 | 93 | 87 | `summer-peak` | `owner-managed-beachhead` |
| 6 | [Lombardy](italy/lombardy.md) | [Italy](italy/index.md) | `ITC4` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 4 | **83** | 83 | 93 | 87 | `year-round` | `foreman-saas` |
| 7 | [Canary Islands](spain/canary-islands.md) | [Spain](spain/index.md) | `ES70` | 5 | 5 | 4 | 3 | 5 | 2 | 4 | 5 | **82** | 88 | 85 | 71 | `year-round` | `owner-managed-beachhead` |
| 8 | [Île-de-France](france/ile-de-france.md) | [France](france/index.md) | `FR10` | 4 | 4 | 5 | 5 | 5 | 2 | 5 | 4 | **82** | 79 | 94 | 92 | `year-round` | `foreman-saas` |
| 9 | [Veneto](italy/veneto.md) | [Italy](italy/index.md) | `ITH3` | 4 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | **80** | 80 | 89 | 82 | `moderate` | `foreman-saas` |
| 10 | [Tuscany](italy/tuscany.md) | [Italy](italy/index.md) | `ITI1` | 4 | 5 | 4 | 4 | 5 | 2 | 4 | 3 | **80** | 77 | 84 | 78 | `moderate` | `owner-managed-niche` |
| 11 | [Catalonia](spain/catalonia.md) | [Spain](spain/index.md) | `ES51` | 4 | 4 | 4 | 4 | 5 | 3 | 5 | 4 | **79** | 79 | 87 | 82 | `moderate` | `foreman-saas` |
| 12 | [Grande Lisboa](portugal/grande-lisboa.md) | [Portugal](portugal/index.md) | `PT1A` | 4 | 4 | 4 | 4 | 4 | 3 | 4 | 5 | **77** | 80 | 80 | 78 | `year-round` | `owner-managed-beachhead` |
| 13 | [Region of Murcia](spain/murcia.md) | [Spain](spain/index.md) | `ES62` | 4 | 5 | 3 | 3 | 3 | 4 | 3 | 4 | **76** | 79 | 68 | 66 | `moderate` | `owner-managed-beachhead` |
| 14 | [Masovian (Mazowieckie)](poland/masovian.md) | [Poland](poland/index.md) | `PL91/PL92` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 4 | **76** | 76 | 83 | 84 | `year-round` | `owner-managed-beachhead` |
| 15 | [Istria and Kvarner](croatia/istria-and-kvarner.md) | [Croatia](croatia/index.md) | `HR03-N` | 4 | 4 | 3 | 4 | 5 | 3 | 2 | 4 | **76** | 76 | 68 | 65 | `summer-peak` | `owner-managed-beachhead` |
| 16 | [London](united-kingdom/london.md) | [United Kingdom](united-kingdom/index.md) | `TLI` | 4 | 1 | 5 | 5 | 5 | 4 | 5 | 4 | **76** | 73 | 88 | 90 | `year-round` | `foreman-saas` |
| 17 | [Lesser Poland (Małopolskie)](poland/lesser-poland.md) | [Poland](poland/index.md) | `PL21` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 3 | **76** | 73 | 83 | 84 | `winter-summer-dual` | `owner-managed-beachhead` |
| 18 | [Lake Geneva Region](switzerland/lake-geneva-region.md) | [Switzerland](switzerland/index.md) | `CH01` | 4 | 3 | 5 | 5 | 4 | 2 | 4 | 3 | **76** | 70 | 85 | 86 | `winter-summer-dual` | `foreman-saas` |
| 19 | [Dalmatia](croatia/dalmatia.md) | [Croatia](croatia/index.md) | `HR03-S` | 4 | 4 | 3 | 4 | 5 | 3 | 3 | 2 | **76** | 70 | 73 | 69 | `summer-peak` | `owner-managed-niche` |
| 20 | [Lazio](italy/lazio.md) | [Italy](italy/index.md) | `ITI4` | 3 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | **75** | 75 | 85 | 82 | `year-round` | `foreman-saas` |
| 21 | [Attica](greece/attica.md) | [Greece](greece/index.md) | `EL30` | 4 | 4 | 4 | 3 | 4 | 3 | 5 | 4 | **74** | 77 | 82 | 75 | `year-round` | `owner-managed-beachhead` |
| 22 | [Bucharest-Ilfov](romania/bucharest-ilfov.md) | [Romania](romania/index.md) | `RO32` | 3 | 5 | 4 | 4 | 3 | 3 | 4 | 4 | **74** | 74 | 76 | 80 | `year-round` | `foreman-saas` |
| 23 | [Brussels-Capital Region](belgium/brussels-capital.md) | [Belgium](belgium/index.md) | `BE10` | 4 | 3 | 4 | 5 | 3 | 3 | 3 | 5 | **74** | 74 | 74 | 79 | `year-round` | `owner-managed-beachhead` |
| 24 | [Limassol District](cyprus/limassol.md) | [Cyprus](cyprus/index.md) | `CY00-LMS` | 5 | 2 | 4 | 5 | 4 | 2 | 2 | 5 | **74** | 74 | 73 | 71 | `year-round` | `owner-managed-niche` |
| 25 | [Luxembourg City and Center](luxembourg/luxembourg-city-and-center.md) | [Luxembourg](luxembourg/index.md) | `LU00-C` | 4 | 3 | 4 | 5 | 3 | 3 | 2 | 5 | **74** | 74 | 69 | 75 | `year-round` | `owner-managed-beachhead` |

### Top 25 — First-Cluster Beachhead Fit

Formula: `round((25*F + 20*L + 15*P + 15*E + 15*R + 10*X) / 5)`

| Rank | Region | Country | NUTS | F | L | R | C | X | E | S | P | Owner /100 | Beachhead /100 | Scale /100 | Foreman /100 | Seasonality | Primary Fit |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | [Valencian Community](spain/valencian-community.md) | [Spain](spain/index.md) | `ES52` | 5 | 5 | 4 | 4 | 5 | 4 | 5 | 5 | 91 | **94** | 93 | 86 | `moderate` | `owner-managed-beachhead` |
| 2 | [Andalusia](spain/andalusia.md) | [Spain](spain/index.md) | `ES61` | 5 | 5 | 4 | 4 | 5 | 3 | 5 | 5 | 88 | **91** | 93 | 84 | `moderate` | `owner-managed-beachhead` |
| 3 | [Algarve](portugal/algarve.md) | [Portugal](portugal/index.md) | `PT15` | 5 | 5 | 4 | 3 | 4 | 3 | 3 | 5 | 83 | **89** | 78 | 69 | `moderate` | `owner-managed-beachhead` |
| 4 | [Balearic Islands](spain/balearic-islands.md) | [Spain](spain/index.md) | `ES53` | 5 | 5 | 4 | 4 | 5 | 2 | 3 | 5 | 85 | **88** | 83 | 74 | `summer-peak` | `owner-managed-niche` |
| 5 | [Canary Islands](spain/canary-islands.md) | [Spain](spain/index.md) | `ES70` | 5 | 5 | 4 | 3 | 5 | 2 | 4 | 5 | 82 | **88** | 85 | 71 | `year-round` | `owner-managed-beachhead` |
| 6 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | [France](france/index.md) | `FRL0` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 5 | 83 | **86** | 93 | 87 | `summer-peak` | `owner-managed-beachhead` |
| 7 | [Lombardy](italy/lombardy.md) | [Italy](italy/index.md) | `ITC4` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 4 | 83 | **83** | 93 | 87 | `year-round` | `foreman-saas` |
| 8 | [Veneto](italy/veneto.md) | [Italy](italy/index.md) | `ITH3` | 4 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 80 | **80** | 89 | 82 | `moderate` | `foreman-saas` |
| 9 | [Grande Lisboa](portugal/grande-lisboa.md) | [Portugal](portugal/index.md) | `PT1A` | 4 | 4 | 4 | 4 | 4 | 3 | 4 | 5 | 77 | **80** | 80 | 78 | `year-round` | `owner-managed-beachhead` |
| 10 | [Île-de-France](france/ile-de-france.md) | [France](france/index.md) | `FR10` | 4 | 4 | 5 | 5 | 5 | 2 | 5 | 4 | 82 | **79** | 94 | 92 | `year-round` | `foreman-saas` |
| 11 | [Catalonia](spain/catalonia.md) | [Spain](spain/index.md) | `ES51` | 4 | 4 | 4 | 4 | 5 | 3 | 5 | 4 | 79 | **79** | 87 | 82 | `moderate` | `foreman-saas` |
| 12 | [Region of Murcia](spain/murcia.md) | [Spain](spain/index.md) | `ES62` | 4 | 5 | 3 | 3 | 3 | 4 | 3 | 4 | 76 | **79** | 68 | 66 | `moderate` | `owner-managed-beachhead` |
| 13 | [Tuscany](italy/tuscany.md) | [Italy](italy/index.md) | `ITI1` | 4 | 5 | 4 | 4 | 5 | 2 | 4 | 3 | 80 | **77** | 84 | 78 | `moderate` | `owner-managed-niche` |
| 14 | [Attica](greece/attica.md) | [Greece](greece/index.md) | `EL30` | 4 | 4 | 4 | 3 | 4 | 3 | 5 | 4 | 74 | **77** | 82 | 75 | `year-round` | `owner-managed-beachhead` |
| 15 | [Masovian (Mazowieckie)](poland/masovian.md) | [Poland](poland/index.md) | `PL91/PL92` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 4 | 76 | **76** | 83 | 84 | `year-round` | `owner-managed-beachhead` |
| 16 | [Istria and Kvarner](croatia/istria-and-kvarner.md) | [Croatia](croatia/index.md) | `HR03-N` | 4 | 4 | 3 | 4 | 5 | 3 | 2 | 4 | 76 | **76** | 68 | 65 | `summer-peak` | `owner-managed-beachhead` |
| 17 | [Budapest](hungary/budapest.md) | [Hungary](hungary/index.md) | `HU11` | 3 | 5 | 4 | 3 | 4 | 3 | 4 | 4 | 73 | **76** | 75 | 73 | `year-round` | `owner-managed-beachhead` |
| 18 | [Lazio](italy/lazio.md) | [Italy](italy/index.md) | `ITI4` | 3 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 75 | **75** | 85 | 82 | `year-round` | `foreman-saas` |
| 19 | [Bucharest-Ilfov](romania/bucharest-ilfov.md) | [Romania](romania/index.md) | `RO32` | 3 | 5 | 4 | 4 | 3 | 3 | 4 | 4 | 74 | **74** | 76 | 80 | `year-round` | `foreman-saas` |
| 20 | [Brussels-Capital Region](belgium/brussels-capital.md) | [Belgium](belgium/index.md) | `BE10` | 4 | 3 | 4 | 5 | 3 | 3 | 3 | 5 | 74 | **74** | 74 | 79 | `year-round` | `owner-managed-beachhead` |
| 21 | [Limassol District](cyprus/limassol.md) | [Cyprus](cyprus/index.md) | `CY00-LMS` | 5 | 2 | 4 | 5 | 4 | 2 | 2 | 5 | 74 | **74** | 73 | 71 | `year-round` | `owner-managed-niche` |
| 22 | [Luxembourg City and Center](luxembourg/luxembourg-city-and-center.md) | [Luxembourg](luxembourg/index.md) | `LU00-C` | 4 | 3 | 4 | 5 | 3 | 3 | 2 | 5 | 74 | **74** | 69 | 75 | `year-round` | `owner-managed-beachhead` |
| 23 | [London](united-kingdom/london.md) | [United Kingdom](united-kingdom/index.md) | `TLI` | 4 | 1 | 5 | 5 | 5 | 4 | 5 | 4 | 76 | **73** | 88 | 90 | `year-round` | `foreman-saas` |
| 24 | [Lesser Poland (Małopolskie)](poland/lesser-poland.md) | [Poland](poland/index.md) | `PL21` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 3 | 76 | **73** | 83 | 84 | `winter-summer-dual` | `owner-managed-beachhead` |
| 25 | [Berlin](germany/berlin.md) | [Germany](germany/index.md) | `DE30` | 4 | 3 | 4 | 5 | 4 | 2 | 5 | 5 | 73 | **73** | 86 | 85 | `year-round` | `foreman-saas` |

### Top 25 — Multi-Year Scale Ceiling

Formula: `round((25*S + 20*F + 20*R + 15*C + 10*L + 10*X) / 5)`

| Rank | Region | Country | NUTS | F | L | R | C | X | E | S | P | Owner /100 | Beachhead /100 | Scale /100 | Foreman /100 | Seasonality | Primary Fit |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | [Île-de-France](france/ile-de-france.md) | [France](france/index.md) | `FR10` | 4 | 4 | 5 | 5 | 5 | 2 | 5 | 4 | 82 | 79 | **94** | 92 | `year-round` | `foreman-saas` |
| 2 | [Valencian Community](spain/valencian-community.md) | [Spain](spain/index.md) | `ES52` | 5 | 5 | 4 | 4 | 5 | 4 | 5 | 5 | 91 | 94 | **93** | 86 | `moderate` | `owner-managed-beachhead` |
| 3 | [Andalusia](spain/andalusia.md) | [Spain](spain/index.md) | `ES61` | 5 | 5 | 4 | 4 | 5 | 3 | 5 | 5 | 88 | 91 | **93** | 84 | `moderate` | `owner-managed-beachhead` |
| 4 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | [France](france/index.md) | `FRL0` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 5 | 83 | 86 | **93** | 87 | `summer-peak` | `owner-managed-beachhead` |
| 5 | [Lombardy](italy/lombardy.md) | [Italy](italy/index.md) | `ITC4` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 4 | 83 | 83 | **93** | 87 | `year-round` | `foreman-saas` |
| 6 | [Veneto](italy/veneto.md) | [Italy](italy/index.md) | `ITH3` | 4 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 80 | 80 | **89** | 82 | `moderate` | `foreman-saas` |
| 7 | [London](united-kingdom/london.md) | [United Kingdom](united-kingdom/index.md) | `TLI` | 4 | 1 | 5 | 5 | 5 | 4 | 5 | 4 | 76 | 73 | **88** | 90 | `year-round` | `foreman-saas` |
| 8 | [Catalonia](spain/catalonia.md) | [Spain](spain/index.md) | `ES51` | 4 | 4 | 4 | 4 | 5 | 3 | 5 | 4 | 79 | 79 | **87** | 82 | `moderate` | `foreman-saas` |
| 9 | [Berlin](germany/berlin.md) | [Germany](germany/index.md) | `DE30` | 4 | 3 | 4 | 5 | 4 | 2 | 5 | 5 | 73 | 73 | **86** | 85 | `year-round` | `foreman-saas` |
| 10 | [Baden-Württemberg](germany/baden-wuerttemberg.md) | [Germany](germany/index.md) | `DE1` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | **86** | 90 | `moderate` | `foreman-saas` |
| 11 | [Bavaria](germany/bavaria.md) | [Germany](germany/index.md) | `DE2` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | **86** | 90 | `winter-summer-dual` | `foreman-saas` |
| 12 | [North Rhine-Westphalia](germany/north-rhine-westphalia.md) | [Germany](germany/index.md) | `DEA` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | **86** | 90 | `year-round` | `foreman-saas` |
| 13 | [Canary Islands](spain/canary-islands.md) | [Spain](spain/index.md) | `ES70` | 5 | 5 | 4 | 3 | 5 | 2 | 4 | 5 | 82 | 88 | **85** | 71 | `year-round` | `owner-managed-beachhead` |
| 14 | [Lake Geneva Region](switzerland/lake-geneva-region.md) | [Switzerland](switzerland/index.md) | `CH01` | 4 | 3 | 5 | 5 | 4 | 2 | 4 | 3 | 76 | 70 | **85** | 86 | `winter-summer-dual` | `foreman-saas` |
| 15 | [Lazio](italy/lazio.md) | [Italy](italy/index.md) | `ITI4` | 3 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 75 | 75 | **85** | 82 | `year-round` | `foreman-saas` |
| 16 | [Tuscany](italy/tuscany.md) | [Italy](italy/index.md) | `ITI1` | 4 | 5 | 4 | 4 | 5 | 2 | 4 | 3 | 80 | 77 | **84** | 78 | `moderate` | `owner-managed-niche` |
| 17 | [Flanders](belgium/flanders.md) | [Belgium](belgium/index.md) | `BE2` | 3 | 3 | 4 | 5 | 5 | 3 | 5 | 3 | 73 | 67 | **84** | 87 | `summer-peak` | `foreman-saas` |
| 18 | [Balearic Islands](spain/balearic-islands.md) | [Spain](spain/index.md) | `ES53` | 5 | 5 | 4 | 4 | 5 | 2 | 3 | 5 | 85 | 88 | **83** | 74 | `summer-peak` | `owner-managed-niche` |
| 19 | [Masovian (Mazowieckie)](poland/masovian.md) | [Poland](poland/index.md) | `PL91/PL92` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 4 | 76 | 76 | **83** | 84 | `year-round` | `owner-managed-beachhead` |
| 20 | [Lesser Poland (Małopolskie)](poland/lesser-poland.md) | [Poland](poland/index.md) | `PL21` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 3 | 76 | 73 | **83** | 84 | `winter-summer-dual` | `owner-managed-beachhead` |
| 21 | [Auvergne-Rhône-Alpes](france/auvergne-rhone-alpes.md) | [France](france/index.md) | `FRK2/FRK1` | 3 | 4 | 4 | 4 | 5 | 2 | 5 | 2 | 71 | 65 | **83** | 80 | `winter-summer-dual` | `foreman-saas` |
| 22 | [Attica](greece/attica.md) | [Greece](greece/index.md) | `EL30` | 4 | 4 | 4 | 3 | 4 | 3 | 5 | 4 | 74 | 77 | **82** | 75 | `year-round` | `owner-managed-beachhead` |
| 23 | [South East England](united-kingdom/south-east.md) | [United Kingdom](united-kingdom/index.md) | `TLJ` | 3 | 1 | 5 | 5 | 4 | 4 | 5 | 3 | 69 | 63 | **82** | 90 | `year-round` | `foreman-saas` |
| 24 | [Hesse](germany/hesse.md) | [Germany](germany/index.md) | `DE7` | 3 | 3 | 4 | 5 | 4 | 2 | 5 | 4 | 68 | 65 | **82** | 85 | `year-round` | `foreman-saas` |
| 25 | [North Holland](netherlands/north-holland.md) | [Netherlands](netherlands/index.md) | `NL32` | 3 | 1 | 5 | 5 | 4 | 3 | 5 | 5 | 66 | 66 | **82** | 88 | `year-round` | `foreman-saas` |

### Top 25 — Foreman / Crew SaaS Fit

Formula: `round((35*C + 25*R + 20*S + 10*E + 10*L) / 5)`

| Rank | Region | Country | NUTS | F | L | R | C | X | E | S | P | Owner /100 | Beachhead /100 | Scale /100 | Foreman /100 | Seasonality | Primary Fit |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | [Île-de-France](france/ile-de-france.md) | [France](france/index.md) | `FR10` | 4 | 4 | 5 | 5 | 5 | 2 | 5 | 4 | 82 | 79 | 94 | **92** | `year-round` | `foreman-saas` |
| 2 | [London](united-kingdom/london.md) | [United Kingdom](united-kingdom/index.md) | `TLI` | 4 | 1 | 5 | 5 | 5 | 4 | 5 | 4 | 76 | 73 | 88 | **90** | `year-round` | `foreman-saas` |
| 3 | [Baden-Württemberg](germany/baden-wuerttemberg.md) | [Germany](germany/index.md) | `DE1` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | 86 | **90** | `moderate` | `foreman-saas` |
| 4 | [Bavaria](germany/bavaria.md) | [Germany](germany/index.md) | `DE2` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | 86 | **90** | `winter-summer-dual` | `foreman-saas` |
| 5 | [North Rhine-Westphalia](germany/north-rhine-westphalia.md) | [Germany](germany/index.md) | `DEA` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | 71 | 68 | 86 | **90** | `year-round` | `foreman-saas` |
| 6 | [South East England](united-kingdom/south-east.md) | [United Kingdom](united-kingdom/index.md) | `TLJ` | 3 | 1 | 5 | 5 | 4 | 4 | 5 | 3 | 69 | 63 | 82 | **90** | `year-round` | `foreman-saas` |
| 7 | [North Holland](netherlands/north-holland.md) | [Netherlands](netherlands/index.md) | `NL32` | 3 | 1 | 5 | 5 | 4 | 3 | 5 | 5 | 66 | 66 | 82 | **88** | `year-round` | `foreman-saas` |
| 8 | [South Holland](netherlands/south-holland.md) | [Netherlands](netherlands/index.md) | `NL33` | 3 | 1 | 5 | 5 | 4 | 3 | 5 | 5 | 66 | 66 | 82 | **88** | `year-round` | `foreman-saas` |
| 9 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | [France](france/index.md) | `FRL0` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 5 | 83 | 86 | 93 | **87** | `summer-peak` | `owner-managed-beachhead` |
| 10 | [Lombardy](italy/lombardy.md) | [Italy](italy/index.md) | `ITC4` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 4 | 83 | 83 | 93 | **87** | `year-round` | `foreman-saas` |
| 11 | [Flanders](belgium/flanders.md) | [Belgium](belgium/index.md) | `BE2` | 3 | 3 | 4 | 5 | 5 | 3 | 5 | 3 | 73 | 67 | 84 | **87** | `summer-peak` | `foreman-saas` |
| 12 | [Valencian Community](spain/valencian-community.md) | [Spain](spain/index.md) | `ES52` | 5 | 5 | 4 | 4 | 5 | 4 | 5 | 5 | 91 | 94 | 93 | **86** | `moderate` | `owner-managed-beachhead` |
| 13 | [Lake Geneva Region](switzerland/lake-geneva-region.md) | [Switzerland](switzerland/index.md) | `CH01` | 4 | 3 | 5 | 5 | 4 | 2 | 4 | 3 | 76 | 70 | 85 | **86** | `winter-summer-dual` | `foreman-saas` |
| 14 | [Zurich](switzerland/zurich.md) | [Switzerland](switzerland/index.md) | `CH04` | 3 | 3 | 5 | 5 | 3 | 2 | 4 | 4 | 69 | 66 | 79 | **86** | `year-round` | `foreman-saas` |
| 15 | [Berlin](germany/berlin.md) | [Germany](germany/index.md) | `DE30` | 4 | 3 | 4 | 5 | 4 | 2 | 5 | 5 | 73 | 73 | 86 | **85** | `year-round` | `foreman-saas` |
| 16 | [Hesse](germany/hesse.md) | [Germany](germany/index.md) | `DE7` | 3 | 3 | 4 | 5 | 4 | 2 | 5 | 4 | 68 | 65 | 82 | **85** | `year-round` | `foreman-saas` |
| 17 | [Andalusia](spain/andalusia.md) | [Spain](spain/index.md) | `ES61` | 5 | 5 | 4 | 4 | 5 | 3 | 5 | 5 | 88 | 91 | 93 | **84** | `moderate` | `owner-managed-beachhead` |
| 18 | [Masovian (Mazowieckie)](poland/masovian.md) | [Poland](poland/index.md) | `PL91/PL92` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 4 | 76 | 76 | 83 | **84** | `year-round` | `owner-managed-beachhead` |
| 19 | [Lesser Poland (Małopolskie)](poland/lesser-poland.md) | [Poland](poland/index.md) | `PL21` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 3 | 76 | 73 | 83 | **84** | `winter-summer-dual` | `owner-managed-beachhead` |
| 20 | [Greater Poland (Wielkopolskie)](poland/greater-poland.md) | [Poland](poland/index.md) | `PL41` | 2 | 5 | 4 | 4 | 3 | 3 | 5 | 3 | 69 | 66 | 77 | **84** | `year-round` | `foreman-saas` |
| 21 | [Silesian (Śląskie)](poland/silesian.md) | [Poland](poland/index.md) | `PL22` | 2 | 5 | 4 | 4 | 3 | 3 | 5 | 3 | 69 | 66 | 77 | **84** | `year-round` | `foreman-saas` |
| 22 | [Vienna](austria/vienna.md) | [Austria](austria/index.md) | `AT13` | 3 | 4 | 4 | 5 | 4 | 2 | 4 | 4 | 72 | 69 | 79 | **83** | `year-round` | `foreman-saas` |
| 23 | [Veneto](italy/veneto.md) | [Italy](italy/index.md) | `ITH3` | 4 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 80 | 80 | 89 | **82** | `moderate` | `foreman-saas` |
| 24 | [Catalonia](spain/catalonia.md) | [Spain](spain/index.md) | `ES51` | 4 | 4 | 4 | 4 | 5 | 3 | 5 | 4 | 79 | 79 | 87 | **82** | `moderate` | `foreman-saas` |
| 25 | [Lazio](italy/lazio.md) | [Italy](italy/index.md) | `ITI4` | 3 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | 75 | 75 | 85 | **82** | `year-round` | `foreman-saas` |

## Complete 251-Region Pan-European Directory

Every single one of the **251 regional dossiers** across all **32 European countries**, sorted by **Owner-Managed Baseline (`Owner /100`)** descending (zero regions omitted).

| Rank | Region | Country | NUTS | F | L | R | C | X | E | S | P | Owner /100 | Beachhead /100 | Scale /100 | Foreman /100 | Seasonality | Primary Fit |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | [Valencian Community](spain/valencian-community.md) | [Spain](spain/index.md) | `ES52` | 5 | 5 | 4 | 4 | 5 | 4 | 5 | 5 | **91** | 94 | 93 | 86 | `moderate` | `owner-managed-beachhead` |
| 2 | [Andalusia](spain/andalusia.md) | [Spain](spain/index.md) | `ES61` | 5 | 5 | 4 | 4 | 5 | 3 | 5 | 5 | **88** | 91 | 93 | 84 | `moderate` | `owner-managed-beachhead` |
| 3 | [Balearic Islands](spain/balearic-islands.md) | [Spain](spain/index.md) | `ES53` | 5 | 5 | 4 | 4 | 5 | 2 | 3 | 5 | **85** | 88 | 83 | 74 | `summer-peak` | `owner-managed-niche` |
| 4 | [Algarve](portugal/algarve.md) | [Portugal](portugal/index.md) | `PT15` | 5 | 5 | 4 | 3 | 4 | 3 | 3 | 5 | **83** | 89 | 78 | 69 | `moderate` | `owner-managed-beachhead` |
| 5 | [Provence-Alpes-Côte d'Azur](france/provence-alpes-cote-dazur.md) | [France](france/index.md) | `FRL0` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 5 | **83** | 86 | 93 | 87 | `summer-peak` | `owner-managed-beachhead` |
| 6 | [Lombardy](italy/lombardy.md) | [Italy](italy/index.md) | `ITC4` | 4 | 5 | 5 | 4 | 5 | 2 | 5 | 4 | **83** | 83 | 93 | 87 | `year-round` | `foreman-saas` |
| 7 | [Canary Islands](spain/canary-islands.md) | [Spain](spain/index.md) | `ES70` | 5 | 5 | 4 | 3 | 5 | 2 | 4 | 5 | **82** | 88 | 85 | 71 | `year-round` | `owner-managed-beachhead` |
| 8 | [Île-de-France](france/ile-de-france.md) | [France](france/index.md) | `FR10` | 4 | 4 | 5 | 5 | 5 | 2 | 5 | 4 | **82** | 79 | 94 | 92 | `year-round` | `foreman-saas` |
| 9 | [Veneto](italy/veneto.md) | [Italy](italy/index.md) | `ITH3` | 4 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | **80** | 80 | 89 | 82 | `moderate` | `foreman-saas` |
| 10 | [Tuscany](italy/tuscany.md) | [Italy](italy/index.md) | `ITI1` | 4 | 5 | 4 | 4 | 5 | 2 | 4 | 3 | **80** | 77 | 84 | 78 | `moderate` | `owner-managed-niche` |
| 11 | [Catalonia](spain/catalonia.md) | [Spain](spain/index.md) | `ES51` | 4 | 4 | 4 | 4 | 5 | 3 | 5 | 4 | **79** | 79 | 87 | 82 | `moderate` | `foreman-saas` |
| 12 | [Grande Lisboa](portugal/grande-lisboa.md) | [Portugal](portugal/index.md) | `PT1A` | 4 | 4 | 4 | 4 | 4 | 3 | 4 | 5 | **77** | 80 | 80 | 78 | `year-round` | `owner-managed-beachhead` |
| 13 | [Region of Murcia](spain/murcia.md) | [Spain](spain/index.md) | `ES62` | 4 | 5 | 3 | 3 | 3 | 4 | 3 | 4 | **76** | 79 | 68 | 66 | `moderate` | `owner-managed-beachhead` |
| 14 | [Masovian (Mazowieckie)](poland/masovian.md) | [Poland](poland/index.md) | `PL91/PL92` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 4 | **76** | 76 | 83 | 84 | `year-round` | `owner-managed-beachhead` |
| 15 | [Istria and Kvarner](croatia/istria-and-kvarner.md) | [Croatia](croatia/index.md) | `HR03-N` | 4 | 4 | 3 | 4 | 5 | 3 | 2 | 4 | **76** | 76 | 68 | 65 | `summer-peak` | `owner-managed-beachhead` |
| 16 | [London](united-kingdom/london.md) | [United Kingdom](united-kingdom/index.md) | `TLI` | 4 | 1 | 5 | 5 | 5 | 4 | 5 | 4 | **76** | 73 | 88 | 90 | `year-round` | `foreman-saas` |
| 17 | [Lesser Poland (Małopolskie)](poland/lesser-poland.md) | [Poland](poland/index.md) | `PL21` | 3 | 5 | 4 | 4 | 4 | 3 | 5 | 3 | **76** | 73 | 83 | 84 | `winter-summer-dual` | `owner-managed-beachhead` |
| 18 | [Lake Geneva Region](switzerland/lake-geneva-region.md) | [Switzerland](switzerland/index.md) | `CH01` | 4 | 3 | 5 | 5 | 4 | 2 | 4 | 3 | **76** | 70 | 85 | 86 | `winter-summer-dual` | `foreman-saas` |
| 19 | [Dalmatia](croatia/dalmatia.md) | [Croatia](croatia/index.md) | `HR03-S` | 4 | 4 | 3 | 4 | 5 | 3 | 3 | 2 | **76** | 70 | 73 | 69 | `summer-peak` | `owner-managed-niche` |
| 20 | [Lazio](italy/lazio.md) | [Italy](italy/index.md) | `ITI4` | 3 | 5 | 4 | 4 | 5 | 2 | 5 | 4 | **75** | 75 | 85 | 82 | `year-round` | `foreman-saas` |
| 21 | [Attica](greece/attica.md) | [Greece](greece/index.md) | `EL30` | 4 | 4 | 4 | 3 | 4 | 3 | 5 | 4 | **74** | 77 | 82 | 75 | `year-round` | `owner-managed-beachhead` |
| 22 | [Bucharest-Ilfov](romania/bucharest-ilfov.md) | [Romania](romania/index.md) | `RO32` | 3 | 5 | 4 | 4 | 3 | 3 | 4 | 4 | **74** | 74 | 76 | 80 | `year-round` | `foreman-saas` |
| 23 | [Brussels-Capital Region](belgium/brussels-capital.md) | [Belgium](belgium/index.md) | `BE10` | 4 | 3 | 4 | 5 | 3 | 3 | 3 | 5 | **74** | 74 | 74 | 79 | `year-round` | `owner-managed-beachhead` |
| 24 | [Limassol District](cyprus/limassol.md) | [Cyprus](cyprus/index.md) | `CY00-LMS` | 5 | 2 | 4 | 5 | 4 | 2 | 2 | 5 | **74** | 74 | 73 | 71 | `year-round` | `owner-managed-niche` |
| 25 | [Luxembourg City and Center](luxembourg/luxembourg-city-and-center.md) | [Luxembourg](luxembourg/index.md) | `LU00-C` | 4 | 3 | 4 | 5 | 3 | 3 | 2 | 5 | **74** | 74 | 69 | 75 | `year-round` | `owner-managed-beachhead` |
| 26 | [Budapest](hungary/budapest.md) | [Hungary](hungary/index.md) | `HU11` | 3 | 5 | 4 | 3 | 4 | 3 | 4 | 4 | **73** | 76 | 75 | 73 | `year-round` | `owner-managed-beachhead` |
| 27 | [Berlin](germany/berlin.md) | [Germany](germany/index.md) | `DE30` | 4 | 3 | 4 | 5 | 4 | 2 | 5 | 5 | **73** | 73 | 86 | 85 | `year-round` | `foreman-saas` |
| 28 | [Piedmont](italy/piedmont.md) | [Italy](italy/index.md) | `ITC1` | 3 | 5 | 4 | 4 | 4 | 2 | 4 | 3 | **73** | 70 | 78 | 78 | `moderate` | `foreman-saas` |
| 29 | [Flanders](belgium/flanders.md) | [Belgium](belgium/index.md) | `BE2` | 3 | 3 | 4 | 5 | 5 | 3 | 5 | 3 | **73** | 67 | 84 | 87 | `summer-peak` | `foreman-saas` |
| 30 | [Community of Madrid](spain/madrid.md) | [Spain](spain/index.md) | `ES30` | 3 | 4 | 4 | 4 | 4 | 3 | 5 | 4 | **72** | 72 | 81 | 82 | `year-round` | `foreman-saas` |
| 31 | [Nouvelle-Aquitaine](france/nouvelle-aquitaine.md) | [France](france/index.md) | `FRI1/FRI2/FRI3` | 3 | 5 | 4 | 3 | 5 | 2 | 4 | 3 | **72** | 72 | 77 | 71 | `summer-peak` | `owner-managed-niche` |
| 32 | [Occitanie](france/occitanie.md) | [France](france/index.md) | `FRJ1/FRJ2` | 3 | 5 | 4 | 3 | 5 | 2 | 4 | 3 | **72** | 72 | 77 | 71 | `summer-peak` | `adjacent-tourism-first` |
| 33 | [Prague](czechia/prague.md) | [Czechia](czechia/index.md) | `CZ01` | 3 | 4 | 4 | 4 | 4 | 3 | 4 | 4 | **72** | 72 | 76 | 78 | `year-round` | `owner-managed-beachhead` |
| 34 | [Vienna](austria/vienna.md) | [Austria](austria/index.md) | `AT13` | 3 | 4 | 4 | 5 | 4 | 2 | 4 | 4 | **72** | 69 | 79 | 83 | `year-round` | `foreman-saas` |
| 35 | [Baden-Württemberg](germany/baden-wuerttemberg.md) | [Germany](germany/index.md) | `DE1` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | **71** | 68 | 86 | 90 | `moderate` | `foreman-saas` |
| 36 | [Bavaria](germany/bavaria.md) | [Germany](germany/index.md) | `DE2` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | **71** | 68 | 86 | 90 | `winter-summer-dual` | `foreman-saas` |
| 37 | [North Rhine-Westphalia](germany/north-rhine-westphalia.md) | [Germany](germany/index.md) | `DEA` | 3 | 3 | 5 | 5 | 4 | 2 | 5 | 4 | **71** | 68 | 86 | 90 | `year-round` | `foreman-saas` |
| 38 | [Lower Silesian (Dolnośląskie)](poland/lower-silesian.md) | [Poland](poland/index.md) | `PL51` | 2 | 5 | 4 | 4 | 4 | 3 | 4 | 3 | **71** | 68 | 74 | 80 | `winter-summer-dual` | `foreman-saas` |
| 39 | [Trentino-Alto Adige / South Tyrol](italy/trentino-alto-adige.md) | [Italy](italy/index.md) | `ITH1/ITH2` | 3 | 4 | 4 | 4 | 5 | 2 | 3 | 3 | **71** | 68 | 73 | 72 | `winter-summer-dual` | `foreman-saas` |
| 40 | [Paphos District](cyprus/paphos.md) | [Cyprus](cyprus/index.md) | `CY00-PFO` | 5 | 2 | 3 | 5 | 4 | 2 | 1 | 4 | **71** | 68 | 64 | 62 | `moderate` | `owner-managed-niche` |
| 41 | [Auvergne-Rhône-Alpes](france/auvergne-rhone-alpes.md) | [France](france/index.md) | `FRK2/FRK1` | 3 | 4 | 4 | 4 | 5 | 2 | 5 | 2 | **71** | 65 | 83 | 80 | `winter-summer-dual` | `foreman-saas` |
| 42 | [Tyrol](austria/tyrol.md) | [Austria](austria/index.md) | `AT33` | 3 | 4 | 4 | 4 | 5 | 2 | 3 | 2 | **71** | 65 | 73 | 72 | `winter-summer-dual` | `owner-managed-niche` |
| 43 | [Emilia-Romagna](italy/emilia-romagna.md) | [Italy](italy/index.md) | `ITH5` | 2 | 5 | 4 | 4 | 5 | 2 | 5 | 3 | **70** | 67 | 81 | 82 | `moderate` | `foreman-saas` |
| 44 | [West Pomeranian (Zachodniopomorskie)](poland/west-pomeranian.md) | [Poland](poland/index.md) | `PL42` | 3 | 5 | 3 | 3 | 4 | 3 | 4 | 2 | **70** | 67 | 71 | 68 | `summer-peak` | `owner-managed-niche` |
| 45 | [Liguria](italy/liguria.md) | [Italy](italy/index.md) | `ITC3` | 3 | 5 | 3 | 4 | 4 | 2 | 3 | 3 | **70** | 67 | 69 | 69 | `moderate` | `owner-managed-niche` |
| 46 | [South Aegean](greece/south-aegean.md) | [Greece](greece/index.md) | `EL42` | 4 | 4 | 3 | 3 | 5 | 2 | 2 | 2 | **70** | 67 | 65 | 56 | `summer-peak` | `owner-managed-niche` |
| 47 | [Marche](italy/marche.md) | [Italy](italy/index.md) | `ITI3` | 3 | 5 | 3 | 4 | 4 | 2 | 3 | 2 | **70** | 64 | 69 | 69 | `summer-peak` | `owner-managed-niche` |
| 48 | [Norte](portugal/norte.md) | [Portugal](portugal/index.md) | `PT11` | 3 | 4 | 4 | 3 | 4 | 3 | 4 | 4 | **69** | 72 | 73 | 71 | `year-round` | `foreman-saas` |
| 49 | [Zurich](switzerland/zurich.md) | [Switzerland](switzerland/index.md) | `CH04` | 3 | 3 | 5 | 5 | 3 | 2 | 4 | 4 | **69** | 66 | 79 | 86 | `year-round` | `foreman-saas` |
| 50 | [Greater Poland (Wielkopolskie)](poland/greater-poland.md) | [Poland](poland/index.md) | `PL41` | 2 | 5 | 4 | 4 | 3 | 3 | 5 | 3 | **69** | 66 | 77 | 84 | `year-round` | `foreman-saas` |
| 51 | [Silesian (Śląskie)](poland/silesian.md) | [Poland](poland/index.md) | `PL22` | 2 | 5 | 4 | 4 | 3 | 3 | 5 | 3 | **69** | 66 | 77 | 84 | `year-round` | `foreman-saas` |
| 52 | [West Sweden (Västsverige)](sweden/west-sweden.md) | [Sweden](sweden/index.md) | `SE23` | 4 | 2 | 4 | 4 | 4 | 3 | 4 | 3 | **69** | 66 | 76 | 74 | `moderate` | `foreman-saas` |
| 53 | [South East England](united-kingdom/south-east.md) | [United Kingdom](united-kingdom/index.md) | `TLJ` | 3 | 1 | 5 | 5 | 4 | 4 | 5 | 3 | **69** | 63 | 82 | 90 | `year-round` | `foreman-saas` |
| 54 | [Pomeranian (Pomorskie)](poland/pomeranian.md) | [Poland](poland/index.md) | `PL63` | 2 | 5 | 4 | 3 | 4 | 3 | 4 | 4 | **68** | 71 | 71 | 73 | `summer-peak` | `owner-managed-beachhead` |
| 55 | [Hamburg](germany/hamburg.md) | [Germany](germany/index.md) | `DE60` | 3 | 3 | 4 | 5 | 4 | 2 | 4 | 5 | **68** | 68 | 77 | 81 | `year-round` | `foreman-saas` |
| 56 | [South-West (Yugozapaden)](bulgaria/south-west.md) | [Bulgaria](bulgaria/index.md) | `BG41` | 3 | 5 | 3 | 3 | 3 | 3 | 4 | 3 | **68** | 68 | 69 | 68 | `winter-summer-dual` | `owner-managed-niche` |
| 57 | [Crete](greece/crete.md) | [Greece](greece/index.md) | `EL43` | 4 | 4 | 3 | 3 | 4 | 2 | 3 | 3 | **68** | 68 | 68 | 60 | `summer-peak` | `owner-managed-niche` |
| 58 | [Western Transdanubia](hungary/western-transdanubia.md) | [Hungary](hungary/index.md) | `HU22` | 3 | 5 | 3 | 3 | 3 | 3 | 3 | 3 | **68** | 68 | 64 | 64 | `year-round` | `owner-managed-niche` |
| 59 | [Hesse](germany/hesse.md) | [Germany](germany/index.md) | `DE7` | 3 | 3 | 4 | 5 | 4 | 2 | 5 | 4 | **68** | 65 | 82 | 85 | `year-round` | `foreman-saas` |
| 60 | [Salzburg](austria/salzburg.md) | [Austria](austria/index.md) | `AT32` | 3 | 4 | 3 | 4 | 5 | 2 | 3 | 3 | **68** | 65 | 69 | 67 | `winter-summer-dual` | `adjacent-tourism-first` |
| 61 | [Ticino](switzerland/ticino.md) | [Switzerland](switzerland/index.md) | `CH07` | 4 | 3 | 3 | 5 | 3 | 2 | 2 | 4 | **68** | 65 | 65 | 68 | `summer-peak` | `owner-managed-niche` |
| 62 | [Ionian Islands](greece/ionian-islands.md) | [Greece](greece/index.md) | `EL62` | 4 | 4 | 3 | 3 | 4 | 2 | 2 | 2 | **68** | 65 | 63 | 56 | `summer-peak` | `owner-managed-niche` |
| 63 | [Umbria](italy/umbria.md) | [Italy](italy/index.md) | `ITI2` | 3 | 5 | 3 | 4 | 3 | 2 | 2 | 2 | **68** | 62 | 62 | 65 | `moderate` | `owner-managed-niche` |
| 64 | [Eastern Switzerland](switzerland/eastern-switzerland.md) | [Switzerland](switzerland/index.md) | `CH05` | 3 | 3 | 4 | 5 | 4 | 2 | 3 | 2 | **68** | 59 | 72 | 77 | `winter-summer-dual` | `owner-managed-niche` |
| 65 | [Brittany](france/brittany.md) | [France](france/index.md) | `FRH0` | 3 | 5 | 4 | 2 | 4 | 2 | 4 | 3 | **67** | 70 | 72 | 64 | `summer-peak` | `owner-managed-niche` |
| 66 | [South-East (Yugoiztochen)](bulgaria/south-east.md) | [Bulgaria](bulgaria/index.md) | `BG34` | 3 | 5 | 2 | 3 | 4 | 3 | 3 | 4 | **67** | 70 | 62 | 59 | `summer-peak` | `owner-managed-beachhead` |
| 67 | [North-East (Severoiztochen)](bulgaria/north-east.md) | [Bulgaria](bulgaria/index.md) | `BG33` | 3 | 5 | 2 | 3 | 4 | 3 | 3 | 3 | **67** | 67 | 62 | 59 | `summer-peak` | `owner-managed-niche` |
| 68 | [Stockholm](sweden/stockholm.md) | [Sweden](sweden/index.md) | `SE11` | 3 | 2 | 4 | 5 | 4 | 3 | 4 | 4 | **67** | 64 | 75 | 81 | `year-round` | `foreman-saas` |
| 69 | [North Holland](netherlands/north-holland.md) | [Netherlands](netherlands/index.md) | `NL32` | 3 | 1 | 5 | 5 | 4 | 3 | 5 | 5 | **66** | 66 | 82 | 88 | `year-round` | `foreman-saas` |
| 70 | [South Holland](netherlands/south-holland.md) | [Netherlands](netherlands/index.md) | `NL33` | 3 | 1 | 5 | 5 | 4 | 3 | 5 | 5 | **66** | 66 | 82 | 88 | `year-round` | `foreman-saas` |
| 71 | [Central Macedonia](greece/central-macedonia.md) | [Greece](greece/index.md) | `EL52` | 3 | 4 | 3 | 3 | 4 | 3 | 4 | 3 | **66** | 66 | 69 | 66 | `summer-peak` | `owner-managed-niche` |
| 72 | [Vilnius Region](lithuania/vilnius-region.md) | [Lithuania](lithuania/index.md) | `LT01` | 3 | 3 | 4 | 4 | 3 | 3 | 3 | 4 | **66** | 66 | 67 | 72 | `year-round` | `foreman-saas` |
| 73 | [Vorarlberg](austria/vorarlberg.md) | [Austria](austria/index.md) | `AT34` | 3 | 4 | 3 | 4 | 4 | 2 | 2 | 4 | **66** | 66 | 62 | 63 | `winter-summer-dual` | `owner-managed-niche` |
| 74 | [Central Switzerland](switzerland/central-switzerland.md) | [Switzerland](switzerland/index.md) | `CH06` | 3 | 3 | 4 | 5 | 3 | 2 | 3 | 4 | **66** | 63 | 70 | 77 | `winter-summer-dual` | `owner-managed-niche` |
| 75 | [Larnaca District](cyprus/larnaca.md) | [Cyprus](cyprus/index.md) | `CY00-LCA` | 4 | 2 | 3 | 5 | 4 | 2 | 1 | 4 | **66** | 63 | 60 | 62 | `year-round` | `owner-managed-niche` |
| 76 | [Corsica](france/corsica.md) | [France](france/index.md) | `FRM0` | 3 | 4 | 3 | 4 | 4 | 2 | 2 | 2 | **66** | 60 | 62 | 63 | `summer-peak` | `owner-managed-niche` |
| 77 | [Espace Mittelland](switzerland/espace-mittelland.md) | [Switzerland](switzerland/index.md) | `CH02` | 3 | 3 | 4 | 5 | 3 | 2 | 4 | 2 | **66** | 57 | 75 | 81 | `winter-summer-dual` | `foreman-saas` |
| 78 | [Southern Transdanubia](hungary/southern-transdanubia.md) | [Hungary](hungary/index.md) | `HU23` | 3 | 5 | 3 | 2 | 3 | 3 | 3 | 3 | **65** | 68 | 61 | 57 | `summer-peak` | `owner-managed-niche` |
| 79 | [Pays de la Loire](france/pays-de-la-loire.md) | [France](france/index.md) | `FRG0` | 2 | 5 | 4 | 3 | 4 | 2 | 4 | 3 | **65** | 65 | 71 | 71 | `summer-peak` | `foreman-saas` |
| 80 | [City of Zagreb](croatia/city-of-zagreb.md) | [Croatia](croatia/index.md) | `HR05` | 2 | 4 | 4 | 4 | 3 | 3 | 3 | 4 | **65** | 65 | 65 | 74 | `year-round` | `foreman-saas` |
| 81 | [Oslo and Akershus](norway/oslo-and-akershus.md) | [Norway](norway/index.md) | `NO081/NO082` | 3 | 2 | 4 | 5 | 3 | 3 | 4 | 4 | **65** | 62 | 73 | 81 | `year-round` | `foreman-saas` |
| 82 | [Friuli-Venezia Giulia](italy/friuli-venezia-giulia.md) | [Italy](italy/index.md) | `ITH4` | 2 | 5 | 3 | 4 | 4 | 2 | 3 | 3 | **65** | 62 | 65 | 69 | `moderate` | `foreman-saas` |
| 83 | [Abruzzo](italy/abruzzo.md) | [Italy](italy/index.md) | `ITF1` | 3 | 5 | 3 | 3 | 3 | 2 | 3 | 2 | **65** | 62 | 64 | 62 | `winter-summer-dual` | `owner-managed-niche` |
| 84 | [Apulia (Puglia)](italy/apulia.md) | [Italy](italy/index.md) | `ITF4` | 3 | 5 | 3 | 2 | 4 | 2 | 4 | 3 | **64** | 67 | 68 | 59 | `summer-peak` | `owner-managed-niche` |
| 85 | [Capital Region (Region Hovedstaden)](denmark/capital-region.md) | [Denmark](denmark/index.md) | `DK01` | 3 | 2 | 4 | 4 | 4 | 3 | 4 | 4 | **64** | 64 | 72 | 74 | `year-round` | `foreman-saas` |
| 86 | [Campania](italy/campania.md) | [Italy](italy/index.md) | `ITF3` | 3 | 5 | 3 | 2 | 4 | 2 | 4 | 2 | **64** | 64 | 68 | 59 | `summer-peak` | `owner-managed-niche` |
| 87 | [Sicily](italy/sicily.md) | [Italy](italy/index.md) | `ITG1` | 3 | 5 | 3 | 2 | 4 | 2 | 4 | 2 | **64** | 64 | 68 | 59 | `summer-peak` | `owner-managed-niche` |
| 88 | [Sardinia](italy/sardinia.md) | [Italy](italy/index.md) | `ITG2` | 3 | 5 | 3 | 2 | 4 | 2 | 3 | 2 | **64** | 64 | 63 | 55 | `summer-peak` | `owner-managed-niche` |
| 89 | [Oeste e Vale do Tejo](portugal/oeste-e-vale-do-tejo.md) | [Portugal](portugal/index.md) | `PT1D` | 3 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | **64** | 64 | 62 | 62 | `moderate` | `owner-managed-niche` |
| 90 | [Klaipėda and Baltic Coast](lithuania/klaipeda-and-coast.md) | [Lithuania](lithuania/index.md) | `LT02-W` | 3 | 4 | 3 | 3 | 3 | 3 | 2 | 3 | **64** | 64 | 57 | 58 | `summer-peak` | `owner-managed-niche` |
| 91 | [Upper Austria](austria/upper-austria.md) | [Austria](austria/index.md) | `AT31` | 2 | 4 | 4 | 4 | 4 | 2 | 4 | 3 | **64** | 61 | 72 | 76 | `moderate` | `foreman-saas` |
| 92 | [Peloponnese](greece/peloponnese.md) | [Greece](greece/index.md) | `EL65` | 3 | 4 | 3 | 3 | 3 | 3 | 3 | 2 | **64** | 61 | 62 | 62 | `summer-peak` | `owner-managed-niche` |
| 93 | [South (Minett)](luxembourg/south-minett.md) | [Luxembourg](luxembourg/index.md) | `LU00-S` | 3 | 3 | 3 | 5 | 2 | 3 | 1 | 4 | **64** | 61 | 54 | 66 | `year-round` | `foreman-saas` |
| 94 | [Região Autónoma da Madeira](portugal/madeira.md) | [Portugal](portugal/index.md) | `PT30` | 3 | 4 | 3 | 3 | 4 | 2 | 2 | 5 | **63** | 69 | 59 | 56 | `year-round` | `owner-managed-niche` |
| 95 | [Bratislava Region](slovakia/bratislava.md) | [Slovakia](slovakia/index.md) | `SK01` | 2 | 5 | 3 | 3 | 3 | 3 | 3 | 4 | **63** | 66 | 60 | 64 | `year-round` | `owner-managed-niche` |
| 96 | [Northern Estonia (Harju / Tallinn)](estonia/northern-estonia.md) | [Estonia](estonia/index.md) | `EE001` | 3 | 3 | 3 | 3 | 3 | 4 | 3 | 4 | **63** | 66 | 60 | 62 | `year-round` | `owner-managed-niche` |
| 97 | [Center (Centru / Transylvania)](romania/center.md) | [Romania](romania/index.md) | `RO12` | 2 | 5 | 3 | 3 | 3 | 3 | 4 | 3 | **63** | 63 | 65 | 68 | `winter-summer-dual` | `owner-managed-niche` |
| 98 | [North-West (Nord-Vest)](romania/north-west.md) | [Romania](romania/index.md) | `RO11` | 2 | 5 | 3 | 3 | 3 | 3 | 4 | 3 | **63** | 63 | 65 | 68 | `year-round` | `foreman-saas` |
| 99 | [South-Muntenia](romania/south-muntenia.md) | [Romania](romania/index.md) | `RO31` | 2 | 5 | 3 | 3 | 3 | 3 | 4 | 3 | **63** | 63 | 65 | 68 | `winter-summer-dual` | `foreman-saas` |
| 100 | [Central Transdanubia](hungary/central-transdanubia.md) | [Hungary](hungary/index.md) | `HU21` | 2 | 5 | 3 | 3 | 3 | 3 | 3 | 3 | **63** | 63 | 60 | 64 | `summer-peak` | `owner-managed-niche` |
| 101 | [Northern Great Plain](hungary/northern-great-plain.md) | [Hungary](hungary/index.md) | `HU32` | 2 | 5 | 3 | 3 | 3 | 3 | 3 | 3 | **63** | 63 | 60 | 64 | `year-round` | `foreman-saas` |
| 102 | [Northwest (Severozápad)](czechia/northwest.md) | [Czechia](czechia/index.md) | `CZ04` | 3 | 4 | 2 | 3 | 4 | 3 | 3 | 3 | **63** | 63 | 60 | 57 | `year-round` | `owner-managed-niche` |
| 103 | [North West England](united-kingdom/north-west.md) | [United Kingdom](united-kingdom/index.md) | `TLD` | 3 | 1 | 4 | 4 | 4 | 4 | 5 | 3 | **63** | 60 | 75 | 78 | `year-round` | `foreman-saas` |
| 104 | [Central Bohemia](czechia/central-bohemia.md) | [Czechia](czechia/index.md) | `CZ02` | 2 | 4 | 4 | 4 | 2 | 3 | 3 | 3 | **63** | 60 | 63 | 74 | `year-round` | `foreman-saas` |
| 105 | [Lower Austria](austria/lower-austria.md) | [Austria](austria/index.md) | `AT12` | 2 | 4 | 4 | 4 | 3 | 2 | 4 | 4 | **62** | 62 | 70 | 76 | `moderate` | `foreman-saas` |
| 106 | [Basque Country](spain/basque-country.md) | [Spain](spain/index.md) | `ES21` | 2 | 4 | 4 | 3 | 3 | 3 | 4 | 3 | **62** | 62 | 67 | 71 | `moderate` | `foreman-saas` |
| 107 | [Rhineland-Palatinate](germany/rhineland-palatinate.md) | [Germany](germany/index.md) | `DEB` | 3 | 3 | 3 | 4 | 4 | 2 | 4 | 3 | **62** | 59 | 70 | 69 | `moderate` | `foreman-saas` |
| 108 | [Aragon](spain/aragon.md) | [Spain](spain/index.md) | `ES24` | 2 | 4 | 3 | 4 | 3 | 3 | 3 | 2 | **62** | 56 | 61 | 69 | `winter-summer-dual` | `foreman-saas` |
| 109 | [Helsinki-Uusimaa](finland/helsinki-uusimaa.md) | [Finland](finland/index.md) | `FI1B` | 3 | 2 | 3 | 4 | 4 | 3 | 4 | 4 | **61** | 61 | 68 | 69 | `year-round` | `foreman-saas` |
| 110 | [South Sweden (Sydsverige)](sweden/south-sweden.md) | [Sweden](sweden/index.md) | `SE22` | 3 | 2 | 3 | 4 | 4 | 3 | 4 | 4 | **61** | 61 | 68 | 69 | `moderate` | `foreman-saas` |
| 111 | [Malta Island](malta/malta-island.md) | [Malta](malta/index.md) | `MT001` | 3 | 2 | 3 | 5 | 4 | 2 | 3 | 5 | **61** | 61 | 66 | 70 | `year-round` | `foreman-saas` |
| 112 | [Łódź (Łódzkie)](poland/lodz.md) | [Poland](poland/index.md) | `PL71` | 2 | 5 | 3 | 3 | 2 | 3 | 4 | 3 | **61** | 61 | 63 | 68 | `year-round` | `foreman-saas` |
| 113 | [Lublin (Lubelskie)](poland/lublin.md) | [Poland](poland/index.md) | `PL81` | 2 | 5 | 3 | 3 | 2 | 3 | 4 | 3 | **61** | 61 | 63 | 68 | `moderate` | `low-priority` |
| 114 | [West (Vest)](romania/west.md) | [Romania](romania/index.md) | `RO42` | 2 | 5 | 3 | 3 | 2 | 3 | 4 | 3 | **61** | 61 | 63 | 68 | `year-round` | `foreman-saas` |
| 115 | [Pest County](hungary/pest.md) | [Hungary](hungary/index.md) | `HU12` | 2 | 5 | 3 | 3 | 2 | 3 | 3 | 3 | **61** | 61 | 58 | 64 | `year-round` | `foreman-saas` |
| 116 | [Grand Est](france/grand-est.md) | [France](france/index.md) | `FRF1/FRF2/FRF3` | 2 | 4 | 3 | 4 | 4 | 2 | 4 | 3 | **61** | 58 | 68 | 71 | `winter-summer-dual` | `foreman-saas` |
| 117 | [Northeast (Severovýchod)](czechia/northeast.md) | [Czechia](czechia/index.md) | `CZ05` | 2 | 4 | 3 | 3 | 4 | 3 | 4 | 2 | **61** | 58 | 65 | 66 | `winter-summer-dual` | `owner-managed-niche` |
| 118 | [Styria](austria/styria.md) | [Austria](austria/index.md) | `AT22` | 2 | 4 | 3 | 4 | 4 | 2 | 3 | 3 | **61** | 58 | 63 | 67 | `moderate` | `foreman-saas` |
| 119 | [Southern Denmark (Region Syddanmark)](denmark/southern-denmark.md) | [Denmark](denmark/index.md) | `DK03` | 3 | 2 | 3 | 4 | 4 | 3 | 3 | 3 | **61** | 58 | 63 | 65 | `moderate` | `foreman-saas` |
| 120 | [Småland and the Islands](sweden/smaland-and-the-islands.md) | [Sweden](sweden/index.md) | `SE21` | 4 | 2 | 3 | 3 | 3 | 3 | 3 | 2 | **61** | 58 | 62 | 58 | `summer-peak` | `owner-managed-niche` |
| 121 | [South-East (Sud-Est / Black Sea)](romania/south-east.md) | [Romania](romania/index.md) | `RO22` | 2 | 5 | 2 | 3 | 3 | 3 | 4 | 4 | **60** | 63 | 61 | 63 | `summer-peak` | `adjacent-tourism-first` |
| 122 | [Riga and Pierīga](latvia/riga-and-pieriga.md) | [Latvia](latvia/index.md) | `LV006/LV007` | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 4 | **60** | 63 | 60 | 60 | `year-round` | `owner-managed-niche` |
| 123 | [Littoral and Karst (Primorska)](slovenia/littoral-and-karst.md) | [Slovenia](slovenia/index.md) | `SI043/SI044` | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 4 | **60** | 63 | 55 | 56 | `summer-peak` | `owner-managed-niche` |
| 124 | [Dublin](ireland/dublin.md) | [Ireland](ireland/index.md) | `IE061` | 3 | 1 | 4 | 4 | 4 | 3 | 4 | 4 | **60** | 60 | 70 | 72 | `year-round` | `foreman-saas` |
| 125 | [North Brabant](netherlands/north-brabant.md) | [Netherlands](netherlands/index.md) | `NL41` | 3 | 1 | 4 | 4 | 4 | 3 | 4 | 4 | **60** | 60 | 70 | 72 | `moderate` | `foreman-saas` |
| 126 | [Gorenjska and Alpine](slovenia/gorenjska-and-alpine.md) | [Slovenia](slovenia/index.md) | `SI042` | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 3 | **60** | 60 | 55 | 56 | `winter-summer-dual` | `owner-managed-niche` |
| 127 | [Lower Saxony](germany/lower-saxony.md) | [Germany](germany/index.md) | `DE9` | 2 | 3 | 4 | 4 | 4 | 2 | 5 | 3 | **60** | 57 | 75 | 78 | `moderate` | `foreman-saas` |
| 128 | [Centre-Val de Loire](france/centre-val-de-loire.md) | [France](france/index.md) | `FRB0` | 2 | 5 | 3 | 3 | 3 | 2 | 4 | 2 | **60** | 57 | 65 | 66 | `moderate` | `low-priority` |
| 129 | [Wallonia](belgium/wallonia.md) | [Belgium](belgium/index.md) | `BE3` | 2 | 3 | 3 | 4 | 4 | 3 | 5 | 2 | **60** | 54 | 71 | 75 | `moderate` | `owner-managed-niche` |
| 130 | [Normandy](france/normandy.md) | [France](france/index.md) | `FRD1/FRD2` | 2 | 5 | 3 | 2 | 4 | 2 | 4 | 3 | **59** | 62 | 64 | 59 | `moderate` | `low-priority` |
| 131 | [Southeast (Jihovýchod)](czechia/southeast.md) | [Czechia](czechia/index.md) | `CZ06` | 2 | 4 | 3 | 3 | 3 | 3 | 4 | 3 | **59** | 59 | 63 | 66 | `moderate` | `foreman-saas` |
| 132 | [Southwest (Jihozápad)](czechia/southwest.md) | [Czechia](czechia/index.md) | `CZ03` | 2 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | **59** | 59 | 58 | 62 | `winter-summer-dual` | `owner-managed-niche` |
| 133 | [Navarre](spain/navarre.md) | [Spain](spain/index.md) | `ES22` | 2 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | **59** | 59 | 58 | 62 | `moderate` | `low-priority` |
| 134 | [Northwestern Switzerland](switzerland/northwestern-switzerland.md) | [Switzerland](switzerland/index.md) | `CH03` | 2 | 3 | 4 | 5 | 2 | 2 | 3 | 4 | **59** | 56 | 64 | 77 | `year-round` | `foreman-saas` |
| 135 | [Castile and León](spain/castile-and-leon.md) | [Spain](spain/index.md) | `ES41` | 2 | 4 | 3 | 3 | 3 | 3 | 4 | 2 | **59** | 56 | 63 | 66 | `moderate` | `foreman-saas` |
| 136 | [Castilla-La Mancha](spain/castilla-la-mancha.md) | [Spain](spain/index.md) | `ES42` | 2 | 4 | 3 | 3 | 3 | 3 | 4 | 2 | **59** | 56 | 63 | 66 | `moderate` | `foreman-saas` |
| 137 | [Centro](portugal/centro.md) | [Portugal](portugal/index.md) | `PT19` | 2 | 4 | 3 | 3 | 3 | 3 | 3 | 2 | **59** | 56 | 58 | 62 | `moderate` | `low-priority` |
| 138 | [East (Moselle and Mullerthal)](luxembourg/east-moselle.md) | [Luxembourg](luxembourg/index.md) | `LU00-E` | 2 | 3 | 3 | 5 | 2 | 3 | 1 | 3 | **59** | 53 | 50 | 66 | `summer-peak` | `low-priority` |
| 139 | [Central Slovenia](slovenia/central-slovenia.md) | [Slovenia](slovenia/index.md) | `SI041` | 2 | 3 | 4 | 3 | 3 | 3 | 3 | 4 | **58** | 61 | 60 | 65 | `year-round` | `foreman-saas` |
| 140 | [Carinthia](austria/carinthia.md) | [Austria](austria/index.md) | `AT21` | 2 | 4 | 3 | 3 | 4 | 2 | 3 | 3 | **58** | 58 | 60 | 60 | `summer-peak` | `adjacent-tourism-first` |
| 141 | [Southern Great Plain](hungary/southern-great-plain.md) | [Hungary](hungary/index.md) | `HU33` | 2 | 5 | 2 | 3 | 2 | 3 | 3 | 2 | **58** | 55 | 54 | 59 | `moderate` | `low-priority` |
| 142 | [Lubusz (Lubuskie)](poland/lubusz.md) | [Poland](poland/index.md) | `PL43` | 2 | 5 | 2 | 3 | 2 | 3 | 3 | 2 | **58** | 55 | 54 | 59 | `moderate` | `low-priority` |
| 143 | [Alentejo](portugal/alentejo.md) | [Portugal](portugal/index.md) | `PT18` | 2 | 5 | 2 | 3 | 2 | 3 | 3 | 2 | **58** | 55 | 54 | 59 | `moderate` | `owner-managed-niche` |
| 144 | [Famagusta District (RoC)](cyprus/famagusta.md) | [Cyprus](cyprus/index.md) | `CY00-FAM` | 3 | 2 | 2 | 5 | 4 | 2 | 1 | 3 | **58** | 52 | 52 | 57 | `summer-peak` | `adjacent-tourism-first` |
| 145 | [Eastern Slovakia](slovakia/eastern-slovakia.md) | [Slovakia](slovakia/index.md) | `SK04` | 2 | 5 | 2 | 2 | 3 | 3 | 4 | 2 | **57** | 57 | 58 | 56 | `moderate` | `low-priority` |
| 146 | [Northern Croatia](croatia/northern-croatia.md) | [Croatia](croatia/index.md) | `HR06` | 2 | 4 | 3 | 3 | 2 | 3 | 3 | 3 | **57** | 57 | 56 | 62 | `moderate` | `low-priority` |
| 147 | [Kaunas and Central Lithuania](lithuania/kaunas-and-central.md) | [Lithuania](lithuania/index.md) | `LT02-C` | 2 | 4 | 3 | 3 | 2 | 3 | 3 | 3 | **57** | 57 | 56 | 62 | `year-round` | `foreman-saas` |
| 148 | [Península de Setúbal](portugal/peninsula-de-setubal.md) | [Portugal](portugal/index.md) | `PT1B` | 2 | 4 | 3 | 3 | 2 | 3 | 3 | 3 | **57** | 57 | 56 | 62 | `moderate` | `foreman-saas` |
| 149 | [Central Slovakia](slovakia/central-slovakia.md) | [Slovakia](slovakia/index.md) | `SK03` | 2 | 5 | 2 | 2 | 3 | 3 | 3 | 2 | **57** | 57 | 53 | 52 | `winter-summer-dual` | `owner-managed-niche` |
| 150 | [Brandenburg](germany/brandenburg.md) | [Germany](germany/index.md) | `DE40` | 2 | 3 | 3 | 4 | 4 | 2 | 4 | 3 | **57** | 54 | 66 | 69 | `moderate` | `foreman-saas` |
| 151 | [Principality of Asturias](spain/asturias.md) | [Spain](spain/index.md) | `ES12` | 2 | 4 | 3 | 2 | 3 | 3 | 3 | 3 | **56** | 59 | 55 | 55 | `summer-peak` | `low-priority` |
| 152 | [Cantabria](spain/cantabria.md) | [Spain](spain/index.md) | `ES13` | 2 | 4 | 3 | 2 | 3 | 3 | 3 | 3 | **56** | 59 | 55 | 55 | `summer-peak` | `low-priority` |
| 153 | [Hauts-de-France](france/hauts-de-france.md) | [France](france/index.md) | `FRE1/FRE2` | 2 | 4 | 3 | 3 | 3 | 2 | 4 | 3 | **56** | 56 | 63 | 64 | `moderate` | `foreman-saas` |
| 154 | [Utrecht](netherlands/utrecht.md) | [Netherlands](netherlands/index.md) | `NL31` | 2 | 1 | 4 | 5 | 3 | 3 | 3 | 5 | **56** | 56 | 62 | 75 | `year-round` | `foreman-saas` |
| 155 | [Galicia](spain/galicia.md) | [Spain](spain/index.md) | `ES11` | 2 | 4 | 3 | 2 | 3 | 3 | 3 | 2 | **56** | 56 | 55 | 55 | `summer-peak` | `low-priority` |
| 156 | [East of England](united-kingdom/east-of-england.md) | [United Kingdom](united-kingdom/index.md) | `TLH` | 2 | 1 | 4 | 4 | 3 | 4 | 5 | 3 | **56** | 53 | 69 | 78 | `year-round` | `foreman-saas` |
| 157 | [West Midlands](united-kingdom/west-midlands.md) | [United Kingdom](united-kingdom/index.md) | `TLG` | 2 | 1 | 4 | 4 | 3 | 4 | 5 | 3 | **56** | 53 | 69 | 78 | `year-round` | `foreman-saas` |
| 158 | [Central Jutland (Region Midtjylland)](denmark/central-jutland.md) | [Denmark](denmark/index.md) | `DK04` | 2 | 2 | 3 | 4 | 4 | 3 | 3 | 3 | **56** | 53 | 59 | 65 | `moderate` | `foreman-saas` |
| 159 | [North Middle Sweden](sweden/north-middle-sweden.md) | [Sweden](sweden/index.md) | `SE31` | 3 | 2 | 3 | 3 | 3 | 3 | 3 | 2 | **56** | 53 | 58 | 58 | `winter-summer-dual` | `owner-managed-niche` |
| 160 | [Capital Region (Höfuðborgarsvæðið)](iceland/capital-region.md) | [Iceland](iceland/index.md) | `IS001` | 2 | 2 | 3 | 5 | 4 | 2 | 2 | 4 | **56** | 53 | 57 | 66 | `year-round` | `foreman-saas` |
| 161 | [Eastern Macedonia and Thrace](greece/eastern-macedonia-and-thrace.md) | [Greece](greece/index.md) | `EL51` | 2 | 4 | 2 | 3 | 3 | 3 | 3 | 2 | **56** | 53 | 54 | 57 | `summer-peak` | `low-priority` |
| 162 | [Thessaly](greece/thessaly.md) | [Greece](greece/index.md) | `EL61` | 2 | 4 | 2 | 3 | 3 | 3 | 3 | 2 | **56** | 53 | 54 | 57 | `summer-peak` | `low-priority` |
| 163 | [Oberland (Upper Country)](liechtenstein/oberland.md) | [Liechtenstein](liechtenstein/index.md) | `LI00-OB` | 2 | 3 | 3 | 5 | 2 | 2 | 1 | 4 | **56** | 53 | 50 | 64 | `moderate` | `low-priority` |
| 164 | [Epirus](greece/epirus.md) | [Greece](greece/index.md) | `EL54` | 2 | 4 | 2 | 3 | 3 | 3 | 2 | 2 | **56** | 53 | 49 | 53 | `summer-peak` | `low-priority` |
| 165 | [Aosta Valley](italy/aosta-valley.md) | [Italy](italy/index.md) | `ITC2` | 2 | 4 | 3 | 3 | 3 | 2 | 1 | 2 | **56** | 53 | 48 | 52 | `winter-summer-dual` | `low-priority` |
| 166 | [Vestlandet (Western Norway)](norway/vestlandet.md) | [Norway](norway/index.md) | `NO0A` | 2 | 2 | 3 | 5 | 4 | 2 | 3 | 2 | **56** | 47 | 62 | 70 | `moderate` | `foreman-saas` |
| 167 | [South-Central (Yuzhen tsentralen)](bulgaria/south-central.md) | [Bulgaria](bulgaria/index.md) | `BG42` | 2 | 5 | 2 | 2 | 2 | 3 | 3 | 2 | **55** | 55 | 51 | 52 | `moderate` | `low-priority` |
| 168 | [Northern Hungary](hungary/northern-hungary.md) | [Hungary](hungary/index.md) | `HU31` | 2 | 5 | 2 | 2 | 2 | 3 | 3 | 2 | **55** | 55 | 51 | 52 | `moderate` | `low-priority` |
| 169 | [Gelderland](netherlands/gelderland.md) | [Netherlands](netherlands/index.md) | `NL22` | 2 | 1 | 4 | 4 | 4 | 3 | 4 | 3 | **55** | 52 | 66 | 72 | `moderate` | `foreman-saas` |
| 170 | [Saxony](germany/saxony.md) | [Germany](germany/index.md) | `DED` | 2 | 3 | 3 | 3 | 4 | 2 | 4 | 4 | **54** | 57 | 63 | 62 | `moderate` | `foreman-saas` |
| 171 | [Schleswig-Holstein](germany/schleswig-holstein.md) | [Germany](germany/index.md) | `DEF0` | 2 | 3 | 3 | 3 | 4 | 2 | 4 | 3 | **54** | 54 | 63 | 62 | `summer-peak` | `adjacent-tourism-first` |
| 172 | [Calabria](italy/calabria.md) | [Italy](italy/index.md) | `ITF6` | 2 | 5 | 2 | 2 | 3 | 2 | 3 | 2 | **54** | 54 | 53 | 50 | `summer-peak` | `low-priority` |
| 173 | [Warmian-Masurian (Warmińsko-Mazurskie)](poland/warmian-masurian.md) | [Poland](poland/index.md) | `PL62` | 2 | 5 | 2 | 2 | 3 | 2 | 3 | 2 | **54** | 54 | 53 | 50 | `summer-peak` | `owner-managed-niche` |
| 174 | [Western Greece](greece/western-greece.md) | [Greece](greece/index.md) | `EL63` | 2 | 4 | 2 | 3 | 2 | 3 | 3 | 3 | **54** | 54 | 52 | 57 | `moderate` | `low-priority` |
| 175 | [La Rioja](spain/la-rioja.md) | [Spain](spain/index.md) | `ES23` | 2 | 4 | 2 | 3 | 2 | 3 | 2 | 3 | **54** | 54 | 47 | 53 | `moderate` | `low-priority` |
| 176 | [Western Estonia](estonia/western-estonia.md) | [Estonia](estonia/index.md) | `EE004` | 3 | 3 | 2 | 2 | 3 | 3 | 1 | 2 | **54** | 54 | 43 | 40 | `summer-peak` | `owner-managed-niche` |
| 177 | [Region Zealand (Region Sjælland)](denmark/zealand.md) | [Denmark](denmark/index.md) | `DK02` | 2 | 2 | 3 | 4 | 3 | 3 | 3 | 3 | **54** | 51 | 57 | 65 | `moderate` | `foreman-saas` |
| 178 | [Agder and Rogaland](norway/agder-and-rogaland.md) | [Norway](norway/index.md) | `NO092/NO0A1` | 2 | 2 | 3 | 4 | 3 | 3 | 3 | 3 | **54** | 51 | 57 | 65 | `moderate` | `foreman-saas` |
| 179 | [Sør-Østlandet](norway/sor-ostlandet.md) | [Norway](norway/index.md) | `NO091/NO08` | 2 | 2 | 3 | 4 | 3 | 3 | 3 | 3 | **54** | 51 | 57 | 65 | `winter-summer-dual` | `foreman-saas` |
| 180 | [Central Greece](greece/central-greece.md) | [Greece](greece/index.md) | `EL64` | 2 | 4 | 2 | 3 | 2 | 3 | 3 | 2 | **54** | 51 | 52 | 57 | `winter-summer-dual` | `low-priority` |
| 181 | [Bremen](germany/bremen.md) | [Germany](germany/index.md) | `DE50` | 2 | 3 | 3 | 4 | 2 | 2 | 3 | 4 | **53** | 53 | 57 | 65 | `year-round` | `low-priority` |
| 182 | [Kuyavian-Pomeranian](poland/kuyavian-pomeranian.md) | [Poland](poland/index.md) | `PL61` | 1 | 5 | 2 | 3 | 2 | 3 | 4 | 3 | **53** | 53 | 55 | 63 | `year-round` | `low-priority` |
| 183 | [Burgenland](austria/burgenland.md) | [Austria](austria/index.md) | `AT11` | 2 | 4 | 2 | 3 | 3 | 2 | 1 | 3 | **53** | 53 | 44 | 47 | `summer-peak` | `low-priority` |
| 184 | [Western Slovakia](slovakia/western-slovakia.md) | [Slovakia](slovakia/index.md) | `SK02` | 1 | 5 | 2 | 3 | 2 | 3 | 4 | 2 | **53** | 50 | 55 | 63 | `year-round` | `low-priority` |
| 185 | [Bourgogne-Franche-Comté](france/bourgogne-franche-comte.md) | [France](france/index.md) | `FRC1/FRC2` | 2 | 4 | 2 | 3 | 3 | 2 | 3 | 2 | **53** | 50 | 54 | 55 | `summer-peak` | `low-priority` |
| 186 | [Podlaskie](poland/podlaskie.md) | [Poland](poland/index.md) | `PL84` | 1 | 5 | 2 | 3 | 2 | 3 | 3 | 2 | **53** | 50 | 50 | 59 | `summer-peak` | `low-priority` |
| 187 | [North (Oesling / Éislek)](luxembourg/north-oesling.md) | [Luxembourg](luxembourg/index.md) | `LU00-N` | 2 | 3 | 2 | 4 | 2 | 3 | 1 | 2 | **53** | 47 | 43 | 54 | `summer-peak` | `low-priority` |
| 188 | [South Iceland and Reykjanes](iceland/south-and-reykjanes.md) | [Iceland](iceland/index.md) | `IS002-S` | 2 | 2 | 2 | 5 | 4 | 2 | 1 | 2 | **53** | 44 | 48 | 57 | `moderate` | `adjacent-tourism-first` |
| 189 | [Subcarpathian (Podkarpackie)](poland/podkarpackie.md) | [Poland](poland/index.md) | `PL82` | 1 | 5 | 2 | 2 | 3 | 3 | 4 | 2 | **52** | 52 | 54 | 56 | `moderate` | `low-priority` |
| 190 | [North-Central (Severen tsentralen)](bulgaria/north-central.md) | [Bulgaria](bulgaria/index.md) | `BG32` | 2 | 5 | 1 | 2 | 2 | 3 | 3 | 2 | **52** | 52 | 47 | 47 | `moderate` | `low-priority` |
| 191 | [Basilicata](italy/basilicata.md) | [Italy](italy/index.md) | `ITF5` | 2 | 5 | 2 | 2 | 2 | 2 | 2 | 2 | **52** | 52 | 46 | 46 | `summer-peak` | `low-priority` |
| 192 | [South West England](united-kingdom/south-west.md) | [United Kingdom](united-kingdom/index.md) | `TLK` | 2 | 1 | 4 | 3 | 4 | 3 | 5 | 2 | **52** | 49 | 68 | 69 | `moderate` | `adjacent-tourism-first` |
| 193 | [Limburg](netherlands/limburg.md) | [Netherlands](netherlands/index.md) | `NL42` | 2 | 1 | 3 | 4 | 4 | 3 | 3 | 3 | **52** | 49 | 57 | 63 | `moderate` | `foreman-saas` |
| 194 | [Nicosia District (RoC)](cyprus/nicosia.md) | [Cyprus](cyprus/index.md) | `CY00-NIC` | 2 | 2 | 3 | 5 | 2 | 2 | 2 | 4 | **52** | 49 | 53 | 66 | `year-round` | `foreman-saas` |
| 195 | [Eastern Slovenia (Vzhodna Slovenija)](slovenia/eastern-slovenia.md) | [Slovenia](slovenia/index.md) | `SI03` | 2 | 3 | 2 | 3 | 3 | 3 | 3 | 2 | **52** | 49 | 52 | 55 | `moderate` | `low-priority` |
| 196 | [Southern](ireland/southern.md) | [Ireland](ireland/index.md) | `IE05` | 2 | 1 | 3 | 4 | 4 | 3 | 4 | 2 | **52** | 46 | 62 | 67 | `moderate` | `foreman-saas` |
| 197 | [East Middle Sweden](sweden/east-middle-sweden.md) | [Sweden](sweden/index.md) | `SE12` | 2 | 2 | 3 | 3 | 3 | 3 | 4 | 3 | **51** | 51 | 59 | 62 | `year-round` | `foreman-saas` |
| 198 | [Western Finland (Länsi-Suomi)](finland/western-finland.md) | [Finland](finland/index.md) | `FI19` | 2 | 2 | 3 | 3 | 3 | 3 | 3 | 3 | **51** | 51 | 54 | 58 | `year-round` | `foreman-saas` |
| 199 | [Trøndelag](norway/trondelag.md) | [Norway](norway/index.md) | `NO06` | 2 | 2 | 3 | 3 | 3 | 3 | 2 | 3 | **51** | 51 | 49 | 54 | `year-round` | `low-priority` |
| 200 | [Zeeland](netherlands/zeeland.md) | [Netherlands](netherlands/index.md) | `NL34` | 3 | 1 | 2 | 3 | 4 | 3 | 2 | 3 | **51** | 51 | 49 | 47 | `summer-peak` | `adjacent-tourism-first` |
| 201 | [Kurzeme](latvia/kurzeme.md) | [Latvia](latvia/index.md) | `LV003` | 2 | 4 | 2 | 2 | 2 | 3 | 2 | 2 | **51** | 51 | 44 | 46 | `summer-peak` | `low-priority` |
| 202 | [Mecklenburg-Vorpommern](germany/mecklenburg-vorpommern.md) | [Germany](germany/index.md) | `DE80` | 2 | 3 | 2 | 3 | 4 | 2 | 3 | 2 | **51** | 48 | 54 | 53 | `summer-peak` | `adjacent-tourism-first` |
| 203 | [Innlandet (Hedmark and Oppland)](norway/hedmark-and-oppland.md) | [Norway](norway/index.md) | `NO02` | 2 | 2 | 3 | 3 | 3 | 3 | 2 | 2 | **51** | 48 | 49 | 54 | `winter-summer-dual` | `low-priority` |
| 204 | [Opole (Opolskie)](poland/opole.md) | [Poland](poland/index.md) | `PL52` | 1 | 5 | 2 | 3 | 1 | 3 | 3 | 2 | **51** | 48 | 48 | 59 | `year-round` | `low-priority` |
| 205 | [Unterland (Lower Country)](liechtenstein/unterland.md) | [Liechtenstein](liechtenstein/index.md) | `LI00-UN` | 2 | 3 | 2 | 5 | 1 | 2 | 1 | 4 | **51** | 48 | 44 | 59 | `year-round` | `low-priority` |
| 206 | [Gozo and Comino](malta/gozo-and-comino.md) | [Malta](malta/index.md) | `MT002` | 2 | 2 | 2 | 5 | 3 | 2 | 1 | 3 | **51** | 45 | 46 | 57 | `summer-peak` | `low-priority` |
| 207 | [Upper Norrland](sweden/upper-norrland.md) | [Sweden](sweden/index.md) | `SE33` | 2 | 2 | 3 | 4 | 3 | 2 | 3 | 1 | **51** | 42 | 57 | 63 | `winter-summer-dual` | `foreman-saas` |
| 208 | [Yorkshire and the Humber](united-kingdom/yorkshire-and-the-humber.md) | [United Kingdom](united-kingdom/index.md) | `TLE` | 2 | 1 | 3 | 3 | 3 | 4 | 5 | 3 | **50** | 50 | 62 | 66 | `year-round` | `foreman-saas` |
| 209 | [North-East (Nord-Est)](romania/north-east.md) | [Romania](romania/index.md) | `RO21` | 1 | 5 | 2 | 2 | 2 | 3 | 4 | 2 | **50** | 50 | 52 | 56 | `moderate` | `low-priority` |
| 210 | [South-West Oltenia](romania/south-west-oltenia.md) | [Romania](romania/index.md) | `RO41` | 1 | 5 | 2 | 2 | 2 | 3 | 4 | 2 | **50** | 50 | 52 | 56 | `moderate` | `low-priority` |
| 211 | [Świętokrzyskie](poland/swietokrzyskie.md) | [Poland](poland/index.md) | `PL72` | 1 | 5 | 2 | 2 | 2 | 3 | 3 | 2 | **50** | 50 | 47 | 52 | `moderate` | `low-priority` |
| 212 | [Região Autónoma dos Açores](portugal/azores.md) | [Portugal](portugal/index.md) | `PT20` | 2 | 4 | 2 | 2 | 3 | 2 | 2 | 2 | **50** | 50 | 46 | 44 | `summer-peak` | `low-priority` |
| 213 | [Southern Estonia](estonia/southern-estonia.md) | [Estonia](estonia/index.md) | `EE008` | 2 | 3 | 2 | 3 | 2 | 3 | 2 | 3 | **50** | 50 | 45 | 51 | `year-round` | `low-priority` |
| 214 | [North Jutland (Region Nordjylland)](denmark/north-jutland.md) | [Denmark](denmark/index.md) | `DK05` | 2 | 2 | 2 | 3 | 4 | 3 | 3 | 2 | **50** | 47 | 52 | 53 | `summer-peak` | `adjacent-tourism-first` |
| 215 | [Scotland](united-kingdom/scotland.md) | [United Kingdom](united-kingdom/index.md) | `TLM` | 2 | 1 | 3 | 3 | 4 | 3 | 5 | 3 | **49** | 49 | 64 | 64 | `moderate` | `adjacent-tourism-first` |
| 216 | [Overijssel](netherlands/overijssel.md) | [Netherlands](netherlands/index.md) | `NL21` | 2 | 1 | 3 | 3 | 4 | 3 | 3 | 3 | **49** | 49 | 54 | 56 | `moderate` | `low-priority` |
| 217 | [Thuringia](germany/thuringia.md) | [Germany](germany/index.md) | `DEG0` | 2 | 3 | 2 | 3 | 3 | 2 | 3 | 3 | **49** | 49 | 52 | 53 | `moderate` | `low-priority` |
| 218 | [Pannonian Croatia](croatia/pannonian-croatia.md) | [Croatia](croatia/index.md) | `HR02` | 1 | 4 | 2 | 3 | 2 | 3 | 3 | 2 | **49** | 46 | 48 | 57 | `moderate` | `low-priority` |
| 219 | [East Midlands](united-kingdom/east-midlands.md) | [United Kingdom](united-kingdom/index.md) | `TLF` | 2 | 1 | 3 | 3 | 2 | 4 | 5 | 3 | **48** | 48 | 60 | 66 | `year-round` | `foreman-saas` |
| 220 | [Southern Finland (Etelä-Suomi)](finland/southern-finland.md) | [Finland](finland/index.md) | `FI1C` | 2 | 2 | 2 | 3 | 3 | 3 | 3 | 3 | **48** | 48 | 50 | 53 | `moderate` | `low-priority` |
| 221 | [Flevoland](netherlands/flevoland.md) | [Netherlands](netherlands/index.md) | `NL23` | 2 | 1 | 3 | 4 | 2 | 3 | 2 | 4 | **48** | 48 | 48 | 59 | `year-round` | `low-priority` |
| 222 | [Central Moravia](czechia/central-moravia.md) | [Czechia](czechia/index.md) | `CZ07` | 1 | 4 | 2 | 2 | 3 | 3 | 3 | 2 | **48** | 48 | 47 | 50 | `moderate` | `low-priority` |
| 223 | [North Aegean](greece/north-aegean.md) | [Greece](greece/index.md) | `EL41` | 2 | 4 | 2 | 2 | 2 | 2 | 1 | 2 | **48** | 48 | 39 | 40 | `summer-peak` | `low-priority` |
| 224 | [Mid-East and Midlands](ireland/mid-east-and-midlands.md) | [Ireland](ireland/index.md) | `IE062/IE063` | 2 | 1 | 3 | 4 | 2 | 3 | 3 | 3 | **48** | 45 | 53 | 63 | `year-round` | `foreman-saas` |
| 225 | [Saarland](germany/saarland.md) | [Germany](germany/index.md) | `DEC0` | 2 | 3 | 2 | 3 | 2 | 2 | 3 | 4 | **47** | 50 | 50 | 53 | `moderate` | `low-priority` |
| 226 | [North and East Finland](finland/north-and-east-finland.md) | [Finland](finland/index.md) | `FI1D` | 2 | 2 | 2 | 3 | 4 | 2 | 3 | 1 | **47** | 41 | 52 | 51 | `winter-summer-dual` | `adjacent-tourism-first` |
| 227 | [Moravia-Silesia](czechia/moravia-silesia.md) | [Czechia](czechia/index.md) | `CZ08` | 1 | 4 | 2 | 2 | 2 | 3 | 3 | 2 | **46** | 46 | 45 | 50 | `moderate` | `low-priority` |
| 228 | [Extremadura](spain/extremadura.md) | [Spain](spain/index.md) | `ES43` | 1 | 4 | 2 | 2 | 2 | 3 | 3 | 2 | **46** | 46 | 45 | 50 | `moderate` | `low-priority` |
| 229 | [Vidzeme](latvia/vidzeme.md) | [Latvia](latvia/index.md) | `LV008` | 1 | 4 | 2 | 2 | 2 | 3 | 2 | 2 | **46** | 46 | 40 | 46 | `summer-peak` | `low-priority` |
| 230 | [Groningen](netherlands/groningen.md) | [Netherlands](netherlands/index.md) | `NL11` | 2 | 1 | 3 | 3 | 2 | 3 | 3 | 3 | **45** | 45 | 50 | 56 | `moderate` | `low-priority` |
| 231 | [Middle Norrland](sweden/middle-norrland.md) | [Sweden](sweden/index.md) | `SE32` | 2 | 2 | 2 | 3 | 3 | 2 | 2 | 2 | **45** | 42 | 45 | 47 | `winter-summer-dual` | `low-priority` |
| 232 | [Wales](united-kingdom/wales.md) | [United Kingdom](united-kingdom/index.md) | `TLL` | 2 | 1 | 3 | 2 | 3 | 3 | 4 | 3 | **44** | 47 | 54 | 53 | `moderate` | `low-priority` |
| 233 | [Saxony-Anhalt](germany/saxony-anhalt.md) | [Germany](germany/index.md) | `DEE0` | 1 | 3 | 2 | 3 | 3 | 2 | 3 | 3 | **44** | 44 | 48 | 53 | `moderate` | `low-priority` |
| 234 | [Northern and Eastern Lithuania](lithuania/northern-and-eastern.md) | [Lithuania](lithuania/index.md) | `LT02-NE` | 1 | 4 | 2 | 2 | 1 | 3 | 3 | 2 | **44** | 44 | 43 | 50 | `moderate` | `low-priority` |
| 235 | [Western Macedonia](greece/western-macedonia.md) | [Greece](greece/index.md) | `EL53` | 1 | 4 | 2 | 2 | 1 | 3 | 2 | 2 | **44** | 44 | 38 | 46 | `moderate` | `low-priority` |
| 236 | [Zemgale](latvia/zemgale.md) | [Latvia](latvia/index.md) | `LV009` | 1 | 4 | 2 | 2 | 1 | 3 | 2 | 2 | **44** | 44 | 38 | 46 | `moderate` | `low-priority` |
| 237 | [Northern and Western](ireland/northern-and-western.md) | [Ireland](ireland/index.md) | `IE04` | 2 | 1 | 3 | 3 | 3 | 2 | 3 | 2 | **44** | 41 | 52 | 54 | `moderate` | `low-priority` |
| 238 | [Friesland](netherlands/friesland.md) | [Netherlands](netherlands/index.md) | `NL12` | 2 | 1 | 2 | 3 | 3 | 3 | 3 | 2 | **44** | 41 | 48 | 51 | `summer-peak` | `low-priority` |
| 239 | [Northern Norway (Nord-Norge)](norway/nord-norge.md) | [Norway](norway/index.md) | `NO07` | 2 | 2 | 2 | 3 | 4 | 1 | 2 | 1 | **44** | 38 | 47 | 45 | `winter-summer-dual` | `adjacent-tourism-first` |
| 240 | [Northeastern Estonia (Ida-Viru)](estonia/northeastern-estonia.md) | [Estonia](estonia/index.md) | `EE00A` | 1 | 4 | 1 | 2 | 2 | 3 | 1 | 2 | **43** | 43 | 31 | 37 | `moderate` | `low-priority` |
| 241 | [North-West (Severozapaden)](bulgaria/north-west.md) | [Bulgaria](bulgaria/index.md) | `BG31` | 1 | 5 | 1 | 2 | 1 | 2 | 3 | 1 | **42** | 39 | 41 | 45 | `moderate` | `low-priority` |
| 242 | [Molise](italy/molise.md) | [Italy](italy/index.md) | `ITF2` | 1 | 5 | 1 | 2 | 1 | 2 | 1 | 1 | **42** | 39 | 31 | 37 | `summer-peak` | `low-priority` |
| 243 | [Latgale](latvia/latgale.md) | [Latvia](latvia/index.md) | `LV005` | 1 | 4 | 1 | 2 | 1 | 3 | 2 | 2 | **41** | 41 | 34 | 41 | `moderate` | `low-priority` |
| 244 | [Åland Islands](finland/aland.md) | [Finland](finland/index.md) | `FI20` | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 2 | **40** | 40 | 35 | 36 | `summer-peak` | `low-priority` |
| 245 | [Central Estonia](estonia/central-estonia.md) | [Estonia](estonia/index.md) | `EE009` | 1 | 3 | 2 | 2 | 1 | 3 | 1 | 2 | **40** | 40 | 31 | 40 | `moderate` | `low-priority` |
| 246 | [North East England](united-kingdom/north-east.md) | [United Kingdom](united-kingdom/index.md) | `TLC` | 1 | 1 | 2 | 2 | 3 | 4 | 4 | 3 | **39** | 42 | 46 | 50 | `year-round` | `low-priority` |
| 247 | [North and East Iceland](iceland/north-and-east.md) | [Iceland](iceland/index.md) | `IS002-NE` | 1 | 2 | 2 | 3 | 3 | 1 | 1 | 1 | **37** | 31 | 36 | 41 | `summer-peak` | `low-priority` |
| 248 | [Northern Ireland](united-kingdom/northern-ireland.md) | [United Kingdom](united-kingdom/index.md) | `TLN` | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 3 | **36** | 39 | 46 | 48 | `moderate` | `low-priority` |
| 249 | [Drenthe](netherlands/drenthe.md) | [Netherlands](netherlands/index.md) | `NL13` | 1 | 1 | 2 | 2 | 3 | 3 | 3 | 2 | **36** | 36 | 41 | 44 | `summer-peak` | `low-priority` |
| 250 | [West Iceland and Westfjords](iceland/west-and-westfjords.md) | [Iceland](iceland/index.md) | `IS002-W` | 1 | 2 | 1 | 4 | 2 | 1 | 1 | 1 | **35** | 26 | 33 | 43 | `summer-peak` | `low-priority` |
| 251 | [Ceuta and Melilla](spain/ceuta-and-melilla.md) | [Spain](spain/index.md) | `ES63/ES64` | 1 | 3 | 1 | 2 | 1 | 1 | 1 | 1 | **31** | 28 | 27 | 31 | `year-round` | `low-priority` |
