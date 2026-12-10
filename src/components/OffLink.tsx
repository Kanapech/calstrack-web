import { offProductPageUrl } from '../lib/foodSearch';
import type { Meal } from '../lib/protocol';
import { ExternalLinkIcon } from './icons';

/**
 * The "View on Open Food Facts" link: OFF products link through to their
 * page on the site; custom and backend foods have none, so it renders
 * nothing. Shared by the meal summary and the nutrition modal's hero.
 */
export function OffLink({ meal }: { meal: Meal }) {
  const url = offProductPageUrl(meal);
  if (!url) return null;
  return (
    <a
      className="summary-off-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <ExternalLinkIcon width={12} height={12} />
      View on Open Food Facts
    </a>
  );
}