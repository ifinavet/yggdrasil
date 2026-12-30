"use client";

import { dark } from "@clerk/ui/themes";
import { UserProfile } from "@workspace/auth/client";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useTheme } from "next-themes";

export function DynamicUserProfile() {
	const { resolvedTheme } = useTheme();

	return (
		<UserProfile
			appearance={resolvedTheme === "dark" ? { theme: dark } : undefined}
			fallback={
				<LoadingRegion label="Laster profilen">
					<Skeleton className="h-[44rem] w-[55rem] max-w-full rounded-xl" />
				</LoadingRegion>
			}
		/>
	);
}
