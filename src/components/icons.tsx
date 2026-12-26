import type { ReactNode } from 'react';

const icon = (paths: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {paths}
  </svg>
);

export const backIcon = icon(<path d="M20 12H4m7-7-7 7 7 7" />);
export const addIcon = icon(<path d="M6 3h8l5 5v13H6zM14 3v5h5M12.5 11.5v6m-3-3h6" />);
export const settingsIcon = icon(
  <>
    <path d="M4 7h8m4 0h4M4 17h4m4 0h8" />
    <circle cx="14" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </>,
);
export const membersIcon = icon(
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.3a5 5 0 0 1 3 4.7v1" />
  </>,
);
export const signOutIcon = icon(<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />);
export const findIcon = icon(
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </>,
);
export const refreshIcon = icon(<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4v5h-5" />);
export const downloadIcon = icon(<path d="M12 4v11m-5-5 5 5 5-5M4 20h16" />);
export const inviteIcon = icon(
  <>
    <circle cx="10" cy="8" r="3.5" />
    <path d="M3.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M19 7v6m-3-3h6" />
  </>,
);
export const closeIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const postIcon = icon(<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" />);
/** Kept on this device. */
export const privateIcon = icon(<path d="M5.5 11h13v9h-13zM8 11V7.5a4 4 0 0 1 8 0V11" />);
export const editIcon = icon(<path d="M4 20l1-4.5L16 4.5l3.5 3.5-11 11zM13.5 7l3.5 3.5" />);
export const deleteIcon = icon(<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10.5 11v5m3-5v5" />);
export const saveIcon = icon(<path d="M4.5 12.5l5 5L19.5 7" />);
export const previousIcon = icon(<path d="M5 15l7-7 7 7" />);
export const nextIcon = icon(<path d="M5 9l7 7 7-7" />);
