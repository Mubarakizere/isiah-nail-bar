import React from "react";

export type SanctuaryLoaderVariant = "page" | "section" | "card" | "inline";
export type SanctuaryLoaderTone = "sanctuary" | "dark" | "admin";

interface SanctuaryOrbProps {
  size?: "sm" | "md" | "lg";
  tone?: SanctuaryLoaderTone;
  className?: string;
}

interface SanctuaryLoaderProps {
  variant?: SanctuaryLoaderVariant;
  tone?: SanctuaryLoaderTone;
  fullScreen?: boolean;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  className?: string;
}

const ORB_SIZES = {
  sm: { box: "h-10 w-10", inner: "inset-1.5", svg: "h-4 w-4" },
  md: { box: "h-16 w-16", inner: "inset-2", svg: "h-7 w-7" },
  lg: { box: "h-20 w-20", inner: "inset-2.5", svg: "h-9 w-9" },
} as const;

const TONE_STYLES = {
  sanctuary: {
    pageBg: "bg-[#FAF7F2] text-[#221C1A]",
    cardSurface: "bg-white/95 border-[#E5DFD5] shadow-[0_14px_40px_-14px_rgba(34,28,26,0.08)]",
    inlineSurface: "bg-white border-[#E5DFD5] text-[#5C5550] shadow-2xs",
    aura: "bg-[#B8975A]/15",
    outerRing: "border-[#B8975A]/25",
    trackStroke: "rgba(184, 151, 90, 0.16)",
    primaryArc: "#B8975A",
    secondaryArc: "#C4847A",
    medallion: "bg-gradient-to-b from-white to-[#FAF7F2] border-[#B8975A]/30 shadow-[0_6px_18px_-6px_rgba(184,151,90,0.35)]",
    crestColor: "text-[#9A7B4C]",
    eyebrow: "text-[#9A7B4C]",
    title: "font-serif font-normal text-[#221C1A]",
    subtitle: "text-[#756E67]",
    trackBar: "bg-[#E6DEC8]",
    sheenBar: "from-transparent via-[#B8975A] to-transparent",
  },
  dark: {
    pageBg: "bg-[#181514] text-[#FAF7F2]",
    cardSurface: "bg-white/[0.04] border-white/10 shadow-2xl backdrop-blur-md",
    inlineSurface: "bg-white/5 border-white/10 text-white/80",
    aura: "bg-[#B8975A]/20",
    outerRing: "border-[#E8C99B]/20",
    trackStroke: "rgba(255, 255, 255, 0.12)",
    primaryArc: "#E8C99B",
    secondaryArc: "#C4847A",
    medallion: "bg-gradient-to-b from-[#2A2320] to-[#1A1614] border-[#B8975A]/35 shadow-[0_8px_24px_-6px_rgba(184,151,90,0.35)]",
    crestColor: "text-[#E8C99B]",
    eyebrow: "text-[#B8975A]",
    title: "font-serif font-normal text-white",
    subtitle: "text-white/65",
    trackBar: "bg-white/10",
    sheenBar: "from-transparent via-[#E8C99B] to-transparent",
  },
  admin: {
    pageBg: "bg-gray-50 text-gray-900",
    cardSurface: "bg-white border-gray-200 shadow-xs",
    inlineSurface: "bg-white border-gray-200 text-gray-600 shadow-2xs",
    aura: "bg-[#B8975A]/12",
    outerRing: "border-gray-300/80",
    trackStroke: "rgba(17, 24, 39, 0.1)",
    primaryArc: "#B8975A",
    secondaryArc: "#1F2937",
    medallion: "bg-gradient-to-b from-white to-gray-50 border-gray-200 shadow-xs",
    crestColor: "text-[#9A7B4C]",
    eyebrow: "text-gray-400",
    title: "font-sans font-semibold text-gray-900 tracking-tight",
    subtitle: "text-gray-500",
    trackBar: "bg-gray-200",
    sheenBar: "from-transparent via-[#B8975A] to-transparent",
  },
} as const;

