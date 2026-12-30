import type { AnyFieldApi } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { matchRowProduct } from "@workspace/shared/products";
import { VENUE_LABELS } from "@workspace/shared/semester/labels";
import { MAX_OFFER_COMMENT_LENGTH } from "@workspace/shared/semester/limits";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Textarea } from "@workspace/ui/components/textarea";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import { ChevronLeft } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useRef } from "react";
import { ErrorLine, linkClass } from "@/components/form-controls";
import { formatFieldError } from "@/components/input-cards/question-block";
import { COMPANY_OFFER_COPY as COPY } from "@/lib/company-offer-copy";
import { formatOfferDayHeading } from "@/lib/company-offer-format";
import type { KnownOffer } from "./company-offer";

export function OfferTitle({ className, ...props }: ComponentProps<typeof Heading>) {
	return (
		<Heading as="h1" size="xl" className={cn("text-primary outline-none", className)} {...props} />
	);
}

export function OfferDayCard({
	date,
	note,
	tone = "open",
}: Readonly<{ date: string; note: ReactNode; tone?: "open" | "accepted" | "replaced" }>) {
	return (
		<div
			className={cn(
				"mt-[18px] rounded-[14px] p-[18px]",
				tone === "open" && "bg-primary text-primary-foreground",
				tone === "accepted" &&
					"bg-[color-mix(in_oklab,var(--success)_12%,transparent)] text-foreground",
				tone === "replaced" && "bg-muted text-muted-foreground",
			)}
		>
			<p
				className={cn(
					"m-0 text-xl leading-tight font-bold tabular-nums",
					tone === "replaced" && "line-through",
				)}
			>
				{formatOfferDayHeading(date)}
			</p>
			<p
				className={cn(
					"m-0 mt-[3px] text-caption",
					tone === "open" ? "text-[oklch(0.88_0.02_274)]" : "text-muted-foreground",
				)}
			>
				{note}
			</p>
		</div>
	);
}

export function OfferFacts({ offer }: Readonly<{ offer: KnownOffer }>) {
	const { facts } = COPY;
	return (
		<Box as="dl" className="m-0 mt-3 rounded-xl px-4 py-1">
			<Fact label={facts.type}>
				{matchRowProduct(useQuery(api.products.queries.listEvent) ?? [], offer)?.name}
			</Fact>
			<Fact label={facts.students}>{facts.formatStudentLimit(offer.maxStudents)}</Fact>
			<Fact label={facts.venue}>{VENUE_LABELS[offer.venue]}</Fact>
			{offer.termsUrl && (
				<Fact label={facts.terms}>
					<a
						href={offer.termsUrl}
						target="_blank"
						rel="noreferrer"
						className={cn(linkClass, "text-caption font-semibold whitespace-nowrap")}
					>
						{facts.termsLink}
					</a>
				</Fact>
			)}
		</Box>
	);
}

function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<div className="flex justify-between gap-3 border-t border-border py-[11px] text-sm first:border-t-0">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="m-0 min-w-0 text-right">{children}</dd>
		</div>
	);
}

export function ContactLink() {
	return (
		<a href={`mailto:${COMPANY_CONTACT_EMAIL}`} className="underline underline-offset-[3px]">
			{COMPANY_CONTACT_EMAIL}
		</a>
	);
}

export function StepHeader({
	title,
	onBack,
	children,
}: Readonly<{ title: string; onBack: () => void; children: ReactNode }>) {
	const heading = useRef<HTMLHeadingElement>(null);

	useEffect(() => {
		heading.current?.focus();
	}, []);

	return (
		<>
			<Button
				variant="link"
				size="inline"
				type="button"
				onClick={onBack}
				className="mt-3 -ml-1 px-1 font-semibold"
			>
				<ChevronLeft className="size-4" aria-hidden />
				{COPY.back}
			</Button>
			<OfferTitle ref={heading} tabIndex={-1} className="mt-2">
				{title}
			</OfferTitle>
			<p className="m-0 mt-2 text-sm leading-normal">{children}</p>
		</>
	);
}

export function CommentField({
	field,
	id,
	label,
}: Readonly<{ field: AnyFieldApi; id: string; label: string }>) {
	const error = formatFieldError(field);
	const errorId = `${id}-error`;

	return (
		<div className="mt-[22px]">
			<label htmlFor={id} className="mb-2.5 block text-base font-semibold">
				{label}{" "}
				<span className="text-caption font-normal text-muted-foreground">{COPY.optional}</span>
			</label>
			<Textarea
				inputSize="lg"
				id={id}
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={(event) => field.handleChange(event.target.value)}
				maxLength={MAX_OFFER_COMMENT_LENGTH}
				aria-invalid={Boolean(error) || undefined}
				aria-describedby={error ? errorId : undefined}
				className="min-h-[96px] max-sm:min-h-[96px]"
			/>
			{error && <ErrorLine id={errorId}>{error}</ErrorLine>}
		</div>
	);
}
