import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { DetailRow } from "@workspace/ui/components/detail-row";
import { ArchivedDetails } from "@/components/common/archived-details";

export function ArchivedListingDetails({
	listing,
	companyName,
}: Readonly<{
	listing: { title: string; type: string; publishedAt?: number; deadline: number };
	companyName: string;
}>) {
	return (
		<ArchivedDetails
			note="Annonsen vises ikke for studenter og kan ikke endres."
			title={listing.title}
		>
			<DetailRow label="Bedrift" value={companyName} />
			<DetailRow label="Type" value={listing.type} />
			<DetailRow
				label="Sendt inn"
				value={
					listing.publishedAt === undefined
						? "Ikke registrert"
						: formatOsloDate(listing.publishedAt, DATE_PATTERNS.dayMonthYear)
				}
			/>
			<DetailRow
				label="Søknadsfrist"
				value={formatOsloDate(listing.deadline, DATE_PATTERNS.dayMonthYear)}
			/>
		</ArchivedDetails>
	);
}
