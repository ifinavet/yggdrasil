import { api } from "@workspace/backend/convex/api";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { matchRowProduct } from "@workspace/shared/products";
import { ESCAPE_LABELS, formatStudentRange, VENUE_LABELS } from "@workspace/shared/semester/labels";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { formatDay } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { linkClass } from "@/components/form-controls";
import { compactDateList, formatBillingLines } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";

const ROWS = COPY.receipt.rows;

type Receipt = Extract<
	FunctionReturnType<typeof api.semesterPlanning.applications.confirmation.confirm>,
	{ state: "confirmed" }
>["receipt"];

export function ApplicationReceipt({ receipt }: Readonly<{ receipt: Receipt }>) {
	const { company } = receipt;

	return (
		<div className="pt-1.5">
			<div className="mt-1 grid size-[46px] place-items-center rounded-xl bg-info-surface text-info-surface-foreground">
				<Check aria-hidden className="size-6" strokeWidth={2.4} />
			</div>
			<Heading as="h1" size="xl" className="mt-4 text-primary">
				{COPY.receipt.title}
			</Heading>
			<p className="m-0 mt-2 text-sm leading-normal">
				{receipt.late || !receipt.applicationDeadline
					? COPY.receipt.lateBody
					: COPY.receipt.body(formatDay(receipt.applicationDeadline, "dayMonth"))}
			</p>
			<p className="m-0 mt-2 text-caption text-muted-foreground">{COPY.receipt.keep}</p>

			<Box
				as="section"
				aria-labelledby="receipt-summary"
				className="mt-[18px] rounded-xl px-4 py-3.5"
			>
				<h2
					id="receipt-summary"
					className="m-0 mb-2.5 text-caption font-semibold text-muted-foreground"
				>
					{COPY.receipt.summary}
				</h2>
				<dl className="m-0 grid grid-cols-[92px_1fr] gap-y-[9px] text-caption tabular-nums">
					<Row label={ROWS.company}>
						{company.name}
						<br />
						<span className="text-muted-foreground">{formatOrgNumber(company.orgNumber)}</span>
					</Row>
					<Row label={ROWS.type}>
						{matchRowProduct(useQuery(api.products.queries.listEvent) ?? [], receipt)?.name}
					</Row>
					<Row label={ROWS.students}>
						{formatStudentRange(receipt.minStudents, receipt.maxStudents)}
					</Row>
					<Row label={ROWS.dates}>{compactDateList(receipt.availableDates)}</Row>
					<Row label={ROWS.venue}>{VENUE_LABELS[receipt.venue]}</Row>
					<Row label={ROWS.escape}>{ESCAPE_LABELS[receipt.wantsToUseEscape]}</Row>
					<Row label={ROWS.invoice}>
						{formatBillingLines(receipt.billing).map((line) => (
							<span key={line} className="block break-words whitespace-pre-line">
								{line}
							</span>
						))}
					</Row>
				</dl>
			</Box>

			<p className="m-0 mt-[18px] text-center text-caption text-muted-foreground">
				{COPY.receipt.wrong}{" "}
				<a href={`mailto:${COMPANY_CONTACT_EMAIL}`} className={linkClass}>
					{COMPANY_CONTACT_EMAIL}
				</a>
			</p>
		</div>
	);
}

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<>
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="m-0 min-w-0 break-words">{children}</dd>
		</>
	);
}
