import React from 'react';

export default function StarPreviewGlyph({ color, glow, styleId = 'classic', size = 'lg' }) {
  const isSm = size === 'sm';
  const isXl = size === 'xl';
  const wrap = isSm ? 'h-8 w-8' : isXl ? 'h-16 w-16' : 'h-14 w-14';
  const core = isSm ? 'h-1.5 w-1.5' : isXl ? 'h-3 w-3' : 'h-2.5 w-2.5';

  return (
    <div className={`relative flex ${wrap} shrink-0 items-center justify-center`}>
      {/* Saturated ambient glow */}
      <span
        className={`absolute rounded-full ${
          isSm ? 'inset-1 blur-[5px]' : isXl ? 'inset-1.5 blur-lg' : 'inset-2 blur-md'
        } transition-colors duration-200`}
        style={{ backgroundColor: glow, opacity: isSm ? 0.72 : 0.92 }}
      />

      {/* Classic crisp 4-point sparkle */}
      {styleId === 'classic' && (
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 48 48" aria-hidden="true">
          <g fill={color} opacity="0.92">
            <polygon points="24,6 25.4,24 24,42 22.6,24" />
            <polygon points="6,24 24,25.4 42,24 24,22.6" />
          </g>
        </svg>
      )}

      {/* Halo: two crisp concentric rings (solid inner + dashed outer) */}
      {styleId === 'halo' && (
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 48 48" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r="11.5"
            fill="none"
            stroke={color}
            strokeOpacity="0.82"
            strokeWidth={isSm ? '1.8' : '1.4'}
          />
          <circle
            cx="24"
            cy="24"
            r="18.5"
            fill="none"
            stroke={color}
            strokeOpacity="0.62"
            strokeWidth={isSm ? '1.5' : '1.2'}
            strokeDasharray="4.5 3.5"
          />
        </svg>
      )}

      {/* Ringed: tilted Saturn-like ring with softer back arc & bright front arc */}
      {styleId === 'ringed' && (
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 48 48" aria-hidden="true">
          <g transform="rotate(-25 24 24)">
            <path
              d="M 4 24 A 20 6.8 0 0 1 44 24"
              fill="none"
              stroke={color}
              strokeOpacity="0.48"
              strokeWidth={isSm ? '1.8' : '1.6'}
            />
          </g>
        </svg>
      )}

      {/* Nova: sharp alternating long & short 6-point starburst needles */}
      {styleId === 'nova' && (
        <svg
          className="absolute inset-0 h-full w-full overflow-visible animate-subtle-pulse"
          viewBox="0 0 48 48"
          aria-hidden="true"
        >
          {[0, 60, 120, 180, 240, 300].map((deg, idx) => {
            const tip = idx % 2 === 0 ? 46 : 42;
            const hw = idx % 2 === 0 ? 2.1 : 1.7;
            return (
              <polygon
                key={deg}
                points={`24,${24 - hw} ${tip},24 24,${24 + hw}`}
                transform={`rotate(${deg} 24 24)`}
                fill={color}
                opacity={idx % 2 === 0 ? 0.96 : 0.85}
              />
            );
          })}
          {[30, 90, 150, 210, 270, 330].map((deg) => (
            <polygon
              key={deg}
              points="24,22.8 36,24 24,25.2"
              transform={`rotate(${deg} 24 24)`}
              fill="#ffffff"
              opacity="0.72"
            />
          ))}
        </svg>
      )}

      {/* Crisp compact white-hot core */}
      <span
        className={`relative ${core} rounded-full bg-white transition-all duration-200`}
        style={{
          boxShadow: isSm ? `0 0 6px 1px ${color}` : `0 0 11px 2px ${color}`,
        }}
      />

      {/* Ringed front arc drawn above the core */}
      {styleId === 'ringed' && (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 48 48"
          aria-hidden="true"
        >
          <g transform="rotate(-25 24 24)">
            <path
              d="M 4 24 A 20 6.8 0 0 0 44 24"
              fill="none"
              stroke={color}
              strokeOpacity="0.95"
              strokeWidth={isSm ? '2.2' : '2.0'}
            />
            <path
              d="M 7 24 A 17 5.8 0 0 0 41 24"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.62"
              strokeWidth={isSm ? '0.9' : '0.8'}
            />
          </g>
        </svg>
      )}
    </div>
  );
}
