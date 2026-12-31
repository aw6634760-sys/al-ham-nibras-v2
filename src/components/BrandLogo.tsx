import React, {useId} from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * Custom inline vector SVG logo for Al-Ham Nibras:
 * Emerald green shield, open book, golden-green fountain pen nib, and green star spark.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({size = 36, className = ''}) => {
  const uid = useId().replace(/:/g, '');
  const shieldId = `nh-shield-${uid}`;
  const nibId = `nh-nib-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-label="Al-Ham Nibras Logo"
      role="img"
    >
      <defs>
        <linearGradient id={shieldId} x1="20" y1="10" x2="108" y2="118" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient id={nibId} x1="64" y1="26" x2="64" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EAB308" />
          <stop offset="55%" stopColor="#84CC16" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      {/* Emerald Shield */}
      <path
        d="M64 8L108 24V60C108 87.5 89.2 108.6 64 119C38.8 108.6 20 87.5 20 60V24L64 8Z"
        fill={`url(#${shieldId})`}
      />
      <path
        d="M64 15L101 28.5V60C101 83.2 85.2 101.4 64 111C42.8 101.4 27 83.2 27 60V28.5L64 15Z"
        stroke="#A7F3D0"
        strokeWidth="2"
        strokeOpacity="0.55"
      />
      {/* Open Book */}
      <path
        d="M35 62C44 58.5 55 60 64 66C73 60 84 58.5 93 62V86C84 82.5 73 84 64 90C55 84 44 82.5 35 86V62Z"
        fill="#FFFFFF"
      />
      <path d="M64 66V90" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" />
      <path
        d="M42 69.5C47.5 68.3 53.2 69.2 58 71.8M42 76C47.5 74.8 53.2 75.7 58 78.3M86 69.5C80.5 68.3 74.8 69.2 70 71.8M86 76C80.5 74.8 74.8 75.7 70 78.3"
        stroke="#D1FAE5"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Golden-Green Fountain Pen Nib */}
      <path
        d="M64 25L77 52L69.5 65L64 72L58.5 65L51 52L64 25Z"
        fill={`url(#${nibId})`}
        stroke="#FEF9C3"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M64 26V50" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      <circle cx="64" cy="52" r="3.4" fill="#FFFFFF" stroke="#047857" strokeWidth="1.5" />
      {/* Green Star Spark */}
      <path
        d="M90 32L92.2 37.8L98 40L92.2 42.2L90 48L87.8 42.2L82 40L87.8 37.8L90 32Z"
        fill="#D1FAE5"
      />
      <circle cx="40" cy="36" r="2.2" fill="#A7F3D0" />
    </svg>
  );
};
