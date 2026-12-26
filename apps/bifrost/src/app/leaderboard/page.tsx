import type { Metadata } from "next";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { LeaderboardView } from "@/components/leaderboard/leaderboard-view";

export const metadata: Metadata = {
	title: "Leaderboard",
};

export const instant = false;

export default function LeaderboardPage() {
	return (
		<>
			<PageBreadcrumb className="mb-4" trail={[{ label: "Leaderboard" }]} />
			<LeaderboardView />
		</>
	);
}
