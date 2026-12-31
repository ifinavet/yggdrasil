import { TZDate } from "@date-fns/tz";
import { addMonths, endOfDay } from "date-fns";
import { OSLO_TIME_ZONE } from "./constants";
import { convertOsloDateTime } from "./semester";

export const JOB_LISTING_MAX_ACTIVE_MONTHS = 6;

export function getLatestListingDeadline(publishedAt: number): number {
	return endOfDay(
		addMonths(new TZDate(publishedAt, OSLO_TIME_ZONE), JOB_LISTING_MAX_ACTIVE_MONTHS),
	).getTime();
}

export const convertListingDeadline = (date: string) => convertOsloDateTime(date, "23:59");

export function getListingPublishTime(listing: {
	published: boolean;
	publishedAt?: number;
	_creationTime: number;
}): number | undefined {
	return listing.publishedAt ?? (listing.published ? listing._creationTime : undefined);
}
