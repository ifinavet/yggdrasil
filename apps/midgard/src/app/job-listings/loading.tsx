import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Title } from "@workspace/ui/components/title";
import JobListingBanner from "@/components/job-listings/job-listing-banner";
import JobListingCardSkeleton from "@/components/loaders/job-listing-card-skeleton";
import TitleSkeleton from "@/components/loaders/title-skeleton";

export default function JobListingsLoading() {
	return (
		<div className="box-border space-y-6">
			<Title className="mx-auto max-w-6xl">
				<TitleSkeleton />
			</Title>

			<div className="flex w-full max-w-[1300px] flex-col gap-4 sm:mx-auto md:flex-row">
				<Box
					tone="plain"
					className="hidden h-fit w-fit space-y-6 px-4 py-6 shadow-xs md:inline-block"
				>
					<div>
						<Skeleton className="h-10 w-[220px]" />
					</div>

					<div className="space-y-3">
						<Skeleton className="h-4 w-32" />
						<div className="space-y-2">
							{buildPlaceholderKeys("listing-type-filter", 4).map((key) => (
								<div className="flex items-center gap-2" key={key}>
									<Skeleton className="h-4 w-4 rounded-full" />
									<Skeleton className="h-4 w-24" />
								</div>
							))}
						</div>
					</div>

					<div className="space-y-3">
						<Skeleton className="h-4 w-40" />
						<div className="space-y-2">
							{buildPlaceholderKeys("company-filter", 5).map((key) => (
								<div className="flex items-center gap-2" key={key}>
									<Skeleton className="h-4 w-4 rounded-full" />
									<Skeleton className="h-4 w-32" />
								</div>
							))}
						</div>
					</div>

					<div>
						<Skeleton className="h-9 w-full rounded-md" />
					</div>
				</Box>

				<div className="mx-6 inline-block w-fit md:hidden">
					<Skeleton className="h-12 w-40 rounded-md" />
				</div>

				<div className="grid w-full min-w-0 grid-cols-1 items-center gap-6 px-6 sm:grid-cols-2 lg:grid-cols-3">
					{buildPlaceholderKeys("job-listing-card", 6).map((key) => (
						<JobListingCardSkeleton key={key} />
					))}
				</div>
			</div>

			<JobListingBanner className="mt-12" />
		</div>
	);
}
