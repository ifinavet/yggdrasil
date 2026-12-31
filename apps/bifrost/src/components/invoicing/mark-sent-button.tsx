"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterAbbreviation } from "@workspace/shared/products";
import { getEventSemester } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { UndoLabel } from "@workspace/ui/components/undo-label";
import { useMutation } from "convex/react";
import { Check, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { InvoiceSummary } from "./invoice-labels";

type InvoiceProps = Readonly<{ invoice: InvoiceSummary }>;

function useInvoiceMarking({ _id: invoiceId, serviceAt }: InvoiceSummary) {
	const markSent = useMutation(api.invoicing.admin.markSent);
	const markUnsent = useMutation(api.invoicing.admin.markUnsent);
	const [isSaving, setIsSaving] = useState(false);

	async function saveMarking(change: () => Promise<void>, fallbackError: string) {
		setIsSaving(true);
		try {
			await change();
		} catch (error) {
			toast.error(getConvexErrorMessage(error, fallbackError));
		} finally {
			setIsSaving(false);
		}
	}

	const reopenInvoice = () =>
		saveMarking(async () => {
			await markUnsent({ invoiceId });
			toast.success("Merkingen er angret");
		}, "Kunne ikke åpne fakturaen igjen.");

	const markInvoiceSent = () =>
		saveMarking(async () => {
			await markSent({ invoiceId });
			toast.success(`Lagt under Sendt ${formatSemesterAbbreviation(getEventSemester(serviceAt))}`, {
				action: { label: <UndoLabel />, onClick: () => void reopenInvoice() },
			});
		}, "Kunne ikke merke fakturaen som sendt.");

	return { isSaving, markInvoiceSent, reopenInvoice };
}

export function MarkSentButton({ invoice }: InvoiceProps) {
	const { isSaving, markInvoiceSent } = useInvoiceMarking(invoice);
	return (
		<Button disabled={isSaving} onClick={() => void markInvoiceSent()}>
			<Check aria-hidden />
			Marker som sendt
		</Button>
	);
}

export function MarkSentCheck({ invoice }: InvoiceProps) {
	const { isSaving, markInvoiceSent } = useInvoiceMarking(invoice);
	return (
		<ActionButton
			hint="Marker som sendt"
			aria-label={`Marker fakturaen til ${invoice.companyName} som sendt`}
			variant="outline"
			size="icon"
			className="rounded-full text-muted-foreground"
			disabled={isSaving}
			onClick={() => void markInvoiceSent()}
		>
			<Check aria-hidden />
		</ActionButton>
	);
}

export function MarkUnsentButton({ invoice }: InvoiceProps) {
	const { isSaving, reopenInvoice } = useInvoiceMarking(invoice);
	return (
		<Button variant="outline" disabled={isSaving} onClick={() => void reopenInvoice()}>
			<Undo2 aria-hidden />
			Angre sendt
		</Button>
	);
}
