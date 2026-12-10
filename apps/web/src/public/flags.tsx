import type { LocaleFlag } from "@plannearby/i18n/locales";
import { useId } from "react";

export type FlagCode = LocaleFlag;

export interface FlagIconProps {
  code: FlagCode;
  className?: string;
}

/** Crisp 4:3 inline SVG flags for all 27 EU and EFTA locales (UK/GB for English). */
export function FlagIcon({ code, className }: FlagIconProps) {
  const uid = useId();
  const clipId = `pn-flag-${code}-${uid}`;

  return (
    <svg
      className={className ? `pn-flag ${className}` : "pn-flag"}
      viewBox="0 0 24 18"
      width="24"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <rect width="24" height="18" rx="2.5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{renderFlagArtwork(code)}</g>
      <rect
        x="0.35"
        y="0.35"
        width="23.3"
        height="17.3"
        rx="2.2"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.18"
        strokeWidth="0.7"
      />
    </svg>
  );
}

function renderFlagArtwork(code: FlagCode) {
  switch (code) {
    case "GB":
      return (
        <>
          <rect width="24" height="18" fill="#012169" />
          <path d="M0 0 L24 18 M24 0 L0 18" stroke="#FFFFFF" strokeWidth="3.6" />
          <path d="M0 0 L12 9 L9.8 9 L0 1.65 Z" fill="#C8102E" />
          <path d="M24 0 L12 9 L12 7.35 L21.8 0 Z" fill="#C8102E" />
          <path d="M24 18 L12 9 L14.2 9 L24 16.35 Z" fill="#C8102E" />
          <path d="M0 18 L12 9 L12 10.65 L2.2 18 Z" fill="#C8102E" />
          <rect x="9.5" y="0" width="5" height="18" fill="#FFFFFF" />
          <rect x="0" y="6.5" width="24" height="5" fill="#FFFFFF" />
          <rect x="10.5" y="0" width="3" height="18" fill="#C8102E" />
          <rect x="0" y="7.5" width="24" height="3" fill="#C8102E" />
        </>
      );

    case "PT":
      return (
        <>
          <rect width="9.6" height="18" fill="#046A38" />
          <rect x="9.6" width="14.4" height="18" fill="#DA291C" />
          <circle cx="9.6" cy="9" r="3.4" fill="#FFE900" stroke="#B89200" strokeWidth="0.4" />
          <path
            d="M8.1 7.1 H11.1 V9.5 C11.1 10.6 10.4 11.3 9.6 11.6 C8.8 11.3 8.1 10.6 8.1 9.5 Z"
            fill="#DA291C"
          />
          <path
            d="M8.7 7.7 H10.5 V9.4 C10.5 10.1 10.1 10.6 9.6 10.8 C9.1 10.6 8.7 10.1 8.7 9.4 Z"
            fill="#FFFFFF"
          />
          <circle cx="9.6" cy="9.2" r="0.55" fill="#003399" />
        </>
      );

    case "BG":
      return (
        <>
          <rect width="24" height="6" fill="#FFFFFF" />
          <rect y="6" width="24" height="6" fill="#00966E" />
          <rect y="12" width="24" height="6" fill="#D62612" />
        </>
      );

    case "CZ":
      return (
        <>
          <rect width="24" height="9" fill="#FFFFFF" />
          <rect y="9" width="24" height="9" fill="#D7141A" />
          <polygon points="0,0 12,9 0,18" fill="#11457E" />
        </>
      );

    case "DK":
      return (
        <>
          <rect width="24" height="18" fill="#C8102E" />
          <rect x="7.5" width="2.6" height="18" fill="#FFFFFF" />
          <rect y="7.7" width="24" height="2.6" fill="#FFFFFF" />
        </>
      );

    case "DE":
      return (
        <>
          <rect width="24" height="6" fill="#000000" />
          <rect y="6" width="24" height="6" fill="#DD0000" />
          <rect y="12" width="24" height="6" fill="#FFCE00" />
        </>
      );

    case "EE":
      return (
        <>
          <rect width="24" height="6" fill="#0072CE" />
          <rect y="6" width="24" height="6" fill="#000000" />
          <rect y="12" width="24" height="6" fill="#FFFFFF" />
        </>
      );

    case "GR":
      return (
        <>
          <rect width="24" height="18" fill="#FFFFFF" />
          <rect y="0" width="24" height="2" fill="#0D5EAF" />
          <rect y="4" width="24" height="2" fill="#0D5EAF" />
          <rect y="8" width="24" height="2" fill="#0D5EAF" />
          <rect y="12" width="24" height="2" fill="#0D5EAF" />
          <rect y="16" width="24" height="2" fill="#0D5EAF" />
          <rect width="10" height="10" fill="#0D5EAF" />
          <rect x="4" width="2" height="10" fill="#FFFFFF" />
          <rect y="4" width="10" height="2" fill="#FFFFFF" />
        </>
      );

    case "ES":
      return (
        <>
          <rect width="24" height="4.5" fill="#AA151B" />
          <rect y="4.5" width="24" height="9" fill="#F1BF00" />
          <rect y="13.5" width="24" height="4.5" fill="#AA151B" />
          <rect x="5.4" y="7.2" width="0.8" height="4.2" fill="#C60B1E" />
          <rect x="9.0" y="7.2" width="0.8" height="4.2" fill="#C60B1E" />
          <path
            d="M6.4 7.3 H8.8 V10.1 C8.8 10.9 8.2 11.4 7.6 11.6 C7.0 11.4 6.4 10.9 6.4 10.1 Z"
            fill="#AA151B"
            stroke="#8B6914"
            strokeWidth="0.35"
          />
          <rect x="7.6" y="7.5" width="1.05" height="1.6" fill="#F1BF00" />
          <ellipse cx="7.6" cy="6.6" rx="1.4" ry="0.65" fill="#AA151B" />
        </>
      );

    case "FR":
      return (
        <>
          <rect width="8" height="18" fill="#002395" />
          <rect x="8" width="8" height="18" fill="#FFFFFF" />
          <rect x="16" width="8" height="18" fill="#ED2939" />
        </>
      );

    case "IE":
      return (
        <>
          <rect width="8" height="18" fill="#169B62" />
          <rect x="8" width="8" height="18" fill="#FFFFFF" />
          <rect x="16" width="8" height="18" fill="#FF883E" />
        </>
      );

    case "HR":
      return (
        <>
          <rect width="24" height="6" fill="#FF0000" />
          <rect y="6" width="24" height="6" fill="#FFFFFF" />
          <rect y="12" width="24" height="6" fill="#171796" />
          <path d="M9.6 5.6 L10.6 4.7 L11.4 5.4 L12 4.6 L12.6 5.4 L13.4 4.7 L14.4 5.6 V6.5 H9.6 Z" fill="#0093DD" />
          <path
            d="M9.6 6.4 H14.4 V10.2 C14.4 11.4 13.3 12.2 12 12.6 C10.7 12.2 9.6 11.4 9.6 10.2 Z"
            fill="#FFFFFF"
            stroke="#171796"
            strokeWidth="0.4"
          />
          <rect x="9.8" y="6.6" width="1.45" height="1.45" fill="#FF0000" />
          <rect x="12.75" y="6.6" width="1.45" height="1.45" fill="#FF0000" />
          <rect x="11.27" y="8.05" width="1.46" height="1.45" fill="#FF0000" />
          <rect x="9.8" y="9.5" width="1.45" height="1.45" fill="#FF0000" />
          <rect x="12.75" y="9.5" width="1.45" height="1.45" fill="#FF0000" />
          <rect x="11.27" y="10.95" width="1.46" height="1.2" fill="#FF0000" />
        </>
      );

    case "IT":
      return (
        <>
          <rect width="8" height="18" fill="#009246" />
          <rect x="8" width="8" height="18" fill="#FFFFFF" />
          <rect x="16" width="8" height="18" fill="#CE2B37" />
        </>
      );

    case "LV":
      return (
        <>
          <rect width="24" height="7.2" fill="#9E3039" />
          <rect y="7.2" width="24" height="3.6" fill="#FFFFFF" />
          <rect y="10.8" width="24" height="7.2" fill="#9E3039" />
        </>
      );

    case "LT":
      return (
        <>
          <rect width="24" height="6" fill="#FDB913" />
          <rect y="6" width="24" height="6" fill="#006A44" />
          <rect y="12" width="24" height="6" fill="#C1272D" />
        </>
      );

    case "HU":
      return (
        <>
          <rect width="24" height="6" fill="#CD2A3E" />
          <rect y="6" width="24" height="6" fill="#FFFFFF" />
          <rect y="12" width="24" height="6" fill="#436F4D" />
        </>
      );

    case "MT":
      return (
        <>
          <rect width="12" height="18" fill="#FFFFFF" />
          <rect x="12" width="12" height="18" fill="#CF142B" />
          <path
            d="M3.1 2.0 H4.5 V3.1 H5.6 V4.5 H4.5 V5.6 H3.1 V4.5 H2.0 V3.1 H3.1 Z"
            fill="#CCCCCC"
            stroke="#CF142B"
            strokeWidth="0.4"
          />
        </>
      );

    case "NL":
      return (
        <>
          <rect width="24" height="6" fill="#AE1C28" />
          <rect y="6" width="24" height="6" fill="#FFFFFF" />
          <rect y="12" width="24" height="6" fill="#21468B" />
        </>
      );

    case "PL":
      return (
        <>
          <rect width="24" height="9" fill="#FFFFFF" />
          <rect y="9" width="24" height="9" fill="#DC143C" />
        </>
      );

    case "RO":
      return (
        <>
          <rect width="8" height="18" fill="#002B7F" />
          <rect x="8" width="8" height="18" fill="#FCD116" />
          <rect x="16" width="8" height="18" fill="#CE1126" />
        </>
      );

    case "SK":
      return (
        <>
          <rect width="24" height="6" fill="#FFFFFF" />
          <rect y="6" width="24" height="6" fill="#0B4EA2" />
          <rect y="12" width="24" height="6" fill="#EE1C25" />
          <path
            d="M5.1 4.8 H10.5 V9.5 C10.5 11.4 9.1 12.7 7.8 13.3 C6.5 12.7 5.1 11.4 5.1 9.5 Z"
            fill="#EE1C25"
            stroke="#FFFFFF"
            strokeWidth="0.7"
          />
          <path
            d="M5.6 10.9 C6.3 10.2 7.1 10.4 7.8 9.9 C8.5 10.4 9.3 10.2 10.0 10.9 C9.6 12.0 8.7 12.7 7.8 13.0 C6.9 12.7 6.0 12.0 5.6 10.9 Z"
            fill="#0B4EA2"
          />
          <path d="M7.8 5.9 V10.3 M6.8 6.9 H8.8 M6.4 8.3 H9.2" stroke="#FFFFFF" strokeWidth="0.85" strokeLinecap="round" />
        </>
      );

    case "SI":
      return (
        <>
          <rect width="24" height="6" fill="#FFFFFF" />
          <rect y="6" width="24" height="6" fill="#005DA4" />
          <rect y="12" width="24" height="6" fill="#ED1C24" />
          <path
            d="M4.6 3.7 H8.6 V6.8 C8.6 8.0 7.6 8.8 6.6 9.2 C5.6 8.8 4.6 8.0 4.6 6.8 Z"
            fill="#005DA4"
            stroke="#ED1C24"
            strokeWidth="0.45"
          />
          <polygon points="5.1,7.5 5.9,6.2 6.6,5.5 7.3,6.2 8.1,7.5" fill="#FFFFFF" />
          <circle cx="6.0" cy="4.8" r="0.35" fill="#FFD700" />
          <circle cx="7.2" cy="4.8" r="0.35" fill="#FFD700" />
          <circle cx="6.6" cy="5.4" r="0.35" fill="#FFD700" />
        </>
      );

    case "FI":
      return (
        <>
          <rect width="24" height="18" fill="#FFFFFF" />
          <rect x="6.8" width="3.8" height="18" fill="#003580" />
          <rect y="7.1" width="24" height="3.8" fill="#003580" />
        </>
      );

    case "SE":
      return (
        <>
          <rect width="24" height="18" fill="#006AA7" />
          <rect x="7" width="3.2" height="18" fill="#FECC02" />
          <rect y="7.4" width="24" height="3.2" fill="#FECC02" />
        </>
      );

    case "NO":
      return (
        <>
          <rect width="24" height="18" fill="#BA0C2F" />
          <rect x="6.5" width="4.4" height="18" fill="#FFFFFF" />
          <rect y="6.8" width="24" height="4.4" fill="#FFFFFF" />
          <rect x="7.6" width="2.2" height="18" fill="#00205B" />
          <rect y="7.9" width="24" height="2.2" fill="#00205B" />
        </>
      );

    case "CH":
      return (
        <>
          <rect width="24" height="18" fill="#DA291C" />
          <rect x="10.2" y="3.6" width="3.6" height="10.8" fill="#FFFFFF" />
          <rect x="6.6" y="7.2" width="10.8" height="3.6" fill="#FFFFFF" />
        </>
      );

    case "IS":
      return (
        <>
          <rect width="24" height="18" fill="#02529C" />
          <rect x="6.5" width="4.4" height="18" fill="#FFFFFF" />
          <rect y="6.8" width="24" height="4.4" fill="#FFFFFF" />
          <rect x="7.6" width="2.2" height="18" fill="#DC1E35" />
          <rect y="7.9" width="24" height="2.2" fill="#DC1E35" />
        </>
      );
  }
}
