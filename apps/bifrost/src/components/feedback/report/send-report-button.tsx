"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { reportRecipientSchema } from "@workspace/shared/feedback/report";
import { Button } from "@workspace/ui/components/button";
import { TextField } from "@workspace/ui/components/form-fields";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@workspace/ui/components/sheet";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { useMutation } from "convex/react";
import { Check, Clock, type LucideIcon, RotateCw, Send, TriangleAlert, Undo2 } from "lucide-react";
import { useState } from "react";
import type { useEventTracking } from "@/components/events/use-event-tracking";
import { REPORT_DELIVERY_LABELS } from "../status-labels";
import { COMPANY_PREVIEW_TITLE, CompanyReportPreview } from "./company-report-preview";
import type { PreparedReport, ReportAnswers } from "./use-event-report";

type DeliveryStatus = keyof typeof REPORT_DELIVERY_LABELS;
type ReportProps = Readonly<{
	report: PreparedReport;
	track: ReturnType<typeof useEventTracking>;
}>;

const SAVE_ERROR = "Kunne ikke lagre endringen. Prøv igjen.";
const DELIVERY_BUTTONS: Record<DeliveryStatus, { icon: LucideIcon; label: string }> = {
	pending: { icon: Clock, label: "Sendes" },
	queued: { icon: Clock, label: "Sendes" },
	delivered: { icon: Check, label: "Sendt" },
	failed: { icon: TriangleAlert, label: "Ikke sendt" },
};

const ErrorText = ({ children }: Readonly<{ children: string }>) =>
	children ? (
		<p role="alert" className="text-destructive">
			{children}
		</p>
	) : null;

function RecipientForm({ report, track, onSent }: ReportProps & Readonly<{ onSent: () => void }>) {
	const approve = useMutation(api.feedback.reports.mutations.approve);
	const { pending, error, run } = useAsyncAction();
	const isEmpty = report.totalResponses === 0;
	const form = useForm({
		defaultValues: { recipientEmail: report.recipientEmail },
		validators: { onSubmit: reportRecipientSchema },
		onSubmit: async ({ value }) => {
			await run(
				() => approve({ reportId: report._id, revision: report.revision, ...value }),
				() => {
					track("report_sent");
					onSent();
				},
				SAVE_ERROR,
			);
		},
	});
	return (
		<form
			noValidate
			className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<form.Field name="recipientEmail">
				{(field) => <TextField field={field} type="email" label="Mottaker" />}
			</form.Field>
			<Button type="submit" disabled={pending || isEmpty} className="sm:mt-7">
				<Send aria-hidden />
				Godkjenn og send
			</Button>
			{isEmpty && <p>Rapporten har ingen svar og kan ikke sendes.</p>}
			<ErrorText>{error}</ErrorText>
		</form>
	);
}

function SentDetails({ report, track }: ReportProps) {
	const retry = useMutation(api.feedback.reports.mutations.retryDelivery);
	const revoke = useMutation(api.feedback.reports.mutations.revoke);
	const { pending, error, run } = useAsyncAction();
	const target = { reportId: report._id, revision: report.revision };
	return (
		<div className="flex flex-wrap items-center gap-3">
			<div className="min-w-0 flex-1 basis-48">
				<p className="font-medium wrap-anywhere">{report.recipientEmail}</p>
				<p className="text-muted-foreground">
					{REPORT_DELIVERY_LABELS[report.deliveryStatus ?? "pending"]}
				</p>
			</div>
			{report.deliveryStatus === "failed" && (
				<Button
					type="button"
					disabled={pending}
					onClick={() => void run(() => retry(target), undefined, SAVE_ERROR)}
				>
					<RotateCw aria-hidden />
					Prøv på nytt
				</Button>
			)}
			<Button
				type="button"
				variant="outline"
				disabled={pending}
				onClick={() =>
					void run(
						() => revoke(target),
						() => track("report_revoked"),
						SAVE_ERROR,
					)
				}
			>
				<Undo2 aria-hidden />
				Trekk tilbake tilgang
			</Button>
			<ErrorText>{error}</ErrorText>
		</div>
	);
}

export function SendReportButton({
	report,
	answers,
	track,
}: ReportProps & Readonly<{ answers: ReportAnswers }>) {
	const [isOpen, setOpen] = useState(false);
	const isShared = report.status === "approved";
	const { icon: Icon, label } = isShared
		? DELIVERY_BUTTONS[report.deliveryStatus ?? "pending"]
		: { icon: Send, label: "Send" };
	return (
		<Sheet
			open={isOpen}
			onOpenChange={(isOpening) => {
				setOpen(isOpening);
				if (isOpening) track("report_previewed", { isShared });
			}}
		>
			<SheetTrigger asChild>
				<Button type="button" variant={isShared ? "outline" : "default"}>
					<Icon aria-hidden />
					{label}
				</Button>
			</SheetTrigger>
			<SheetContent
				aria-describedby={undefined}
				className="w-full gap-0 outline-none sm:max-w-4xl"
				onOpenAutoFocus={focusPanel}
			>
				<SheetHeader className="shrink-0 gap-4 border-b text-sm">
					<SheetTitle>{COMPANY_PREVIEW_TITLE}</SheetTitle>
					{isShared ? (
						<SentDetails report={report} track={track} />
					) : (
						<RecipientForm report={report} track={track} onSent={() => setOpen(false)} />
					)}
				</SheetHeader>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<CompanyReportPreview report={report} answers={answers} />
				</div>
			</SheetContent>
		</Sheet>
	);
}
