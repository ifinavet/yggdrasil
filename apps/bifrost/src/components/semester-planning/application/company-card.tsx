import { formatOrgNumber, normalizeOrgNumber } from "@workspace/shared/semester/org-number";
import { Badge } from "@workspace/ui/components/badge";
import { Box } from "@workspace/ui/components/box";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Building2, ExternalLink, Plus } from "lucide-react";
import Link from "next/link";
import { createCompanyHref } from "@/components/companies/company-draft";
import { CompanyUpdateReview } from "@/components/job-listing-orders/company-update-review";
import type { ApplicationDetails } from "./model";
import { CardSection } from "./section";

const LINK = "inline-flex items-center gap-1 underline underline-offset-3 hover:text-foreground";

export function CompanyCard({ details }: Readonly<{ details: ApplicationDetails }>) {
	const { application, companyId, companyName, companyUpdate } = details;
	const { newCompany, registry } = application;
	const applicant = companyId ? undefined : newCompany;
	const orgNumber = normalizeOrgNumber(application.orgNumber);

	const address = registry.businessAddress;
	const addressText = address
		? [
				address.addressLines.join(", "),
				[address.postalCode, address.city].filter(Boolean).join(" "),
			]
				.filter(Boolean)
				.join(", ")
		: undefined;
	const facts = [
		registry.industry?.description,
		registry.employeeCount !== undefined ? `${registry.employeeCount} ansatte` : undefined,
	].filter(Boolean);

	return (
		<CardSection
			title="Bedriften"
			aside={applicant && <Badge variant="secondary">Ny bedrift</Badge>}
		>
			<p className="text-[15px] font-semibold">{registry.name}</p>
			<p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
				{formatOrgNumber(application.orgNumber)} · {registry.organizationForm.description}
			</p>
			{facts.length > 0 && <p className="mt-2 text-[13px]">{facts.join(" · ")}</p>}
			{addressText && <p className="mt-0.5 text-[13px]">{addressText}</p>}

			{applicant && (
				<Box tone="plain" className="mt-3 grid gap-2 p-3">
					<p className="font-medium">{applicant.displayName}</p>
					<SafeHtml
						html={applicant.description}
						className="prose prose-sm dark:prose-invert max-w-none"
					/>
					<p className="text-[12.5px] text-muted-foreground">
						Profilen opprettes når arrangementet lages.
					</p>
				</Box>
			)}

			{companyUpdate && (
				<div className="mt-3">
					<CompanyUpdateReview update={companyUpdate} />
				</div>
			)}

			<div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-muted-foreground">
				{companyId && (
					<Link href={`/companies/${companyId}`} className={LINK}>
						<Building2 aria-hidden className="size-3.5" />
						{companyName ? `Profil: ${companyName}` : "Bedriftsprofil"}
					</Link>
				)}
				{!companyId && !newCompany && (
					<Link href={createCompanyHref({ orgNumber, name: registry.name })} className={LINK}>
						<Plus aria-hidden className="size-3.5" />
						Opprett profil i Bifrost
					</Link>
				)}
				<a
					href={`https://virksomhet.brreg.no/nb/oppslag/enheter/${orgNumber}`}
					target="_blank"
					rel="noreferrer"
					className={LINK}
				>
					Se i brreg
					<ExternalLink aria-hidden className="size-3.25" />
				</a>
			</div>
		</CardSection>
	);
}
