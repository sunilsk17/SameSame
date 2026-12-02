/** Two sheets: one outlined behind, one solid in front with a check mark. Uses the text colour. */
export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <rect x="12" y="12" width="16" height="16" rx="4" fill="currentColor" />
      <path d="M15.6 20.2l3 3 5.8-6.4" fill="none" style={{ stroke: "var(--surface)" }} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
