import { hasAdminRights } from "@workspace/auth";
import { Heading } from "@workspace/ui/components/title";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { PageSkeleton } from "@/components/common/page-skeleton";
import { FeedbackForms } from "@/components/feedback/feedback-forms";

export default function Page() {
	return (
		<Suspense fallback={<PageSkeleton label="Henter skjemaer" />}>
			<AuthorizedForms />
		</Suspense>
	);
}

async function AuthorizedForms() {
	if (!(await hasAdminRights())) redirect("/");
	return (
		<FeedbackForms
			intro={
				<>
					<PageBreadcrumb trail={[{ label: "Skjemaer" }]} />
					<div className="flex max-w-[68ch] flex-col gap-3">
						<Heading as="h1">Skjemaer</Heading>
						<p className="rounded-lg bg-primary-light px-5 py-4 text-base leading-relaxed">
							Erstatter Google Forms. Sendes automatisk ut til deltakerne etter arrangementet, når
							og til hvem styres per arrangement, ikke her. Svar er knyttet til versjonen deltakeren
							fikk, så publiser en ny versjon for å samle svar på endringer.
						</p>
					</div>
				</>
			}
		/>
	);
}
