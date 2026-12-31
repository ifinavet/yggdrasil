"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useMutation } from "convex/react";
import { toast } from "sonner";

export function CancelInvoiceButton({ invoiceId }: Readonly<{ invoiceId: Id<"invoices"> }>) {
	const cancel = useMutation(api.invoicing.admin.cancel);

	const cancelInvoice = async () => {
		try {
			await cancel({ invoiceId });
			toast.success("Fakturaen er avbrutt.");
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke avbryte fakturaen."));
		}
	};

	return (
		<ConfirmButton
			align="start"
			trigger={
				<Button variant="ghost" className="text-destructive">
					Avbryt faktura
				</Button>
			}
			title="Avbryte fakturaen?"
			description="Fakturaen fjernes fra listen over det som skal faktureres. Dette kan ikke angres her."
			cancelLabel="Behold"
			confirmLabel="Avbryt faktura"
			isDestructive
			onConfirm={cancelInvoice}
		/>
	);
}
