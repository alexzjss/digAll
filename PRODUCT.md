# digAll

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One curious reader (the owner), Portuguese-speaking, who wants a short, personal daily dose of the world without opening ten apps. They use it on the phone in short gaps (commute, coffee, before sleep) and sometimes at a desktop. Their job: see one good thing of each kind today, rate it in a flick, and keep going only if they want more.

## Product Purpose

digAll collects news, research papers, YouTube videos and book passages every morning, ranks them against what the reader likes, and serves them as a vertical feed. Each day starts with a digest of one item per category; after that each category is an infinite feed. Success: the reader opens it daily, rates most of what they see, and the ranking visibly gets better.

## Positioning

A personal recommender that learns from explicit swipes, mixing four formats that normally live in four different apps (a news reader, arXiv, YouTube, a book of quotes) into one finite daily ritual plus an optional infinite tail. It does not optimise for time spent; the digest ends.

## Operating Context

- Daily GitHub Actions run (~6h) fetches sources, embeds them, ranks per user and writes the digest; optional web push notification.
- Phone-first PWA, installed to the home screen; desktop with keyboard shortcuts (j/k, l/h, enter, o).
- Gestures: vertical scroll = next item, swipe right = like, swipe left = dislike, tabs switch category.
- Reading happens either in the in-app sheet (summary/passage) or by opening the original.

## Capabilities and Constraints

- Next.js 15 app router, React 19, Framer Motion, Supabase (auth by magic link, Postgres + pgvector, RLS).
- Item fields: kind (news | paper | video | book), title, summary, author, source, published_at, image_url (often missing for papers, sometimes for news), url. Videos are YouTube (thumbnail derivable from id). Books: Gutenberg passages and quote API, with cover when available.
- Music: 1–3 Spotify tracks a day (profile setting, 0 turns it off) ride at the end of the daily digest as `kind='music'` items. They are not a category: no tab, no infinite feed, and their ratings only teach musical taste. Optional Spotify connection (top artists in, liked tracks out to a private "digAll" playlist); the player is Spotify's own embed.
- Pages: feed (Hoje + 4 categories), Curtidos (liked list), Perfil (about, topics, avoid, categories, push), Login.
- Ratings: like / dislike / undo; events: view time, expand, click/dwell.
- UI copy is Brazilian Portuguese.

## Brand Commitments

- Name "digAll". No logo asset beyond the current 4-square mark, which may be replaced.
- Interaction model inspired by TikTok/Reels/Instagram (user request): full-screen vertical items, side action rail, double-tap like, stories-style progress for the digest. Inspiration only: no copied branding, colours or assets of those apps.

## Evidence on Hand

- Real content comes only from the pipeline at runtime. No testimonials, metrics or screenshots of real usage exist; do not invent them.

## Product Principles

1. The digest is finite: show progress and a real end.
2. Rating must cost one gesture and be undoable.
3. Each format reads as itself: news as a headline over a photo, a paper as an abstract, a video as a playable frame, a book as a passage.
4. Never fake content when an image is missing; design the empty-image state.
5. Learning is visible: the reader understands that swipes teach the feed.

## Accessibility & Inclusion

Every gesture has a button and keyboard equivalent; respect prefers-reduced-motion; text contrast WCAG AA on photo backgrounds.
