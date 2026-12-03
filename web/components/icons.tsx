// Ícones desenhados em SVG, mesmo traço (1.75) e grade 24×24.
import type { Kind } from "@/lib/supabase";

type P = { size?: number; filled?: boolean };
const base = (size = 22) => ({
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
export const BookIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z" /><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z" /></svg>
);
export const SunIcon = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
export const HeartIcon = ({ size, filled }: P) => (
  <svg {...base(size)} fill={filled ? "currentColor" : "none"}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
);
export const XIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const ExternalIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);
export const ReadIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M5 6h14M5 10h14M5 14h10M5 18h7" /></svg>
);
export const PlayIcon = ({ size }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" /></svg>
);
export const UserIcon = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
);
export const ChevronDown = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 9l6 6 6-6" /></svg>
);

export const KIND: Record<Kind, { label: string; tab: string; Icon: (p: P) => React.ReactElement }> = {
  news: { label: "Notícia", tab: "Notícias", Icon: NewsIcon },
  paper: { label: "Paper", tab: "Papers", Icon: PaperIcon },
  video: { label: "Vídeo", tab: "Vídeos", Icon: VideoIcon },
  book: { label: "Livro", tab: "Livros", Icon: BookIcon },
};
