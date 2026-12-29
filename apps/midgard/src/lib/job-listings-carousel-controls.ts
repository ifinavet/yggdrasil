const MAX_VISIBLE_JOB_LISTINGS = 3;

export function hasJobListingsCarouselControls(listingCount: number) {
	return listingCount > MAX_VISIBLE_JOB_LISTINGS;
}
