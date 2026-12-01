import React from 'react'

interface BrandMarkProps {
  size?: number
  variant?: 'badge' | 'glyph'
  className?: string
}

/**
 * 造境工作台（Design Workbench）专属建筑几何品牌标识：
 * 外层为连续曲率 Apple Squircle，内部以等轴测空间门廊（Isometric Spatial Portal）
 * 结合黄金比例悬浮檐廊与温润黄铜透视射线，象征「一念造境，平面生三维」。
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 32,
  variant = 'badge',
  className = ''
}) => {
  const uid = React.useId().replace(/:/g, '')

  if (variant === 'glyph') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="造境工作室标识"
      >
        <defs>
          <linearGradient id={`bg-gold-${uid}`} x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5E2BC" />
            <stop offset="55%" stopColor="#D4B483" />
            <stop offset="100%" stopColor="#9D7A45" />
          </linearGradient>
        </defs>
        <path
          d="M32 8L54 20.5V43.5L32 56L10 43.5V20.5L32 8Z"
          stroke={`url(#bg-gold-${uid})`}
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M32 8V32M32 32L54 20.5M32 32L10 20.5"
          stroke={`url(#bg-gold-${uid})`}
          strokeWidth="1.9"
          strokeOpacity="0.65"
          strokeLinecap="round"
        />
        <path
          d="M21 44V28.5L32 22L43 28.5V44"
          stroke="#FFFFFF"
          strokeOpacity="0.92"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="32" r="3" fill={`url(#bg-gold-${uid})`} />
      </svg>
    )
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="造境工作台 Logo"
    >
      <defs>
        <linearGradient id={`squircle-bg-${uid}`} x1="16" y1="8" x2="112" y2="122" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22222A" />
          <stop offset="48%" stopColor="#121217" />
          <stop offset="100%" stopColor="#09090C" />
        </linearGradient>
        <radialGradient id={`ambient-glow-${uid}`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(64 38) rotate(90) scale(64)">
          <stop offset="0%" stopColor="#E6C994" stopOpacity="0.34" />
          <stop offset="65%" stopColor="#D4B483" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#09090C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`brass-prism-${uid}`} x1="28" y1="22" x2="100" y2="106" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F9E9C8" />
          <stop offset="50%" stopColor="#D9BA89" />
          <stop offset="100%" stopColor="#9B753D" />
        </linearGradient>
        <linearGradient id={`wall-left-${uid}`} x1="30" y1="42" x2="64" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.03" />
        </linearGradient>
        <linearGradient id={`wall-right-${uid}`} x1="98" y1="42" x2="64" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E8CDA0" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#D4B483" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id={`rim-${uid}`} x1="64" y1="4" x2="64" y2="124" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="40%" stopColor="#D4B483" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      {/* macOS Squircle Body */}
      <rect x="4" y="4" width="120" height="120" rx="28" fill={`url(#squircle-bg-${uid})`} />
      <rect x="4" y="4" width="120" height="120" rx="28" fill={`url(#ambient-glow-${uid})`} />
      <rect x="4.75" y="4.75" width="118.5" height="118.5" rx="27.25" stroke={`url(#rim-${uid})`} strokeWidth="1.5" />

      {/* Ground Floorplan Grid Diamond */}
      <path
        d="M64 102L28 81.5L64 61L100 81.5L64 102Z"
        fill="#D4B483"
        fillOpacity="0.07"
        stroke="#D4B483"
        strokeOpacity="0.32"
        strokeWidth="1.3"
      />

      {/* Left & Right Architectural Elevation Planes */}
      <path d="M28 45L64 25V61L28 81.5V45Z" fill={`url(#wall-left-${uid})`} />
      <path d="M100 45L64 25V61L100 81.5V45Z" fill={`url(#wall-right-${uid})`} />

      {/* Outer Isometric Pavilion Wireframe */}
      <path
        d="M64 23L100 43.5V82.5L64 103L28 82.5V43.5L64 23Z"
        stroke={`url(#brass-prism-${uid})`}
        strokeWidth="3.2"
        strokeLinejoin="round"
      />

      {/* Floating Cantilevered Roof & Inner Spatial Archway */}
      <path
        d="M28 43.5L64 64L100 43.5"
        stroke={`url(#brass-prism-${uid})`}
        strokeWidth="2.4"
        strokeOpacity="0.72"
        strokeLinejoin="round"
      />
      <path
        d="M46 92V58.5L64 48L82 58.5V92"
        stroke="#FFFFFF"
        strokeOpacity="0.92"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Optical Focal Axis */}
      <line x1="64" y1="23" x2="64" y2="48" stroke={`url(#brass-prism-${uid})`} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="64" cy="64" r="4.5" fill={`url(#brass-prism-${uid})`} />
      <circle cx="64" cy="64" r="8.5" stroke="#F9E9C8" strokeOpacity="0.35" strokeWidth="1.2" />
    </svg>
  )
}
