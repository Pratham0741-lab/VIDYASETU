// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
/**
 * The VIDYASETU mark: a bridge ("setu") whose arch rises from an open book
 * ("vidya"), with one saffron keystone. Drawn for this prototype; it is not
 * based on any government emblem or portal logo.
 */
export function LogoMark({ size = 44, title }: { size?: number; title?: string }) {
  return (
    <svg
      className="vs-logo-mark"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      <rect width="48" height="48" rx="10" fill="var(--vs-primary)" />
      {/* open book */}
      <path d="M8 33c5-2 10-2 16 1 6-3 11-3 16-1v4c-5-2-10-2-16 1-6-3-11-3-16-1z" fill="#fff" />
      {/* bridge arch and deck */}
      <path d="M9 30c4-11 26-11 30 0" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M17 24.5v7M24 21.6v10M31 24.5v7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      {/* keystone */}
      <path d="M21.5 12.5h5l-1 5h-3z" fill="var(--vs-accent)" />
    </svg>
  );
}
