import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName = "home" | "explore" | "heart" | "people" | "profile" | "flame" | "pass" | "read" | "send" | "close" | "play";

export function Icon({
  name,
  size = 24,
  color,
  filled = false,
}: {
  name: IconName;
  size?: number;
  color: string;
  filled?: boolean;
}) {
  return (
    <Svg
      accessibilityElementsHidden
      fill="none"
      height={size}
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
      width={size}
    >
      {name === "home" ? (
        <>
          <Path d="M4 4h3M10.5 4h3M17 4h3" />
          <Rect height="12" rx="2.5" width="16" x="4" y="8" />
          <Path d="M8 13h8M8 16.5h5" />
        </>
      ) : name === "explore" ? (
        <>
          <Circle cx="12" cy="12" r="9" />
          <Path d="m15.7 8.3-2.1 5.3-5.3 2.1 2.1-5.3z" />
        </>
      ) : name === "heart" ? (
        <Path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={filled ? color : "none"} />
      ) : name === "people" ? (
        <>
          <Circle cx="9" cy="8" r="3.5" />
          <Path d="M2.5 20c.8-3.6 3.5-5.5 6.5-5.5s5.7 1.9 6.5 5.5M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.8 3 2.6 3.5 5.2" />
        </>
      ) : name === "profile" ? (
        <>
          <Circle cx="12" cy="8" r="4" />
          <Path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" />
        </>
      ) : name === "flame" ? (
        <>
          <Path d="M12 22a7 7 0 0 1-7-7c0-3.6 2.1-6.3 4.7-8.8.4 2.3 1.4 3.5 2.6 4.3C13.5 7.6 14 4.8 13.7 2 17 5 19 8.7 19 15a7 7 0 0 1-7 7z" />
          <Path d="M12 22a3 3 0 0 1-3-3c0-1.8 1.5-3.2 3-4.4 1.5 1.2 3 2.6 3 4.4a3 3 0 0 1-3 3z" />
        </>
      ) : name === "pass" ? (
        <Path d="m6 9 6 6 6-6" />
      ) : name === "read" ? (
        <Path d="M4 6h16M4 10.5h16M4 15h10M4 19.5h7" />
      ) : name === "send" ? (
        <>
          <Path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />
        </>
      ) : name === "close" ? (
        <Path d="m6 6 12 12M18 6 6 18" />
      ) : (
        <Path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" fill={color} stroke="none" />
      )}
    </Svg>
  );
}
