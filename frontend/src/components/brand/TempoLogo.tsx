import React from "react";

interface TempoLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function TempoLogo({ size = 32, showWordmark = true, className = "" }: TempoLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="TEMPO AI logo"
      >
        <defs>
          <linearGradient id="tempoRing" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E05A47" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="10"
          fill="var(--logo-bg)"
          stroke="url(#tempoRing)"
          strokeWidth="1.75"
        />
        <path
          d="M20 8.5C13.6487 8.5 8.5 13.6487 8.5 20C8.5 26.3513 13.6487 31.5 20 31.5C25.197 31.5 29.591 28.055 31.02 23.33"
          stroke="url(#tempoRing)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path d="M13.5 15.5H26.5" stroke="var(--logo-ink)" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M20 15.5V26.5" stroke="var(--logo-ink)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="29.5" cy="14" r="2.3" fill="#E05A47" />
      </svg>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
            TEMPO <span className="text-[#E05A47]">AI</span>
          </span>
          <span className="text-[10px] tracking-wider text-[var(--text-muted)] mt-0.5">
            Simplify Your Day.
          </span>
        </div>
      )}
    </div>
  );
}
