export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="3" y="7" width="17" height="17" rx="4" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <rect x="12" y="8" width="17" height="17" rx="4" fill="currentColor" opacity="0.18" />
      <rect x="12" y="8" width="17" height="17" rx="4" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M14.5 15.5l2.2 2.2 4.3-4.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
