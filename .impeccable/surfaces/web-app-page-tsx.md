---
version: 1
slug: "web-app-page-tsx"
primary_target: "apps/web/app/page.tsx"
related_targets: ["apps/web/components/Card.tsx","apps/web/components/Reel.tsx","apps/web/app/curtidos/page.tsx","apps/web/app/perfil/page.tsx"]
---

Scope: the feed (Hoje + category reels), plus Curtidos, Perfil and Login sharing its shell. Mode: Operate.

Audience and job: one Portuguese-speaking reader on a phone in short gaps, often at night; rate one item per category each morning in a flick, keep going only if they want.

Grounded list (resonance order): 1 banca de jornal wall of clipped covers; 2 literatura de cordel on strings; 3 cinema ticket stub; 4 clipping scrapbook; 5 library card catalogue; 6 cassette J-card; 7 cartaz de feira (fluorescent price placards, black marker). Assigned: 7.
Challengers: midnight transit diagram (declined; kept: one colour per line everywhere, the active line burns brightest -> category colour owns tab, progress segment and placard); character goods catalog (declined; kept: finite ranked roster -> digest is finite and counted); metro typographic tiles (competitive on product clarity, declined on audience; kept: chrome deleted, type is the interface); orienteering map (declined; kept: course layer never edits terrain -> rating marks sit over content, never restyle it); boarding pass/gate board (declined; kept: change state holds until noticed -> undo toast holds); emission-line rail (declined; kept: state by form not hue -> liked = marker ring, disliked = strike).

## Direction contract

THESIS: Every item is a fluorescent placard taped to a black stall: the headline set huge in condensed black ink on its category's colour. Refuses the TikTok-clone of grey chrome and white icons over a photo.
OWN-WORLD: Ink-black ground #0b0b0a, paper-white #f2efe6 chrome text, four fluorescent placard fields (news yellow #f5d63d, paper lime #b8f03c, video pink #ff5aa8, book pool-blue #6fd6ff) that own whole screens; black ink on placards. Archivo variable only: wdth 62 / 900 for headlines, wdth 75 for passages, wdth 100 for UI. Round 48px rail buttons tinted from ink, 2px rounded strokes.
STORY: Open, see "Hoje" with four coloured story segments; read the placard, swipe right (marker ring + GOSTEI) or left (strike + PASSO), double-tap for the ring burst; the digest ends with a count; tabs give each category's infinite reel.
FIRST VIEWPORT: Story segments top (4px, category colours), text tabs under them, full-height placard (or photo with placard caption band) with 50px condensed headline bottom-left, summary and source line beneath, action rail right at 48px, bottom nav (Início, Curtidos, Perfil) 72px. Primary action: swipe/Gostei button on the rail.
FORM: cartaz de feira, position 7 of 7; seed:f5e298ab1aef2375. Signature move: the marker ring drawn around GOSTEI (stroke-dashoffset draw) on like, a strike for PASSO.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
