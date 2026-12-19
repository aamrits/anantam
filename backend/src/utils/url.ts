/**
 * Resolves a potentially relative URL against a base URL.
 * Returns null for empty, fragment-only, or non-HTTP(S) links.
 */
export function resolveUrl(
  baseUrl: string,
  rawHref: string | null | undefined
): string | null {
  if (!rawHref) {
    return null;
  }

  const trimmed = rawHref.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith('#') ||
    /^(javascript|mailto|tel|data):/i.test(trimmed)
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}
