"use client";

import { DropdownMenuContent } from "@workspace/ui/components/dropdown-menu";
import { useSidebar } from "@workspace/ui/components/sidebar";
import type { ReactNode } from "react";

export function UserMenuContent({ children }: Readonly<{ children: ReactNode }>) {
	const { isMobile } = useSidebar();

	return (
		<DropdownMenuContent
			className="min-w-56 rounded-lg max-md:w-(--radix-dropdown-menu-trigger-width)"
			side={isMobile ? "top" : "right"}
			align="end"
		>
			{children}
		</DropdownMenuContent>
	);
}
