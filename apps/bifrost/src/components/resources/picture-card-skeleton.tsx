import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export function PictureCardSkeleton() {
	return (
		<Card className="h-full gap-1 overflow-hidden border-0 pt-0 pb-5 shadow-sm">
			<Skeleton className="mb-4 h-28 rounded-none" />
			<CardHeader>
				<Skeleton className="h-6 w-2/3" />
			</CardHeader>
			<CardContent>
				<TextSkeleton lines={3} />
			</CardContent>
		</Card>
	);
}
