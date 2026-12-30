import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageSkeleton } from "./page-skeleton";

export function AppSkeleton() {
	return (
		<div className="flex min-h-svh w-full bg-sidebar">
			<div inert className="hidden w-64 shrink-0 flex-col gap-4 p-4 md:flex">
				<Skeleton className="mx-auto my-4 h-12 w-40 bg-sidebar-accent" />
				{buildPlaceholderKeys("sidebar-link", 9).map((key) => (
					<Skeleton key={key} className="h-5 w-3/4 bg-sidebar-accent" />
				))}
			</div>
			<main className="min-w-0 flex-1 bg-background md:m-2 md:ml-0 md:rounded-xl md:shadow-sm">
				<div className="h-12 border-b" />
				<div className="p-4">
					<PageSkeleton />
				</div>
			</main>
		</div>
	);
}
