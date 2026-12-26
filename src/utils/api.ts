/**
 * Resolves backend API URLs cleanly on both web (same-origin Express)
 * and standalone Capacitor Android APKs (optional VITE_API_BASE_URL).
 */
export function apiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
