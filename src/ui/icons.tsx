import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'magnet'
  | 'coil'
  | 'cube'
  | 'target'
  | 'wave'
  | 'crosshair'
  | 'bolt'
  | 'home'
  | 'copy'
  | 'trash'
  | 'plus'
  | 'play'
  | 'stop'
  | 'dice'
  | 'undo'
  | 'brush'
  | 'move'
  | 'rotate'
  | 'slice'
  | 'save'
  | 'close'
  | 'download'
  | 'upload';

const STROKE: Partial<Record<IconName, ReactNode>> = {
  magnet: (
    <>
      <path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" />
      <path d="M6 8.5h4M14 8.5h4" />
    </>
  ),
  coil: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.4" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3 4.5 7.5v9L12 21l7.5-4.5v-9z" />
      <path d="M4.5 7.5 12 12l7.5-4.5M12 12v9" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" />
    </>
  ),
  wave: (
    <>
      <path d="M3 8.5c3-5 6 5 9 0s6 5 9 0" />
      <path d="M3 15.5c3-5 6 5 9 0s6 5 9 0" />
    </>
  ),
  crosshair: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  bolt: <path d="M13 3 5 13.5h5.2L9 21l8-10.5h-5.2z" />,
  home: <path d="M4 11.5 12 4.5l8 7M6.5 10.5V20h11v-9.5" />,
  copy: (
    <>
      <rect x="9" y="9" width="10.5" height="10.5" rx="2" />
      <path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15" />
    </>
  ),
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  brush: (
    <>
      <path d="M4 20l4.2-1 10.6-10.6-3.2-3.2L5 15.8z" />
      <path d="M13.8 6.8l3.2 3.2" />
    </>
  ),
  move: <path d="M12 3v18M3 12h18M12 3l-2.8 2.8M12 3l2.8 2.8M12 21l-2.8-2.8M12 21l2.8-2.8M3 12l2.8-2.8M3 12l2.8 2.8M21 12l-2.8-2.8M21 12l-2.8 2.8" />,
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 4v5h-5" />
    </>
  ),
  slice: (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2.2" />
      <path d="M4.5 14.6c3.2-2.6 6-3.8 8.4-3.8 3 0 5.2 1.6 6.8 3.6" />
      <path d="M15.6 6.2v11.6" strokeDasharray="2 2.4" />
    </>
  ),
  save: (
    <>
      <path d="M5 5.5h11.5L19 8v10.5H5z" />
      <path d="M8.5 5.5V10h6.5V5.5M8.5 18.5v-5h7v5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  download: <path d="M12 4v11M7.5 10.8 12 15.3l4.5-4.5M5 19.5h14" />,
  upload: <path d="M12 15.5v-11M7.5 8.7 12 4.2l4.5 4.5M5 19.5h14" />,
};

const FILLED: Partial<Record<IconName, ReactNode>> = {
  play: <path d="M7.5 4.8v14.4L19.5 12z" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />,
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="8.6" cy="8.6" r="1.25" />
      <circle cx="15.4" cy="8.6" r="1.25" />
      <circle cx="12" cy="12" r="1.25" />
      <circle cx="8.6" cy="15.4" r="1.25" />
      <circle cx="15.4" cy="15.4" r="1.25" />
    </>
  ),
};

export function Icon({ name, size = 16, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  const filled = FILLED[name];
  return (
    <svg
      className={`icon icon-${name}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      {filled ?? STROKE[name]}
    </svg>
  );
}
