import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { LoadingRegion, TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export function MinutesSkeleton() {
	return (
		<Box className="space-y-8 p-4 sm:p-6">
			<TextSkeleton lines={4} />
			<TextSkeleton lines={6} />
			<TextSkeleton lines={4} />
		</Box>
	);
}

export function MeetingSkeleton() {
	return (
		<LoadingRegion label="Laster møtet" className="grid gap-6">
			<Skeleton className="h-8 w-64 max-w-full" />
			<Box className="flex flex-wrap gap-x-10 gap-y-4 p-4">
				{buildPlaceholderKeys("meeting-fact", 4).map((key) => (
					<div key={key} className="space-y-2">
						<Skeleton className="h-4 w-16" />
						<Skeleton className="h-6 w-28" />
					</div>
				))}
			</Box>
			<MinutesSkeleton />
		</LoadingRegion>
	);
}
