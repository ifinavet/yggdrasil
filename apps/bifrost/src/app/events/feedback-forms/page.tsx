import { hasAdminRights } from "@workspace/auth";
import { Heading } from "@workspace/ui/components/title";
import type { Metadata } from "next";
import { RightsGate } from "@/app/rights-gate";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { FeedbackForms } from "@/components/feedback/feedback-forms";

export const metadata: Metadata = {
	title: "Tilbakemeldingsskjemaer",
};

export default function FeedbackFormsPage() {
	return (
		<RightsGate hasRights={hasAdminRights}>
			<FeedbackForms
				intro={
					<div className="flex flex-col gap-3">
						<PageBreadcrumb
							trail={[{ label: "Arrangementer", href: "/events" }, { label: "Skjemaer" }]}
						/>
						<Heading as="h1">Tilbakemeldingsskjemaer</Heading>
						<p className="max-w-[68ch] text-sm text-muted-foreground">
							Når og til hvem et skjema sendes, velger du på arrangementet. Publiser en ny versjon
							for å samle svar på endringer.
						</p>
					</div>
				}
			/>
		</RightsGate>
	);
}
