export function ArgusEyeLogo({
  size = 44,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-label="Argus Eye"
      className={className}
    >
      <path
        d="M6 32C12 20 21 13 32 13s20 7 26 19c-6 12-15 19-26 19S12 44 6 32Z"
        fill="rgba(255,255,255,0.06)"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="13.5" stroke="currentColor" strokeWidth="2.4" opacity="0.92" />
      <circle cx="32" cy="32" r="9.5" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2.5" opacity="0.5" />
      <circle cx="32" cy="32" r="5.5" fill="currentColor" />
      <circle cx="29.5" cy="29.5" r="2" fill="#000000" opacity="0.85" />
      <circle cx="29" cy="29" r="1.4" fill="#ffffff" />
      <circle cx="35" cy="35" r="0.8" fill="#ffffff" opacity="0.7" />
    </svg>
  );
}
