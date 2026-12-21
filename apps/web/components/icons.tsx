// Ícones desenhados em SVG: grade 24×24, traço 2, pontas arredondadas (mesmo desenho do canvas de ícones).
import type { ItemKind } from "@digall/core";

type P = { size?: number; filled?: boolean };
const base = (size = 24) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
});

export const TodayIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 4h3M10.5 4h3M17 4h3" /><rect x="4" y="8" width="16" height="12" rx="2.5" /><path d="M8 13h8M8 16.5h5" /></svg>
);
export const ExploreIcon = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="m15.7 8.3-2.1 5.3-5.3 2.1 2.1-5.3z" /></svg>
);
export const NewsIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 5h12v14H6a2 2 0 0 1-2-2z" /><path d="M16 9h4v8a2 2 0 0 1-2 2h-2" /><path d="M7 9h6M7 13h6M7 16h3" /></svg>
);
export const PaperIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /><path d="M9 12h6M9 16h6" /></svg>
);
export const VideoIcon = ({ size }: P) => (
  <svg {...base(size)}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9.5v5l4.5-2.5z" /></svg>
);
export const BookIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 6.5C10 5 7 4.5 4 4.5v13c3 0 6 .5 8 2 2-1.5 5-2 8-2v-13c-3 0-6 .5-8 2z" /><path d="M12 6.5v13" /></svg>
);
export const MusicIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></svg>
);
export const FlameIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 22a7 7 0 0 1-7-7c0-3.6 2.1-6.3 4.7-8.8.4 2.3 1.4 3.5 2.6 4.3C13.5 7.6 14 4.8 13.7 2 17 5 19 8.7 19 15a7 7 0 0 1-7 7z" /><path d="M12 22a3 3 0 0 1-3-3c0-1.8 1.5-3.2 3-4.4 1.5 1.2 3 2.6 3 4.4a3 3 0 0 1-3 3z" /></svg>
);
export const HeartIcon = ({ size, filled }: P) => (
  <svg {...base(size)} fill={filled ? "currentColor" : "none"}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
);
export const XIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const ReadIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 6h16M4 10.5h16M4 15h10M4 19.5h7" /></svg>
);
export const ExternalIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);
export const SavedIcon = ({ size, filled }: P) => (
  <svg {...base(size)} fill={filled ? "currentColor" : "none"}><path d="M6 3h12v18l-6-4.5L6 21z" /></svg>
);
export const UserIcon = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></svg>
);
export const ShareIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5" /><path d="M8 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2" /></svg>
);
export const PeopleIcon = ({ size }: P) => (
  <svg {...base(size)}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.5-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.8 3 2.6 3.5 5.2" /></svg>
);
export const PinIcon = ({ size, filled }: P) => (
  <svg {...base(size)} fill={filled ? "currentColor" : "none"}><path d="M9 3h6l-1 6 4 4H6l4-4z" /><path d="M12 13v8" /></svg>
);
export const SendIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M21 3L10 14" /><path d="M21 3l-7 18-4-7-7-4z" /></svg>
);
export const LinkIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
);
export const BackIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M15 5l-7 7 7 7" /></svg>
);
export const UndoIcon = ({ size }: P) => (
  <svg {...base(size)}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);
export const PlayIcon = ({ size }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" /></svg>
);

/** A marca do app: três cartões em leque. */
export const Mark = ({ size = 32 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="170 150 700 700" aria-hidden="true">
    <rect x="322" y="250" width="380" height="520" rx="52" fill="var(--book)" transform="rotate(-16 512 530)" />
    <rect x="322" y="250" width="380" height="520" rx="52" fill="var(--paper-c)" transform="rotate(-5 512 530)" />
    <g transform="translate(36 -6) rotate(9 512 530)">
      <rect x="322" y="250" width="380" height="520" rx="52" fill="var(--news)" />
      <rect x="380" y="330" width="264" height="56" rx="12" fill="var(--ink)" />
      <rect x="380" y="414" width="196" height="56" rx="12" fill="var(--ink)" />
    </g>
  </svg>
);

export const KIND: Record<ItemKind, { label: string; tab: string; Icon: (p: P) => React.ReactElement }> = {
  news: { label: "Notícia", tab: "Notícias", Icon: NewsIcon },
  paper: { label: "Paper", tab: "Papers", Icon: PaperIcon },
  video: { label: "Vídeo", tab: "Vídeos", Icon: VideoIcon },
  book: { label: "Livro", tab: "Livros", Icon: BookIcon },
  music: { label: "Música", tab: "Música", Icon: MusicIcon },
};
