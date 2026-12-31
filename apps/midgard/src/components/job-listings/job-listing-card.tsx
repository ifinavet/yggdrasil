import type { Id } from "@workspace/backend/convex/dataModel";
import { LISTING_COLORS } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { Heading } from "@workspace/ui/components/title";
import Image from "next/image";
import Link from "next/link";

export default function JobListingCard({
	listingId,
	type,
	image,
	companyName,
	title,
	teaser,
}: Readonly<{
	listingId: Id<"jobListings">;
	type: string;
	image: string | null;
	companyName: string;
	title: string;
	teaser: string;
}>) {
	return (
		<div
			key={listingId}
			className="flex h-[450px] w-full max-w-80 flex-col overflow-clip rounded-lg bg-raised shadow-md"
		>
			<div
				className={`py-4 text-center ${LISTING_COLORS[type] ?? "bg-idle-surface"} text-lg font-semibold text-primary`}
			>
				{type}
			</div>
			<div className="dark:bg-logo relative h-32 min-h-32 px-10 pt-4 text-black">
				{image ? (
					<Image src={image} alt={companyName} fill className="object-contain px-4 py-2" />
				) : (
					<p className="grid h-full place-content-center text-center text-lg font-semibold wrap-anywhere">
						{companyName}
					</p>
				)}
			</div>
			<div className="flex flex-1 flex-col justify-between gap-6 px-8 pb-6">
				<div className="pt-4">
					<Heading as="h4" size="xl" className="line-clamp-2 text-primary">
						{title}
					</Heading>
					<p className="mt-2 line-clamp-3">{teaser}</p>
				</div>
				<Button asChild variant="contrast" className="mt-4">
					<Link href={`/job-listings/${listingId}`}>Les mer</Link>
				</Button>
			</div>
		</div>
	);
}
