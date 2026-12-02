import { BarChart3, Box, Cloud, ShieldCheck, ShoppingCart, Users, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '../../components/shell/Logo.js';
import { en } from '../../i18n/en.js';

function FloatingTile({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={`absolute flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-xl shadow-brand-950/50 ring-1 ring-white/20 ${className}`}
    >
      {children}
    </span>
  );
}

/** Laptop showing a dashboard, drawn in SVG so it scales and needs no image assets. */
function LaptopIllustration() {
  return (
    <svg viewBox="0 0 360 250" className="mx-auto max-h-[32vh] w-full drop-shadow-2xl" aria-hidden>
      <defs>
        <linearGradient id="lh-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c7d7fb" />
          <stop offset="1" stopColor="#7d9cf0" />
        </linearGradient>
        <linearGradient id="lh-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5f8ffa" />
          <stop offset="1" stopColor="#1f56e8" />
        </linearGradient>
      </defs>
      {/* screen */}
      <rect x="62" y="20" width="236" height="160" rx="10" fill="url(#lh-body)" />
      <rect x="72" y="30" width="216" height="140" rx="5" fill="#f4f7fc" />
      <circle cx="82" cy="39" r="2.5" fill="#5f8ffa" />
      <circle cx="90" cy="39" r="2.5" fill="#93b6fd" />
      <circle cx="98" cy="39" r="2.5" fill="#bfd4ff" />
      <rect x="82" y="50" width="70" height="6" rx="3" fill="#93b6fd" />
      <rect x="82" y="61" width="46" height="5" rx="2.5" fill="#dbe7ff" />
      {/* line chart */}
      <polyline
        points="84,112 102,100 118,106 136,88 152,94 170,76"
        fill="none"
        stroke="#5f8ffa"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* bars */}
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={88 + i * 16}
          y={150 - [18, 30, 22, 40, 34][i]!}
          width="10"
          height={[18, 30, 22, 40, 34][i]}
          rx="2"
          fill="url(#lh-bar)"
        />
      ))}
      {/* pie */}
      <circle cx="236" cy="96" r="30" fill="#dbe7ff" />
      <path d="M236 96V66a30 30 0 0 1 28 40Z" fill="#1f56e8" />
      <path d="M236 96l28 10a30 30 0 0 1-20 18Z" fill="#5f8ffa" />
      <rect x="206" y="140" width="60" height="5" rx="2.5" fill="#dbe7ff" />
      <rect x="206" y="150" width="40" height="5" rx="2.5" fill="#dbe7ff" />
      {/* base */}
      <path d="M30 186h300l-14 22a10 10 0 0 1-8.6 5H52.6a10 10 0 0 1-8.6-5Z" fill="url(#lh-body)" />
      <rect x="150" y="186" width="60" height="6" rx="3" fill="#7d9cf0" />
      {/* keyboard hint */}
      {[0, 1, 2].map((row) => (
        <rect
          key={row}
          x={70 + row * 6}
          y={194 + row * 5}
          width={220 - row * 12}
          height="2.5"
          rx="1.25"
          fill="#5f8ffa"
          opacity=".45"
        />
      ))}
    </svg>
  );
}

export function LoginHero() {
  const features = [
    { icon: ShieldCheck, label: en.login.features.secure },
    { icon: Zap, label: en.login.features.realtime },
    { icon: Cloud, label: en.login.features.multiBranch },
  ];
  return (
    <section className="relative hidden overflow-hidden bg-gradient-to-br from-navy-800 via-navy-900 to-navy-950 text-white lg:flex lg:flex-col">
      {/* waves */}
      <svg
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] w-full text-brand-500"
        viewBox="0 0 600 500"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path
          d="M0 220c110-70 220-60 320 10s190 60 280-20v290H0Z"
          fill="currentColor"
          opacity=".12"
        />
        <path
          d="M0 300c120-50 230-30 330 20s180 40 270-10v190H0Z"
          fill="currentColor"
          opacity=".14"
        />
      </svg>
      <div
        className="pointer-events-none absolute left-1/2 top-[44%] h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500/20 blur-3xl"
        aria-hidden
      />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col px-12 py-8 xl:px-16">
        <Logo />
        <div className="mt-[6vh] max-w-lg">
          <h1 className="text-4xl font-extrabold leading-[1.15] tracking-tight xl:text-5xl">
            {en.login.heroTitle}
            <br />
            <span className="bg-gradient-to-r from-brand-300 to-brand-400 bg-clip-text text-transparent">
              {en.login.heroAccent}
            </span>
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-slate-300">{en.login.heroText}</p>
        </div>

        <div className="relative mx-auto mt-6 w-full min-h-0 max-w-md flex-1">
          <div
            className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full border border-brand-400/30"
            aria-hidden
          />
          <div className="relative px-10 pt-12">
            <LaptopIllustration />
          </div>
          <FloatingTile className="left-[30%] top-0">
            <ShoppingCart className="h-7 w-7" />
          </FloatingTile>
          <FloatingTile className="right-2 top-10">
            <Box className="h-7 w-7" />
          </FloatingTile>
          <FloatingTile className="left-0 top-[44%]">
            <BarChart3 className="h-7 w-7" />
          </FloatingTile>
          <FloatingTile className="right-0 top-[58%]">
            <Users className="h-7 w-7" />
          </FloatingTile>
        </div>

        <ul className="relative mt-4 grid shrink-0 grid-cols-3 gap-4 text-center">
          {features.map(({ icon: Icon, label }) => (
            <li key={label} className="flex flex-col items-center gap-2">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15">
                <Icon className="h-6 w-6" aria-hidden />
              </span>
              <span className="max-w-[9rem] text-sm font-semibold leading-snug">{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
