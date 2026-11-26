'use client';

// MASTERCONF: the My MasterConf icon (masterconf/my_masterconf public/images/logo/icon-my-light.svg) in place of
// Postiz's logo, on the same 60 px box.
export const Logo = () => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="60"
      height="60"
      viewBox="0 0 512 512"
      fill="none"
      role="img"
      aria-label="MasterConf"
      className="mt-[8px] min-w-[60px] min-h-[60px]"
    >
      <rect width="512" height="512" rx="128" fill="#F1EAFD" />
      <g transform="translate(97.28,159.81) scale(2.4048)">
        <path d="M0,40 L12,28 L12,53 Z" fill="#6D28D9" />
        <path d="M18.5,0.3 L132,42 L18.5,33.7 Z" fill="#6D28D9" />
        <path d="M18.5,79.4 L132,42 L18.5,46.3 Z" fill="#6D28D9" />
      </g>
    </svg>
  );
};
