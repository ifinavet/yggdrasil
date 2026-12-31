"use client";

import { api } from "@workspace/backend/convex/api";
import { ORDER_RECEIPT_REDIRECT_SECONDS } from "@workspace/shared/job-listing-orders";
import { formatNokFromOre } from "@workspace/shared/products";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Note } from "@workspace/ui/components/note";
import { Textarea } from "@workspace/ui/components/textarea";
import { Heading } from "@workspace/ui/components/title";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, Printer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, type SubmitEvent, useCallback, useState } from "react";
import { receiptCopy } from "@/lib/job-listing-order/copy";
import { useRedirectCountdown } from "@/lib/use-redirect-countdown";

type Receipt = Extract<
	FunctionReturnType<typeof api.jobListingOrders.orders.confirm>,
	{ state: "confirmed" }
>["receipt"];

export function OrderReceipt({ token, receipt }: Readonly<{ token: string; receipt: Receipt }>) {
	const router = useRouter();
	const [isPaused, setIsPaused] = useState(false);
	const goHome = useCallback(() => router.replace("/"), [router]);
	const remaining = useRedirectCountdown(ORDER_RECEIPT_REDIRECT_SECONDS, isPaused, goHome);

	return (
		<div
			className="mx-auto w-full max-w-3xl pt-7 print:max-w-none print:pt-0"
			onFocusCapture={() => setIsPaused(true)}
		>
			<div className="mb-5 grid size-16 animate-in place-items-center rounded-full bg-success text-white duration-500 zoom-in-50 fade-in motion-reduce:animate-none print:hidden">
				<Check className="size-9" strokeWidth={3} />
			</div>
			<Heading as="h1" size="xl" className="mb-2 text-primary">
				{receiptCopy.title}
			</Heading>
			<p className="m-0 mb-6 text-sm">{receiptCopy.body}</p>
			<Box
				as="dl"
				tone="plain"
				className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 rounded-xl p-5 text-sm print:border-black"
			>
				<ReceiptRow label={receiptCopy.reference}>
					<span className="font-mono font-semibold">{receipt.reference}</span>
				</ReceiptRow>
				<ReceiptRow label={receiptCopy.company}>{receipt.companyName}</ReceiptRow>
				<ReceiptRow label={receiptCopy.product}>{receipt.productName}</ReceiptRow>
				<ReceiptRow label={receiptCopy.quantity}>{receipt.quantity}</ReceiptRow>
				<ReceiptRow label={receiptCopy.price}>
					<span className="font-semibold">{formatNokFromOre(receipt.priceOre)}</span>
				</ReceiptRow>
				<ReceiptRow label={receiptCopy.contact}>{receipt.contactEmail}</ReceiptRow>
				<ReceiptRow label={receiptCopy.listings}>
					<ul className="m-0 flex list-none flex-col gap-1 p-0">
						{receipt.titles.map((title, index) => (
							<li key={`${index.toString()}-${title}`}>{title}</li>
						))}
					</ul>
				</ReceiptRow>
			</Box>
			{receipt.updateRequested && (
				<Note className="mt-4 print:bg-transparent print:px-0 print:text-foreground">
					{receiptCopy.updateRequested}
				</Note>
			)}
			<div className="mt-6 flex flex-wrap gap-3 print:hidden">
				<Button asChild>
					<Link href="/" replace>
						{receiptCopy.home}
					</Link>
				</Button>
				<Button type="button" variant="outline" onClick={() => window.print()}>
					<Printer className="size-4" />
					{receiptCopy.print}
				</Button>
			</div>
			{!isPaused && (
				<p className="mt-3 text-sm text-muted-foreground print:hidden" aria-live="off">
					{receiptCopy.redirect(remaining)}
				</p>
			)}
			{!receipt.feedbackGiven && <ReceiptFeedback token={token} />}
		</div>
	);
}

function ReceiptRow({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<>
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="m-0 min-w-0">{children}</dd>
		</>
	);
}

type FeedbackState =
	{ status: "idle" | "sending" | "sent" } | { status: "failed"; message: string };

function ReceiptFeedback({ token }: Readonly<{ token: string }>) {
	const saveFeedback = useMutation(api.jobListingOrders.orders.saveFeedback);
	const [feedback, setFeedback] = useState("");
	const [state, setState] = useState<FeedbackState>({ status: "idle" });

	if (state.status === "sent") {
		return (
			<output className="mt-8 block text-sm text-muted-foreground print:hidden">
				{receiptCopy.feedbackThanks}
			</output>
		);
	}

	const onSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!feedback.trim()) return;
		setState({ status: "sending" });
		try {
			await saveFeedback({ token, feedback: feedback.trim() });
			setState({ status: "sent" });
		} catch (error) {
			setState({
				status: "failed",
				message: getConvexErrorMessage(error, receiptCopy.feedbackFailed),
			});
		}
	};

	return (
		<form
			onSubmit={(event) => void onSubmit(event)}
			className="mt-10 flex flex-col gap-3 border-t pt-6 print:hidden"
		>
			<FieldLabel htmlFor="order-feedback">{receiptCopy.feedback}</FieldLabel>
			<Textarea
				id="order-feedback"
				rows={3}
				value={feedback}
				onChange={(event) => setFeedback(event.target.value)}
			/>
			{state.status === "failed" && <FieldError>{state.message}</FieldError>}
			<Button
				type="submit"
				variant="outline"
				className="w-fit"
				disabled={state.status === "sending" || !feedback.trim()}
			>
				{state.status === "sending" ? receiptCopy.feedbackSending : receiptCopy.feedbackSubmit}
			</Button>
		</form>
	);
}
