/** Only allow redirects to internal paths (prevents open redirects like //evil.com). */
export const safeRedirect = (from) =>
  typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\') ? from : '/dashboard';
