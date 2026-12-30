import { hasAdminRights } from "@workspace/auth";
import { Heading } from "@workspace/ui/components/title";
import type { Metadata } from "next";
import { RightsGate } from "@/app/rights-gate";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { JobListingOrderSettingsPanel } from "@/components/job-listing-orders/order-settings";

export const metadata: Metadata = {
	title: "Bestillingsskjema",
};

export default function OrderFormPage() {
	return (
		<RightsGate hasRights={hasAdminRights}>
			<div className="flex flex-col gap-6">
				<PageBreadcrumb
					trail={[
						{ label: "Stillingsannonser", href: "/job-listings" },
						{ label: "Bestillingsskjema" },
					]}
				/>
				<Heading as="h1">Bestillingsskjema</Heading>
				<JobListingOrderSettingsPanel />
			</div>
		</RightsGate>
	);
}
