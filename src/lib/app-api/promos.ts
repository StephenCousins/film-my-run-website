import promosFile from '../../../content/app/promos.json';
import { activeOffers } from './partner-offers';

/** The app's pop-up. Stephen edits content/app/promos.json; a push deploys it. */
export interface Promo {
  id: string;
  kind: 'link' | 'newsletter';
  title: string;
  body: string;
  imageUrl: string | null;
  button: string;
  url: string | null;
  startsAt: string;
  endsAt: string;
}

export function currentPromo(promos: Promo[] = (promosFile as { promos: Promo[] }).promos, today = new Date()): Promo | null {
  return activeOffers(promos, today)[0] ?? null;
}
