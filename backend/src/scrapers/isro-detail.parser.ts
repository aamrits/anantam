import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import type { MissionImage, ParsedDetailPage } from '../schemas/mission.types';
import { cleanNullableText, cleanSpecLabel, cleanText } from '../utils/text';
import { resolveUrl } from '../utils/url';
import { ISRO_SPEC_PATTERNS } from './mission.normalizer';

const ICON_IMAGE_PATTERNS = [/\/icon\//i, /pdficon/i, /favicon/i, /\.svg(\?|$)/i];

const STANDALONE_DATE_PATTERN =
  /^(?:[A-Za-z]{3,9}\s+\d{1,2},\s*\d{4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})$/;

function addSpecIfPresent(
  specs: Record<string, string>,
  rawKey: string,
  rawValue: string
): void {
  const key = cleanSpecLabel(rawKey);
  const value = cleanText(rawValue);
  if (key && value && !specs[key]) {
    specs[key] = value;
  }
}

function extractFactBoxSpecs(
  $: cheerio.CheerioAPI,
  scope: cheerio.Cheerio<AnyNode>,
  specs: Record<string, string>
): Set<Element> {
  const factBoxParagraphs = new Set<Element>();

  scope.find('p').each((_, pEl) => {
    const $p = $(pEl);
    const boldEls = $p.find('b').toArray();
    if (boldEls.length === 0) {
      return;
    }

    const isFactBox =
      $p.closest('.boxstlye').length > 0 ||
      boldEls.some((b) => /[:：]\s*$/.test(cleanText($(b).text())));

    if (!isFactBox) {
      return;
    }

    factBoxParagraphs.add(pEl);

    let currentLabel: string | null = null;
    let valueBuffer: string[] = [];

    const flush = (): void => {
      if (currentLabel) {
        addSpecIfPresent(specs, currentLabel, valueBuffer.join(' '));
      }
      currentLabel = null;
      valueBuffer = [];
    };

    for (const node of $p.contents().toArray()) {
      if (node.type === 'tag' && node.tagName.toLowerCase() === 'b') {
        flush();
        currentLabel = cleanText($(node).text());
      } else if (currentLabel) {
        const chunk = cleanText($(node).text());
        if (chunk) {
          valueBuffer.push(chunk);
        }
      }
    }
    flush();
  });

  return factBoxParagraphs;
}

function extractTableData(
  $: cheerio.CheerioAPI,
  scope: cheerio.Cheerio<AnyNode>,
  specs: Record<string, string>,
  payloads: string[]
): void {
  scope.find('table').each((_, tableEl) => {
    const rows = $(tableEl).find('tr').toArray();
    if (rows.length === 0) {
      return;
    }

    const firstRowCells = $(rows[0])
      .find('th, td')
      .map((__, cell) => cleanText($(cell).text()))
      .get();

    const isThreeColParamTable =
      firstRowCells.length >= 3 &&
      /sl\.?\s*no/i.test(firstRowCells[0] ?? '') &&
      /parameter/i.test(firstRowCells[1] ?? '');

    const isPayloadTable =
      firstRowCells.length >= 2 &&
      firstRowCells.some((cell) => /payload/i.test(cell)) &&
      firstRowCells.some((cell) => /objective|description|instrument/i.test(cell));

    if (isPayloadTable) {
      const payloadColIdx = Math.max(
        0,
        firstRowCells.findIndex((c) => /payload/i.test(c))
      );
      for (let r = 1; r < rows.length; r += 1) {
        const cells = $(rows[r]).find('th, td');
        const payloadName = cleanText(cells.eq(payloadColIdx).text());
        if (payloadName) {
          payloads.push(payloadName);
        }
      }
      return;
    }

    if (isThreeColParamTable) {
      for (let r = 1; r < rows.length; r += 1) {
        const cells = $(rows[r]).find('th, td');
        if (cells.length >= 3) {
          addSpecIfPresent(specs, cells.eq(1).text(), cells.eq(2).text());
        }
      }
      return;
    }

    for (const row of rows) {
      const cells = $(row).find('th, td');
      if (cells.length === 2) {
        const key = cleanText(cells.eq(0).text());
        const value = cleanText(cells.eq(1).text());
        if (key && value && !/^(sl\.?\s*no|parameter)$/i.test(key)) {
          addSpecIfPresent(specs, key, value);
        }
      }
    }
  });
}

function findSpecValue(
  specs: Record<string, string>,
  patterns: readonly RegExp[]
): string | null {
  const entries = Object.entries(specs);
  for (const pattern of patterns) {
    const match = entries.find(([key]) => pattern.test(key));
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

function extractImages(
  $: cheerio.CheerioAPI,
  scope: cheerio.Cheerio<AnyNode>,
  pageUrl: string
): MissionImage[] {
  const images: MissionImage[] = [];
  const seenUrls = new Set<string>();

  scope.find('img').each((_, imgEl) => {
    const $img = $(imgEl);
    const src = $img.attr('src');
    const resolved = resolveUrl(pageUrl, src);
    if (!resolved || seenUrls.has(resolved)) {
      return;
    }

    const alt = cleanNullableText($img.attr('alt'));
    const title = cleanNullableText($img.attr('title'));
    const figcaption = cleanNullableText(
      $img.closest('figure').find('figcaption').first().text()
    );

    const isIcon =
      ICON_IMAGE_PATTERNS.some((pattern) => pattern.test(resolved)) ||
      (alt !== null && /pdf\s*icon/i.test(alt));

    if (isIcon) {
      return;
    }

    seenUrls.add(resolved);
    const attribution =
      figcaption ?? (title && title !== alt ? title : null);

    images.push({
      url: resolved,
      alt,
      attribution,
    });
  });

  return images;
}

function extractDescription(
  $: cheerio.CheerioAPI,
  scope: cheerio.Cheerio<AnyNode>,
  factBoxParagraphs: Set<Element>
): string | null {
  const paragraphs: string[] = [];

  scope.find('p').each((_, pEl) => {
    if (factBoxParagraphs.has(pEl)) {
      return;
    }
    const $p = $(pEl);
    if ($p.closest('table, nav, header, footer, .boxstlye').length > 0) {
      return;
    }
    if ($p.find('button#timeLineBackBtn').length > 0) {
      return;
    }

    const text = cleanText($p.text());
    if (!text) {
      return;
    }
    if (/^back to isro timeline$/i.test(text)) {
      return;
    }
    if (STANDALONE_DATE_PATTERN.test(text)) {
      return;
    }

    paragraphs.push(text);
  });

  if (paragraphs.length === 0) {
    return null;
  }

  return paragraphs.join('\n\n');
}

/**
 * Parses an ISRO spacecraft detail page while tolerating differing templates and missing fields.
 */
export function parseSpacecraftDetail(
  html: string,
  pageUrl: string
): ParsedDetailPage {
  const $ = cheerio.load(html);

  const scope: cheerio.Cheerio<AnyNode> =
    $('main .card-body').first().length > 0
      ? $('main .card-body').first()
      : $('main').first().length > 0
        ? $('main').first()
        : $('body');

  const rawTitle = cleanNullableText($('title').first().text());
  const rawH1 = cleanNullableText($('h1').first().text());
  const title = rawTitle ?? rawH1;

  const specs: Record<string, string> = {};
  const payloads: string[] = [];

  const factBoxParagraphs = extractFactBoxSpecs($, scope, specs);
  extractTableData($, scope, specs, payloads);

  const inlinePayloadText = findSpecValue(specs, ISRO_SPEC_PATTERNS.payloads);
  if (inlinePayloadText && payloads.length === 0) {
    const splitPayloads = inlinePayloadText
      .split(/[,;\n]+/)
      .map((item) => cleanText(item))
      .filter((item) => item.length > 0);
    payloads.push(...splitPayloads);
  }

  const dedupedPayloads = Array.from(new Set(payloads));

  return {
    url: pageUrl,
    title,
    description: extractDescription($, scope, factBoxParagraphs),
    launchDateRaw: findSpecValue(specs, ISRO_SPEC_PATTERNS.launchDate),
    launchVehicle: findSpecValue(specs, ISRO_SPEC_PATTERNS.launchVehicle),
    launchLocation: findSpecValue(specs, ISRO_SPEC_PATTERNS.launchLocation),
    category: findSpecValue(specs, ISRO_SPEC_PATTERNS.category),
    missionLife: findSpecValue(specs, ISRO_SPEC_PATTERNS.missionLife),
    launchMass: findSpecValue(specs, ISRO_SPEC_PATTERNS.launchMass),
    power: findSpecValue(specs, ISRO_SPEC_PATTERNS.power),
    payloads: dedupedPayloads,
    orbitSummary: findSpecValue(specs, ISRO_SPEC_PATTERNS.orbitSummary),
    orbitType: findSpecValue(specs, ISRO_SPEC_PATTERNS.orbitType),
    inclination: findSpecValue(specs, ISRO_SPEC_PATTERNS.inclination),
    images: extractImages($, scope, pageUrl),
    specifications: specs,
  };
}
