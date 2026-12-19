/**
 * Collapses internal whitespace and trims leading/trailing spaces.
 */
export function cleanText(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Returns null if the cleaned string is empty, otherwise returns the trimmed text.
 */
export function cleanNullableText(value: string | null | undefined): string | null {
  const cleaned = cleanText(value);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Strips bilingual Hindi/English prefixes like "प्रमोचन भार / Launch Mass:" -> "Launch Mass".
 */
export function cleanSpecLabel(rawLabel: string): string {
  let label = cleanText(rawLabel).replace(/[:：]+$/, '').trim();
  const slashIndex = label.indexOf('/');
  if (slashIndex !== -1) {
    const afterSlash = cleanText(label.slice(slashIndex + 1));
    // Only take the right side when the left side contains non-ASCII (e.g., Hindi)
    const beforeSlash = label.slice(0, slashIndex);
    if (/[^\x00-\x7F]/.test(beforeSlash) && afterSlash.length > 0) {
      label = afterSlash;
    }
  }
  return label.replace(/[:：]+$/, '').trim();
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
