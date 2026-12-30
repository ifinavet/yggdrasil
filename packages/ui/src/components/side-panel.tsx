"use client";

import { Sheet, SheetContent } from "@workspace/ui/components/sheet";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { type ReactNode, useRef } from "react";

export function SidePanel({
	isOpen,
	onClose,
	children,
}: Readonly<{ isOpen: boolean; onClose: () => void; children: ReactNode }>) {
	const opener = useRef<Element | null>(null);
	return (
		<Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<SheetContent
				closeLabel="Lukk"
				aria-describedby={undefined}
				className="w-full gap-0 outline-none sm:max-w-md"
				onOpenAutoFocus={(event) => {
					opener.current = document.activeElement;
					focusPanel(event);
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					if (opener.current instanceof HTMLElement) opener.current.focus();
				}}
			>
				{children}
			</SheetContent>
		</Sheet>
	);
}
