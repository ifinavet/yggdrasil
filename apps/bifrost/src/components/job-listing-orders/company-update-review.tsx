import { api } from "@workspace/backend/convex/api";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { buildCompanyChangeRows, type CompanyChangeRow, type CompanyUpdate } from "./order-review";

const UPDATE_STATUS_LABELS = {
	approved: "Endring godkjent",
	rejected: "Endring avvist",
} as const;

export function CompanyUpdateReview({ update }: Readonly<{ update: CompanyUpdate }>) {
	const decideUpdate = useMutation(api.jobListingOrders.admin.decideUpdate);
	const [isDeciding, setIsDeciding] = useState(false);

	async function decide(approve: boolean) {
		setIsDeciding(true);
		try {
			await decideUpdate({ requestId: update._id, approve });
			toast.success(approve ? "Endringen er godkjent" : "Endringen er avvist");
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke behandle endringen."));
		} finally {
			setIsDeciding(false);
		}
	}

	return (
		<Box tone="plain" className="flex flex-col gap-4 p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm font-medium">Endring i bedriftsinformasjonen</p>
				{update.status === "pending" ? (
					<Badge variant="outline">Endring venter</Badge>
				) : (
					<Badge variant="muted">{UPDATE_STATUS_LABELS[update.status]}</Badge>
				)}
			</div>
			<div className="grid grid-cols-[max-content_1fr_1fr] gap-x-6 gap-y-4 text-sm">
				<span />
				<span className="text-muted-foreground">Før</span>
				<span className="text-muted-foreground">Etter</span>
				{buildCompanyChangeRows(update).map((row) => (
					<ChangeRow key={row.key} row={row} />
				))}
			</div>
			{update.status === "pending" && (
				<div className="flex justify-end gap-2">
					<Button variant="outline" disabled={isDeciding} onClick={() => void decide(false)}>
						Avvis endring
					</Button>
					<Button disabled={isDeciding} onClick={() => void decide(true)}>
						Godkjenn endring
					</Button>
				</div>
			)}
		</Box>
	);
}

function ChangeRow({ row }: Readonly<{ row: CompanyChangeRow }>) {
	return (
		<>
			<span className="font-medium">{row.label}</span>
			<div className="min-w-0 break-words text-muted-foreground">
				<ChangeValue row={row} value={row.before} />
			</div>
			<div className="min-w-0 break-words">
				<ChangeValue row={row} value={row.after} />
			</div>
		</>
	);
}

function ChangeValue({
	row,
	value,
}: Readonly<{ row: CompanyChangeRow; value: CompanyChangeRow["after"] }>) {
	if (value === undefined || value === null) return <span>Ikke satt</span>;
	if (row.key === "logoUrl") return <CompanyLogo name={row.label} url={value} size="lg" />;
	if (row.key === "description")
		return <SafeHtml html={value} className="prose prose-sm dark:prose-invert" />;
	return <span>{value}</span>;
}
