import { Button } from "@workspace/ui/components/button";
import type { PaginationStatus } from "convex/react";

export function LoadMoreButton({
	status,
	onLoadMore,
}: Readonly<{ status: PaginationStatus; onLoadMore: () => void }>) {
	if (status !== "CanLoadMore" && status !== "LoadingMore") return null;
	return (
		<Button variant="outline" disabled={status === "LoadingMore"} onClick={onLoadMore}>
			Vis flere
		</Button>
	);
}
