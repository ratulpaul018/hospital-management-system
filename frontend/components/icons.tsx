const PATHS = {
  overview: <><circle cx="7" cy="7" r="3.5" /><circle cx="17" cy="7" r="3.5" /><circle cx="7" cy="17" r="3.5" /><circle cx="17" cy="17" r="3.5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-5 3.5-8 8-8s8 3 8 8" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-4.5 2.8-7 6.5-7s6.5 2.5 6.5 7M16 4.8a3.5 3.5 0 0 1 0 6.4M18 13.6c2.2.9 3.5 3.1 3.5 6.4" /></>,
  calendar: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M4 9.5h16" /></>,
  spark: <path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z" fill="#2dd4bf" stroke="none" />,
  message: <path d="M8 4h8a5 5 0 0 1 5 5v3a5 5 0 0 1-5 5h-5l-4 4v-4a4.5 4.5 0 0 1-4-4.5V9a5 5 0 0 1 5-5z" />,
  report: <><path d="M6 3h12v18H6z" /><path d="M9.5 9h5M9.5 15h5" /></>,
  form: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2.5h6V4M9 11l2 2 4-4M9 17h6" /></>,
  settings: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /></>,
  alert: <path d="M12 3.5 21.5 20h-19zM12 10v4.5M12 17v.5" />,
  book: <path d="M12 6C9.5 4.5 6 4 3 4.5v14c3-.5 6.5 0 9 1.5 2.5-1.5 6-2 9-1.5v-14c-3-.5-6.5 0-9 1.5zM12 6v14" />,
  clinic: <><path d="M4 21V6l8-3 8 3v15z" /><path d="M12 8v6M9 11h6M10 21v-3h4v3" /></>,
  bolt: <path d="M13 2 5 14h6l-1 8 8-12h-6z" />,
  shield: <path d="M12 2.5 20 6v6c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V6zM9 12l2 2 4-4" />,
  search: <><circle cx="10.5" cy="10.5" r="7" /><path d="m16 16 5.5 5.5" /></>,
  bell: <><path d="M5 17c1.5-1.5 2-3 2-7a5 5 0 0 1 10 0c0 4 .5 5.5 2 7z" /><path d="M10.5 20.5h3" /></>,
  pin: <><path d="M12 22c-4-5-7-8.5-7-12.5a7 7 0 0 1 14 0C19 13.5 16 17 12 22z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  globe: <><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19M12 2.5c3 3 4 6 4 9.5s-1 6.5-4 9.5c-3-3-4-6-4-9.5s1-6.5 4-9.5z" /></>,
  down: <path d="m6 9 6 6 6-6" />,
  heart: <path d="M12 20.5C6 16 3 12.8 3 9a4.7 4.7 0 0 1 9-2 4.7 4.7 0 0 1 9 2c0 3.8-3 7-9 11.5z" />,
  phone: <path d="M6 3h3.5l1.5 5-2 1.5a13 13 0 0 0 5.5 5.5L16 13l5 1.5V18a3 3 0 0 1-3 3C10 21 3 14 3 6a3 3 0 0 1 3-3z" />,
  video: <><rect x="3" y="6" width="12" height="12" rx="3" /><path d="m15 11 6-4v10l-6-4z" /></>,
  siren: <><path d="M6 17v-4a6 6 0 0 1 12 0v4zM4 18.5h16V21H4z" fill="currentColor" /><path d="M12 2v2M4.5 5 6 6.5M19.5 5 18 6.5" /></>,
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, className = "size-5" }: { name: IconName; className?: string }) => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>{PATHS[name]}</svg>;
export const Cross = ({ className = "size-5" }: { className?: string }) => <svg viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${className}`}><path d="M9 3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5V9h5.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H15v5.5a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 20.5V15H3.5A1.5 1.5 0 0 1 2 13.5v-3A1.5 1.5 0 0 1 3.5 9H9z" fill="currentColor" /></svg>;
