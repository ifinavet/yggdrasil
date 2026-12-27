import type { ReactNode } from "react";

export function PageTitle({ children }: Readonly<{ children?: ReactNode }>) {
	return (
		<div className="flex min-h-10 items-center justify-between gap-2">
			<h2 className="text-2xl font-semibold tracking-tight max-[22rem]:text-xl">Organisasjon</h2>
			<div className="flex items-center gap-1 sm:gap-2">{children}</div>
		</div>
	);
}
