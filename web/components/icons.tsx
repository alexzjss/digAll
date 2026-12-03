// Ícones desenhados em SVG, mesmo traço (1.75) e grade 24×24.
type P = { size?: number };
const base = (size = 18) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.75, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
});

export const PaperIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M10 12h5M10 16h5" /></svg>
);
export const NewsIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 5h12v14H6a2 2 0 0 1-2-2z" /><path d="M16 9h4v8a2 2 0 0 1-2 2h-2" /><path d="M7 9h6M7 13h6" /></svg>
);
export const VideoIcon = ({ size }: P) => (
  <svg {...base(size)}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9.5v5l4.5-2.5z" /></svg>
);
export const PostIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M5 5h14v10H10l-5 4z" /></svg>
);
export const ThumbUp = ({ size }: P) => (
  <svg {...base(size)}><path d="M7 11v9H4v-9z" /><path d="M7 11l4-7c1.5 0 2.5 1 2.2 2.6L12.8 9H19a2 2 0 0 1 2 2.3l-1 6A2 2 0 0 1 18 19H7" /></svg>
);
export const ThumbDown = ({ size }: P) => (
  <svg {...base(size)}><path d="M7 13V4H4v9z" /><path d="M7 13l4 7c1.5 0 2.5-1 2.2-2.6L12.8 15H19a2 2 0 0 0 2-2.3l-1-6A2 2 0 0 0 18 5H7" /></svg>
);
export const ExternalIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);

export const KIND = {
  paper: { label: "Paper", Icon: PaperIcon },
  news: { label: "Notícia", Icon: NewsIcon },
  video: { label: "Vídeo", Icon: VideoIcon },
  post: { label: "Post", Icon: PostIcon },
} as const;
