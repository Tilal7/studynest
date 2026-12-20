/**
 * The StudyNest mark: two cupped strokes forming a nest, cradling a small
 * sprout. Combines "nest" and "growth" into one shape rather than a stock
 * graduation cap or book icon.
 */
export function LogoMark({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      style={style}
      role="img"
      aria-label="StudyNest"
    >
      <path
        d="M32 46C32 46 14 46 10 32C7.5 23 12 16 20 16"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M32 46C32 46 50 46 54 32C56.5 23 52 16 44 16"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M32 32V22" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="17" r="5" fill="var(--color-amber)" />
    </svg>
  );
}
