export function BrandMonogram({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M6.2 3.5C4.9 3.5 4.4 4.2 4.4 5.3V7.9C4.4 8.9 3.8 9.6 2.9 10C3.8 10.4 4.4 11.1 4.4 12.1V14.7C4.4 15.8 4.9 16.5 6.2 16.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-on-surface"
      />
      <path
        d="M9.2 4.5V15.5M14.5 5L9.5 10L14.5 15"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-primary"
      />
      <polygon
        points="15.8,8.2 17.4,9.1 17.4,10.9 15.8,11.8 14.2,10.9 14.2,9.1"
        className="fill-terracotta"
      />
    </svg>
  );
}
