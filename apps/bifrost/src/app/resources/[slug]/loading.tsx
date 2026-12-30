import { LoadingRegion, TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { Separator } from "@workspace/ui/components/separator";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function ResourceLoading() {
	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Ressurser", href: "/resources" },
					{ label: <Skeleton className="h-4 w-32" /> },
				]}
			/>
			<LoadingRegion label="Laster ressursen">
				<Skeleton className="mx-auto h-10 w-96 max-w-full md:h-12" />
				<Skeleton className="mt-4 h-5 w-64 max-w-full" />
				<Separator className="my-4" />
				<div className="mx-auto mt-8 max-w-[80ch] space-y-8 px-4">
					<TextSkeleton lines={6} />
					<TextSkeleton lines={4} />
					<TextSkeleton lines={6} />
				</div>
			</LoadingRegion>
		</>
	);
}
