// Лінійні іконки таб-бару (24×24, колір — currentColor).
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const HomeIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...P}>
    <path d="M3.5 10.5 12 3.5l8.5 7" />
    <path d="M5.5 9v10.5h4.5v-6h4v6h4.5V9" />
  </svg>
);

export const DumbbellIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...P}>
    <path d="M8 12h8" />
    <rect x="4.5" y="7" width="3.5" height="10" rx="1.2" />
    <rect x="16" y="7" width="3.5" height="10" rx="1.2" />
    <path d="M2.5 10v4M21.5 10v4" />
  </svg>
);

export const ChartIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...P}>
    <path d="M3.5 20.5h17" />
    <path d="m4.5 15.5 5-5 3.5 3.5 6.5-7" />
    <path d="M15 7h4.5v4.5" />
  </svg>
);

export const ScaleIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...P}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
    <path d="M8.5 9.5a5 5 0 0 1 7 0" />
    <path d="m12 11.5 1.5-2.5" />
  </svg>
);

export const FoodIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...P}>
    <path d="M7 3.5v17" />
    <path d="M4.5 3.5v5a2.5 2.5 0 0 0 5 0v-5" />
    <path d="M17 20.5v-17c-2.2 1.2-3.5 3.8-3.5 7v3h3.5" />
  </svg>
);
