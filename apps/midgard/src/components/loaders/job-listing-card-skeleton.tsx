import { Skeleton } from "@workspace/ui/components/skeleton";

export default function JobListingCardSkeleton() {
	return (
		<div className="flex h-[450px] w-80 flex-col overflow-clip rounded-lg bg-raised shadow-md dark:bg-primary">
			<Skeleton className="mb-6 h-12 w-full rounded-none" />

			<div className="relative h-32 min-h-32 px-10">
				<Skeleton className="h-full w-full rounded-md" />
			</div>

			<div className="flex flex-1 flex-col justify-between gap-6 px-8 pb-6">
				<div className="pt-4">
					<Skeleton className="mx-auto h-7 w-3/4 rounded-md" />
					<div className="mt-2 space-y-2">
						<Skeleton className="h-4 w-full rounded-md" />
						<Skeleton className="h-4 w-full rounded-md" />
						<Skeleton className="h-4 w-2/3 rounded-md" />
					</div>
				</div>
				<Skeleton className="mt-4 h-10 w-full rounded-md" />
			</div>
		</div>
	);
}
