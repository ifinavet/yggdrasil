"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { SidePanel } from "@workspace/ui/components/side-panel";
import { useState } from "react";
import { InvoiceDetail } from "../invoicing/invoice-detail";

export function InvoicePanel({
	invoiceId,
	onClose,
}: Readonly<{ invoiceId: string | null; onClose: () => void }>) {
	const [openInvoiceId, setOpenInvoiceId] = useState(invoiceId);
	if (invoiceId && invoiceId !== openInvoiceId) setOpenInvoiceId(invoiceId);

	return (
		<SidePanel isOpen={invoiceId !== null} onClose={onClose}>
			{openInvoiceId && <InvoiceDetail id={openInvoiceId as Id<"invoices">} />}
		</SidePanel>
	);
}
