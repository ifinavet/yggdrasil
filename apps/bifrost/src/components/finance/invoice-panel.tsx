"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { SidePanel } from "@workspace/ui/components/side-panel";
import { useState } from "react";
import { InvoiceDetail } from "../invoicing/invoice-detail";

export function InvoicePanel({
	invoiceId,
	onClose,
}: Readonly<{ invoiceId: string | null; onClose: () => void }>) {
	const [shownId, setShownId] = useState(invoiceId);
	if (invoiceId && invoiceId !== shownId) setShownId(invoiceId);

	return (
		<SidePanel isOpen={invoiceId !== null} onClose={onClose}>
			{shownId && <InvoiceDetail id={shownId as Id<"invoices">} />}
		</SidePanel>
	);
}
