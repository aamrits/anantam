import * as cheerio from 'cheerio';
import { EXTERNAL_SOURCES } from '../config/sources';
import {
  meteorShowerDatasetSchema,
  type MeteorShowerDataset,
  type MeteorShowerItem,
} from '../schemas/space-events.schema';
import { cleanText, slugify } from '../utils/text';

export const IMO_CALENDAR_URL = EXTERNAL_SOURCES.imo.meteorCalendarUrl;

/**
 * Parses the IMO Meteor Shower Calendar HTML into a validated MeteorShowerDataset.
 */
export function parseImoMeteorShowers(
  html: string,
  fetchedAtIso: string,
  sourceUrl = IMO_CALENDAR_URL
): MeteorShowerDataset {
  const $ = cheerio.load(html);
  const cards = $('.shower-card').toArray();

  if (cards.length === 0) {
    throw new Error('No .shower-card elements found on IMO meteor calendar page');
  }

  const events: MeteorShowerItem[] = [];

  for (const card of cards) {
    const $card = $(card);
    const name = cleanText($card.find('.shower-card__name').first().text());

    const $dateClone = $card.find('.shower-card__date').first().clone();
    $dateClone.find('.shower-card__date_title, .shower-card__active_bub').remove();
    const peakNight = cleanText($dateClone.text());

    const activeMobile = cleanText(
      $card.find('.shower-card__activity .hide-mobile').first().text()
    );
    const activeFallback = cleanText(
      $card.find('.shower-card__activity').first().text()
    ).replace(/^active through\s*/i, '');
    const activeThrough = activeMobile || activeFallback;

    const description = cleanText(
      $card.find('.shower-description').first().text()
    );

    if (!name || !peakNight || !activeThrough || !description) {
      continue;
    }

    events.push({
      id: slugify(name),
      name,
      peakNight,
      activeThrough,
      description,
    });
  }

  if (events.length === 0) {
    throw new Error('Parsed 0 valid meteor shower events from IMO calendar');
  }

  return meteorShowerDatasetSchema.parse({
    schemaVersion: 1,
    type: 'meteor-shower',
    source: 'International Meteor Organization',
    sourceUrl,
    fetchedAt: fetchedAtIso,
    totalRecords: events.length,
    events,
  });
}
