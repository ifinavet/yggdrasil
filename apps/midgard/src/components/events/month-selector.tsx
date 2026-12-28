"use client";

import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

export default function MonthSelector({
	months,
	activeMonth,
}: Readonly<{
	months: string[];
	activeMonth: string;
}>) {
	const router = useRouter();
	const path = usePathname();
	const searchParams = useSearchParams();

	const updateSemester = useCallback(
		(month: string) => {
			const params = new URLSearchParams(searchParams);
			params.set("month", month);
			return params.toString();
		},
		[searchParams],
	);

	return (
		<div className="my-6 flex justify-center">
			<div className="mx-6 flex w-full flex-wrap justify-center gap-4 border-b-2 border-primary md:mx-0 md:w-3/5 dark:border-primary-foreground">
				{months.map((month) => (
					<Button
						type="button"
						variant="link"
						key={month}
						className={cn(
							"scroll-m-20 text-3xl font-semibold tracking-tight capitalize hover:cursor-pointer hover:text-muted-foreground hover:no-underline",
							activeMonth !== month && "text-muted-foreground/70",
						)}
						onClick={() => router.push(`${path}?${updateSemester(month)}`)}
					>
						{month}
					</Button>
				))}
			</div>
		</div>
	);
}
