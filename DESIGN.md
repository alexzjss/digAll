---
name: digAll
description: Cartaz de feira. Cada item é uma placa fluorescente presa numa banca preta.
colors:
  ink: "#0b0b0a"
  ink-raised: "#161613"
  ink-line: "#22211d"
  paper-white: "#f2efe6"
  paper-muted: "#bdb8aa"
  paper-faint: "#8d897e"
  placard-news: "#f5d63d"
  placard-paper: "#b8f03c"
  placard-video: "#ff5aa8"
  placard-book: "#6fd6ff"
typography:
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(42px, 12vw, 68px)"
    fontWeight: 900
    lineHeight: 0.92
    letterSpacing: "-0.02em"
  passage:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(26px, 7.2vw, 34px)"
    fontWeight: 700
    lineHeight: 1.14
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.01em"
rounded:
  tag: "6px"
  tile: "12px"
  card: "16px"
  sheet: "20px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "22px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.pill}"
    height: "48px"
  rail-button:
    size: "48px"
    rounded: "{rounded.pill}"
  category-link:
    backgroundColor: "{colors.placard-news}"
    textColor: "{colors.ink}"
    rounded: "{rounded.tile}"
    height: "64px"
  input:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.tile}"
    padding: "14px 16px"
---

# digAll design system

## Overview

The feed is a vertical reel of placards. A placard is a whole screen in its category's fluorescent colour, with the headline set huge in condensed black ink. When an item has a photo, the photo bleeds to the edges and the headline sits in a smaller placard tag above it. Chrome is kept to ink-black: text tabs, a story-progress bar, a side rail and a bottom navigation bar (a left column on desktop). The colour belongs to the content, never to the chrome.

The interaction model borrows from TikTok, Reels and Instagram:

- Vertical scroll moves to the next item.
- Swipe right means *gostei*; swipe left means *passo*.
- Double-tap also likes.
- The daily digest shows story segments.
- Curtidos is a three-column grid.

The look borrows from none of them.

## Colors

- **Ink** (`ink`) is the stall. It is the ground of every screen, nav and topbar. `ink-raised` is for loading cards, inputs, end cards and tile backs. `ink-line` is the only hairline.
- **Paper-white** (`paper-white`) is chrome text and the reading sheet's ground. It has muted and faint steps for secondary text.
- **Four placard colours**, one per category, own whole screens: news yellow, papers lime, video pink, book pool-blue. Each colour also marks its own tab underline, story segment, filter chip, recap row and category link. Never use a placard colour for an action that does not belong to that category.
- Text on a placard is always ink; on a photo it is paper-white.

## Typography

One family: Archivo variable (wght 100–900, wdth 62–125), self-hosted in `web/public/fonts`.

| Width | Weight | Use |
|---|---|---|
| 62% | 900 | Headlines, page titles, category links, the GOSTEI / PASSO stamps |
| 75% | 700 | Book passages and tile titles |
| 100% | 500–800 | UI text, summaries, meta |

Headlines step down a size (`title-mid`, `title-long`) when the title is long or has a long word, and are never clipped.

## Layout

- **Mobile:** the topbar (story segments and tabs) sits above a full-height reel, with the bottom nav at 60px. Each slide holds one 16px-radius card, inset 6px from the stall.
- **Text and rail:** text sits bottom-left. The action rail sits bottom-right: four 48px dots with labels. Content keeps an 84px right gutter for the rail.
- **Desktop (≥900px):** a 232px left nav. The card is a 9:16 column, and the rail moves outside it, to the right.

## Elevation & Depth

Flat placards. Shadows appear only on floating things:

- the photo's placard tag: `0 6px 18px` at 35%
- the play button
- the toast: `0 10px 30px` at 45%

## Shapes

- Cards: 16px corners.
- Tiles, category links and inputs: 12px.
- Placard tags and the "descoberta" sticker: 6px, slightly rotated.
- Pills are for buttons, filters and rail dots only.

## Components

- **Card:** has a placard, photo, video or book surface. The video surface shows a 16:9 frame that bleeds off the left edge on mobile.
- **Stamp:** a marker ring drawn around GOSTEI, or a strike drawn through PASSO. It is drawn by `pathLength` as the card is dragged.
- **Burst:** on double-tap, a ring and a heart drawn at the tap point.
- **Story segments:** in each item's category colour; filled once the item has been seen or rated.
- **Recap rows:** on the digest end card.
- **Category links:** placard-coloured tiles.
- **Curtidos grid:** three columns at 3:4.
- **Reading sheet:** a paper-white sheet with a band in the category colour.
- **Toast:** paper-white, with an ink *Desfazer* button.

## Do's and Don'ts

- Do let the placard colour fill the screen; don't shrink it to an accent chip.
- Do keep every gesture mirrored by a button and a key.
- Don't add a label above a headline; meta goes below the title.
- Don't use glass, gradient text or decorative blur. The only gradient is the photo scrim.
- Don't invent images for items without one; the placard *is* the empty-image state.
