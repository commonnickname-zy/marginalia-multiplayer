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
export const themeIcon = icon(
  <>
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.6 0 2.2-1 1.8-2.2-.5-1.6.4-2.8 2-2.8h2a2.7 2.7 0 0 0 2.7-2.7c0-5.2-3.8-9.3-8.5-9.3z" />
    <path d="M7.8 12.5h.01M9.8 8h.01M14.6 8h.01" />
  </>,
);
export const membersIcon = icon(
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.3a5 5 0 0 1 3 4.7v1" />
  </>,
);
export const helpIcon = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M9.5 9.7a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.7M12 16.6h.01" />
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
export const keyIcon = icon(
  <>
    <circle cx="8" cy="15.5" r="4" />
    <path d="M11 12.5L20 3.5M16 7.5l3 3M13 10.5l2 2" />
  </>,
);
export const makeOwnerIcon = icon(<path d="M4.5 16L3 7l5 4 4-6 4 6 5-4-1.5 9zM5 20h14" />);
export const unmakeOwnerIcon = icon(
  <path d="M4.5 16L3 7l5 4 4-6 4 6 5-4-1.5 9zM5 20h14M4 3l16 18" />,
);
export const closeIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const postIcon = icon(<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" />);
export const editIcon = icon(<path d="M4 20l1-4.5L16 4.5l3.5 3.5-11 11zM13.5 7l3.5 3.5" />);
export const deleteIcon = icon(<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10.5 11v5m3-5v5" />);
export const copyIcon = icon(<path d="M9 9h11v11H9zM5.5 15H4V4h11v1.5" />);
export const saveIcon = icon(<path d="M4.5 12.5l5 5L19.5 7" />);
export const previousIcon = icon(<path d="M5 15l7-7 7 7" />);
export const nextIcon = icon(<path d="M5 9l7 7 7-7" />);
