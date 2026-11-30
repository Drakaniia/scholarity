/** Worker uploads are rooted at /api/media; bundled assets and local previews aren't. */
export function resolveMediaSrc(value: string | null | undefined, apiOrigin: string): string | undefined {
  if (!value) return undefined;
  return value.startsWith("/api/media/") ? `${apiOrigin}${value}` : value;
}
