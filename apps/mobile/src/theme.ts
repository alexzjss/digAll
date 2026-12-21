export const colors = {
  ink: "#000000",
  surface: "#0E0E10",
  raised: "#17181D",
  line: "rgba(255,255,255,0.12)",
  text: "#FFFFFF",
  muted: "rgba(255,255,255,0.70)",
  faint: "rgba(255,255,255,0.48)",
  news: "#FF4D4D",
  paper: "#7C5CFF",
  video: "#FFB800",
  book: "#2ED3A0",
  music: "#1DB954",
};

export const categoryColors = {
  news: colors.news,
  paper: colors.paper,
  video: colors.video,
  book: colors.book,
  music: colors.music,
} as const;

export const categoryLabels = {
  news: { short: "Notícias", singular: "Notícia" },
  paper: { short: "Papers", singular: "Paper" },
  video: { short: "Vídeos", singular: "Vídeo" },
  book: { short: "Livros", singular: "Livro" },
  music: { short: "Música", singular: "Música" },
} as const;