export function SanctuaryOrb({
  size = "lg",
  tone = "sanctuary",
  className = "",
}: SanctuaryOrbProps) {
  const s = ORB_SIZES[size];
  const t = TONE_STYLES[tone];

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${s.box} ${className}`}
      aria-hidden="true"
    >
      {/* Ambient radial halo */}
      <span className={`absolute -inset-2.5 rounded-full blur-xl animate-pulse-glow ${t.aura}`} />

      {/* Outer dashed hairline orbit */}
      <span
        className={`absolute -inset-1.5 rounded-full border border-dashed animate-sanctuary-orbit-slow ${t.outerRing}`}
      />

      {/* Precision dual-tone rotating SVG arc */}
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className="absolute inset-0 h-full w-full animate-sanctuary-orbit"
      >
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke={t.trackStroke}
          strokeWidth="1.5"
        />
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke={t.primaryArc}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeDasharray="64 182"
          transform="rotate(-90 32 32)"
        />
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke={t.secondaryArc}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeOpacity="0.65"
          strokeDasharray="22 182"
          strokeDashoffset="-76"
          transform="rotate(-90 32 32)"
        />
      </svg>

      {/* Center medallion with Isaiah Nail Bar monogram crest */}
      <div
        className={`absolute ${s.inner} flex items-center justify-center`}
      >
        <div
          className={`flex h-full w-full items-center justify-center rounded-full border ${t.medallion}`}
        >
          <svg
            viewBox="0 0 40 40"
            fill="none"
            className={`${s.svg} ${t.crestColor} animate-sanctuary-breathe`}
          >
            {/* Outer crescent sweep */}
            <path
              d="M10.5 11.5C14.5 5.8 25 4.8 30.5 11.5C35 17.5 32.5 27.5 24.5 30.8"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
            />
            {/* Stylized I pillar */}
            <path
              d="M14.5 12V22.2"
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
            />
            {/* Graceful S ribbon & lower infinity curve */}
            <path
              d="M22.2 12.6C19.8 10.6 16.6 12.4 17.5 15.2C18.5 18.1 24.2 19.1 23.3 24.2C22.4 28.9 14.3 30.9 11.8 27.6C9.9 25 13.7 22.6 18.5 24.2C21.8 25.3 26.2 28.2 30.2 29.8"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Signature 4-point atelier sparkle */}
            <path
              d="M26.2 13.7Q26.2 16.5 29 16.5Q26.2 16.5 26.2 19.3Q26.2 16.5 23.4 16.5Q26.2 16.5 26.2 13.7Z"
              fill="currentColor"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

export default function SanctuaryLoader({
  variant = "section",
  tone = "sanctuary",
  fullScreen = true,
  eyebrow = "Isaiah Nail Bar · Kigali",
  title = "Preparing your sanctuary",
  subtitle = "Beauty · Precision · Luxury",
  className = "",
}: SanctuaryLoaderProps) {
  const t = TONE_STYLES[tone];

  if (variant === "inline") {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-3 rounded-2xl border px-4 py-3 text-xs ${t.inlineSurface} ${className}`}
      >
        <SanctuaryOrb size="sm" tone={tone} />
        <div className="min-w-0">
          <p className="font-medium leading-snug">{title}</p>
          {subtitle && (
            <p className={`text-[11px] leading-snug ${t.subtitle}`}>{subtitle}</p>
          )}
        </div>
      </div>
    );
  }

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="relative flex flex-col items-center text-center"
    >
      <SanctuaryOrb size={variant === "page" ? "lg" : "md"} tone={tone} />

      {eyebrow && (
        <span
          className={`mt-6 text-[10px] font-semibold uppercase tracking-[0.28em] ${t.eyebrow}`}
        >
          {eyebrow}
        </span>
      )}

      <p
        className={`mt-2 ${
          variant === "page" ? "text-xl sm:text-2xl" : "text-lg sm:text-xl"
        } ${t.title}`}
      >
        {title}
      </p>

      {/* Delicate animated gold shimmer bar */}
      <div
        className={`mt-4 h-[1.5px] w-32 overflow-hidden rounded-full ${t.trackBar}`}
        aria-hidden="true"
      >
        <div
          className={`h-full w-1/2 bg-gradient-to-r ${t.sheenBar} animate-sanctuary-sheen`}
        />
      </div>

      {subtitle && (
        <p className={`mt-3 text-xs tracking-wide ${t.subtitle}`}>{subtitle}</p>
      )}
    </div>
  );

  if (variant === "card") {
    return (
      <div
        className={`rounded-3xl border px-6 py-14 sm:p-16 flex items-center justify-center ${t.cardSurface} ${className}`}
      >
        {content}
      </div>
    );
  }

  if (variant === "page") {
    return (
      <main
        className={`${
          fullScreen
            ? "fixed inset-0 z-50 min-h-[100dvh]"
            : "relative min-h-[68vh] flex-1"
        } flex w-full items-center justify-center overflow-x-hidden overflow-y-auto px-5 py-12 ${t.pageBg} ${className}`}
      >
        {/* Subtle atmospheric center glow */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl ${t.aura}`}
        />
        <div className="relative z-10 my-auto w-full max-w-md">{content}</div>
      </main>
    );
  }

  return (
    <div
      className={`flex min-h-[40vh] w-full items-center justify-center px-5 py-20 sm:py-24 ${className}`}
    >
      {content}
    </div>
  );
}
