import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/common/page-skeleton";

type RightsGateProps = Readonly<{
	hasRights: () => Promise<boolean>;
	children: React.ReactNode;
}>;

async function RightsCheck({ hasRights, children }: RightsGateProps) {
	return (await hasRights()) ? children : redirect("/");
}

export function RightsGate({ hasRights, children }: RightsGateProps) {
	return (
		<Suspense fallback={<PageSkeleton />}>
			<RightsCheck hasRights={hasRights}>{children}</RightsCheck>
		</Suspense>
	);
}
