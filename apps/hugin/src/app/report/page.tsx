import type { Metadata } from "next";
import { Suspense } from "react";
import { CompanyReportPage } from "@/components/feedback/company-report-page";

export const metadata: Metadata = {
	title: "Rapport fra bedriftspresentasjon",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};
export default function Page() {
	return (
		<Suspense>
			<CompanyReportPage />
		</Suspense>
	);
}
