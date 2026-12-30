"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { useMutation } from "convex/react";
import { Check, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type InvoiceTarget = Readonly<{ invoiceId: Id<"invoices"> }>;

function useInvoiceMarking({ invoiceId }: InvoiceTarget) {
	const markSent = useMutation(api.invoicing.admin.markSent);
	const markUnsent = useMutation(api.invoicing.admin.markUnsent);
	const [saving, setSaving] = useState(false);

	async function save(change: () => Promise<void>, fallbackError: string) {
		setSaving(true);
		try {
			await change();
		} catch (error) {
			toast.error(getConvexErrorMessage(error, fallbackError));
		} finally {
			setSaving(false);
		}
	}

	const reopen = () =>
		save(async () => {
			await markUnsent({ invoiceId });
			toast.success("Merkingen er angret");
		}, "Kunne ikke åpne fakturaen igjen.");

	const send = () =>
		save(async () => {
			await markSent({ invoiceId });
			toast.success("Merket som sendt", {
				action: { label: "Angre", onClick: () => void reopen() },
			});
		}, "Kunne ikke merke fakturaen som sendt.");

	return { saving, send, reopen };
}

export function MarkSentButton(target: InvoiceTarget) {
	const { saving, send } = useInvoiceMarking(target);
	return (
		<Button disabled={saving} onClick={() => void send()}>
			<Check aria-hidden />
			Marker som sendt
		</Button>
	);
}

export function MarkSentCheck({
	companyName,
	...target
}: InvoiceTarget & Readonly<{ companyName: string }>) {
	const { saving, send } = useInvoiceMarking(target);
	return (
		<ActionButton
			hint="Marker som sendt"
			aria-label={`Marker fakturaen til ${companyName} som sendt`}
			variant="outline"
			size="icon"
			className="rounded-full text-muted-foreground"
			disabled={saving}
			onClick={() => void send()}
		>
			<Check aria-hidden />
		</ActionButton>
	);
}

export function MarkUnsentButton(target: InvoiceTarget) {
	const { saving, reopen } = useInvoiceMarking(target);
	return (
		<Button variant="outline" disabled={saving} onClick={() => void reopen()}>
			<Undo2 aria-hidden />
			Angre sendt
		</Button>
	);
}
