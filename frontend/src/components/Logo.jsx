export default function Logo({ compact = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0" aria-hidden="true">
        <path d="M32 6 10 15v15c0 13.6 9.3 24.6 22 28 12.7-3.4 22-14.4 22-28V15L32 6Z" fill="#20C997" />
        <path d="M23 41c4-15 13-6 18-22" stroke="#101820" strokeWidth="5" strokeLinecap="round" fill="none" />
        <circle cx="41" cy="19" r="4.5" fill="#101820" />
        <circle cx="23" cy="41" r="3" fill="#101820" />
      </svg>
      {!compact && (
        <span className="leading-none">
          <span className="block font-extrabold tracking-[0.18em] text-[17px]">SAFEWAY</span>
          <span className="block text-[10px] text-muted tracking-wide mt-1">Mapping Safer Streets</span>
        </span>
      )}
    </span>
  )
}
