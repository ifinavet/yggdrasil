"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { reportRecipientSchema } from "@workspace/shared/feedback/report";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";
import { LabeledField } from "@workspace/ui/components/form-fields";
import { Input } from "@workspace/ui/components/input";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@workspace/ui/components/sheet";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Eye, EyeOff, Pencil } from "lucide-react";
import { useState } from "react";
import { REPORT_DELIVERY_LABELS, REPORT_STATUS_LABELS } from "./status-labels";

type ReportResult = Extract<
	NonNullable<FunctionReturnType<typeof api.feedback.reports.queries.getEventReport>>,
	{ enabled: true }
>;
type Report = NonNullable<ReportResult["report"]>;
type Answers = FunctionReturnType<typeof api.feedback.reports.queries.getReportAnswers>["page"];

function getReportLabel(report: Report): string {
	if (report.status === "revoked" || report.status === "draft") {
		return REPORT_STATUS_LABELS[report.status];
	}
	return REPORT_DELIVERY_LABELS[report.deliveryStatus ?? "pending"];
}

type ReportProps = Readonly<{ report: Report; answers: Answers }>;

export function ReportPreview({ report, answers }: ReportProps) {
	return (
		<Box className="mx-auto max-w-[800px] overflow-hidden">
			<FeedbackReportView report={report} answers={answers} allowExport={false} />
		</Box>
	);
}

export function ReportReview({ report, answers }: ReportProps) {
	const setVisibility = useMutation(api.feedback.reports.mutations.setAnswerVisibility);
	const approve = useMutation(api.feedback.reports.mutations.approve);
	const retry = useMutation(api.feedback.reports.mutations.retryDelivery);
	const revoke = useMutation(api.feedback.reports.mutations.revoke);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const shared = report.status === "approved";
	async function perform(operation: () => Promise<unknown>) {
		setBusy(true);
		setError(undefined);
		try {
			await operation();
		} catch (cause) {
			setError(getConvexErrorMessage(cause, "Kunne ikke lagre endringen. Prøv igjen."));
		} finally {
			setBusy(false);
		}
	}
	const form = useForm({
		defaultValues: { recipientEmail: report.recipientEmail },
		validators: { onSubmit: reportRecipientSchema },
		onSubmit: async ({ value }) =>
			perform(() => approve({ reportId: report._id, revision: report.revision, ...value })),
	});
	const status = getReportLabel(report);
	return (
		<div className="w-full space-y-6">
			<Box
				as="form"
				tone="muted"
				className="p-5"
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
			>
				<fieldset disabled={busy} className="space-y-4">
					<Badge variant="secondary">{status}</Badge>
					<div className="flex flex-wrap items-end gap-4">
						<form.Field name="recipientEmail">
							{(field) => (
								<LabeledField
									field={field}
									label="Send rapporten til"
									fieldClassName="min-w-0 sm:w-auto sm:min-w-64 sm:flex-1"
								>
									{(control) => (
										<Input
											{...control}
											type="email"
											required
											disabled={shared}
											value={shared ? report.recipientEmail : field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) => field.handleChange(event.target.value)}
										/>
									)}
								</LabeledField>
							)}
						</form.Field>
						<div className="flex flex-wrap items-center gap-3">
							{report.totalResponses === 0 ? (
								<p>Rapporten har ingen svar og kan ikke sendes.</p>
							) : null}
							{error ? (
								<p role="alert" className="text-destructive">
									{error}
								</p>
							) : null}
							{!shared ? (
								<Button type="submit" disabled={report.totalResponses === 0}>
									Bekreft og send rapport
								</Button>
							) : null}
							{report.deliveryStatus === "failed" && report.status === "approved" ? (
								<>
									<p>E-posten ble ikke sendt.</p>
									<Button
										type="button"
										onClick={() =>
											void perform(() => retry({ reportId: report._id, revision: report.revision }))
										}
									>
										Prøv utsending på nytt
									</Button>
								</>
							) : null}
							{report.status === "approved" ? (
								<Button
									type="button"
									variant="outline"
									onClick={() =>
										void perform(() => revoke({ reportId: report._id, revision: report.revision }))
									}
								>
									Trekk tilbake tilgang
								</Button>
							) : null}
						</div>
					</div>
				</fieldset>
			</Box>
			<div className="flex justify-end">
				<Sheet>
					<SheetTrigger asChild>
						<Button variant="outline">
							<Pencil aria-hidden="true" />
							Rediger tekstsvar
						</Button>
					</SheetTrigger>
					<SheetContent className="overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
						<SheetHeader>
							<SheetTitle>Tekstsvar</SheetTitle>
						</SheetHeader>
						<div className="p-4">
							<div className="flex items-center justify-between gap-3">
								<Heading size="xl">Tekstsvar</Heading>
								<Badge variant="secondary">
									{answers.filter((answer) => !answer.visible).length} skjult
								</Badge>
							</div>
							{report.questions
								.filter((question) => question.type === "text" || question.allowOther)
								.map((question) => (
									<section key={question.key} className="mt-6">
										<h3 className="mb-3 font-semibold">
											{question.label}
											{question.allowOther ? (
												<span className="block text-sm font-normal text-muted-foreground">
													Annet
												</span>
											) : null}
										</h3>
										{answers
											.filter((answer) => answer.fieldKey === question.key)
											.map((answer) => (
												<div
													key={answer.id}
													className={cn(
														"my-2 flex min-w-0 items-start gap-3 rounded-md p-3",
														!answer.visible && "bg-muted text-muted-foreground",
													)}
												>
													<blockquote className="min-w-0 flex-1 wrap-break-word whitespace-pre-wrap">
														{answer.text}
													</blockquote>
													<Button
														type="button"
														variant="ghost"
														size="icon"
														disabled={shared || busy}
														title={
															answer.visible
																? "Skjul svaret fra rapporten"
																: "Vis svaret i rapporten"
														}
														aria-label={`${answer.visible ? "Skjul svaret fra rapporten" : "Vis svaret i rapporten"}: ${answer.text}`}
														aria-pressed={answer.visible}
														onClick={() =>
															void perform(() =>
																setVisibility({
																	reportId: report._id,
																	revision: report.revision,
																	answerId: answer.id,
																	visible: !answer.visible,
																}),
															)
														}
													>
														{answer.visible ? (
															<Eye aria-hidden="true" />
														) : (
															<EyeOff aria-hidden="true" />
														)}
													</Button>
												</div>
											))}
									</section>
								))}
						</div>
					</SheetContent>
				</Sheet>
			</div>
			<ReportPreview report={report} answers={answers} />
		</div>
	);
}
