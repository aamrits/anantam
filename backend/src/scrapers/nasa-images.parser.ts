import { formatZodIssues } from '../schemas/common';
import {
  nasaImagesSearchResponseSchema,
  type TelescopeImage,
} from '../schemas/telescope.schema';
import { cleanNullableText, cleanText } from '../utils/text';

export const DEFAULT_MAX_TELESCOPE_IMAGES = 25;

const COPYRIGHT_PATTERNS: RegExp[] = [
  /©/,
  /\bcopyright(?:ed)?\b/i,
  /\ball rights reserved\b/i,
  /\bthird[- ]party\b/i,
  /\bused with permission\b/i,
  /\bpermission required\b/i,
  /\breproduced by permission\b/i,
];

/**
 * Returns true if any metadata text flags third-party copyright restrictions.
 */
export function isThirdPartyCopyrighted(fields: {
  description?: string;
  description_508?: string;
  secondary_creator?: string;
  photographer?: string;
}): boolean {
  const combined = [
    fields.description,
    fields.description_508,
    fields.secondary_creator,
    fields.photographer,
  ]
    .filter(Boolean)
    .join(' ');

  if (!combined) {
    return false;
  }

  return COPYRIGHT_PATTERNS.some((pattern) => pattern.test(combined));
}

function pickBestImageLink(
  links: Array<{
    href: string;
    rel?: string;
    render?: string;
    width?: number;
    height?: number;
  }>
): { url: string; width: number; height: number } | null {
  const dimensioned = links.filter(
    (link) =>
      (link.render === undefined || link.render === 'image') &&
      typeof link.width === 'number' &&
      link.width > 0 &&
      typeof link.height === 'number' &&
      link.height > 0
  );

  if (dimensioned.length === 0) {
    return null;
  }

  const preferredOrder = [
    /~medium\./i,
    /~small\./i,
    /~large\./i,
    /~orig\./i,
    /~thumb\./i,
  ];

  for (const pattern of preferredOrder) {
    const match = dimensioned.find((link) => pattern.test(link.href));
    if (match && match.width && match.height) {
      return {
        url: match.href,
        width: match.width,
        height: match.height,
      };
    }
  }

  const fallback = dimensioned[0]!;
  return {
    url: fallback.href,
    width: fallback.width!,
    height: fallback.height!,
  };
}

function pickAltText(data: {
  nasa_id: string;
  title?: string;
  description_508?: string;
}): string {
  const desc508 = cleanNullableText(data.description_508);
  const title = cleanNullableText(data.title);

  if (desc508 && desc508.length <= 250) {
    return desc508;
  }
  return title ?? desc508 ?? data.nasa_id;
}

export interface ParseNasaTelescopeImagesOptions {
  maxImages?: number;
  excludedNasaIds?: ReadonlySet<string>;
  requiredTitleTerms?: readonly string[];
  maxPerTitle?: number;
}

/**
 * Parses and filters a NASA Image and Video Library /search response into TelescopeImage[].
 * Skips third-party copyrighted items, non-matching titles, and items without width/height dimensions.
 */
export function parseNasaTelescopeImages(
  rawResponse: unknown,
  options: ParseNasaTelescopeImagesOptions = {}
): TelescopeImage[] {
  const parsed = nasaImagesSearchResponseSchema.safeParse(rawResponse);
  if (!parsed.success) {
    throw new Error(
      `Unexpected NASA Images API response shape: ${formatZodIssues(parsed.error, 8)}`
    );
  }

  const maxImages = Math.min(
    options.maxImages ?? DEFAULT_MAX_TELESCOPE_IMAGES,
    DEFAULT_MAX_TELESCOPE_IMAGES
  );
  const excluded = options.excludedNasaIds;
  const requiredTerms = (options.requiredTitleTerms ?? [])
    .map((term) => term.trim().toLowerCase())
    .filter((term) => term.length > 0);
  const maxPerTitle = options.maxPerTitle;

  const seenIds = new Set<string>();
  const candidates: Array<{ image: TelescopeImage; titleKey: string }> = [];

  for (const item of parsed.data.collection.items) {
    const data = item.data?.[0];
    if (!data) {
      continue;
    }

    if (data.media_type && data.media_type !== 'image') {
      continue;
    }

    const nasaId = cleanText(data.nasa_id);
    if (!nasaId || seenIds.has(nasaId) || excluded?.has(nasaId)) {
      continue;
    }

    if (requiredTerms.length > 0) {
      const titleLower = cleanText(data.title).toLowerCase();
      const matchesTitle = requiredTerms.some((term) =>
        titleLower.includes(term)
      );
      if (!matchesTitle) {
        continue;
      }
    }

    if (isThirdPartyCopyrighted(data)) {
      continue;
    }

    const bestLink = pickBestImageLink(item.links ?? []);
    if (!bestLink) {
      continue;
    }

    const credit =
      cleanNullableText(data.secondary_creator) ??
      cleanNullableText(data.photographer) ??
      cleanNullableText(data.center) ??
      'NASA';

    const dateCreated = cleanNullableText(data.date_created) ?? '';
    if (!dateCreated) {
      continue;
    }

    seenIds.add(nasaId);
    candidates.push({
      titleKey: cleanText(data.title).toLowerCase(),
      image: {
        nasaId,
        url: bestLink.url,
        width: bestLink.width,
        height: bestLink.height,
        altText: pickAltText(data),
        credit,
        dateCreated,
      },
    });
  }

  candidates.sort((a, b) =>
    b.image.dateCreated.localeCompare(a.image.dateCreated)
  );

  if (maxPerTitle === undefined) {
    return candidates.slice(0, maxImages).map((c) => c.image);
  }

  const titleCounts = new Map<string, number>();
  const images: TelescopeImage[] = [];
  for (const candidate of candidates) {
    if (images.length >= maxImages) {
      break;
    }
    const key = candidate.titleKey || candidate.image.nasaId;
    const count = titleCounts.get(key) ?? 0;
    if (count >= maxPerTitle) {
      continue;
    }
    titleCounts.set(key, count + 1);
    images.push(candidate.image);
  }

  return images;
}

/**
 * Merges multiple parsed image lists (e.g., recent-year + fallback), deduplicates, sorts newest-first, and caps.
 */
export function mergeAndCapTelescopeImages(
  lists: readonly (readonly TelescopeImage[])[],
  maxImages = DEFAULT_MAX_TELESCOPE_IMAGES
): TelescopeImage[] {
  const byId = new Map<string, TelescopeImage>();
  for (const list of lists) {
    for (const img of list) {
      if (!byId.has(img.nasaId)) {
        byId.set(img.nasaId, img);
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.dateCreated.localeCompare(a.dateCreated))
    .slice(0, Math.min(maxImages, DEFAULT_MAX_TELESCOPE_IMAGES));
}
