"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { Sheet, SheetContent } from "@workspace/ui/components/sheet";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { useState } from "react";
import { InvoiceDetail } from "../invoicing/invoice-detail";

export function InvoicePanel({
	invoiceId,
	onClose,
}: Readonly<{ invoiceId: string | null; onClose: () => void }>) {
	const [shownId, setShownId] = useState(invoiceId);
	if (invoiceId && invoiceId !== shownId) setShownId(invoiceId);

	return (
		<Sheet open={invoiceId !== null} onOpenChange={(open) => !open && onClose()}>
			<SheetContent
				closeLabel="Lukk"
				aria-describedby={undefined}
				className="w-full gap-0 outline-none sm:max-w-md"
				onOpenAutoFocus={focusPanel}
			>
				{shownId && <InvoiceDetail id={shownId as Id<"invoices">} />}
			</SheetContent>
		</Sheet>
	);
}
