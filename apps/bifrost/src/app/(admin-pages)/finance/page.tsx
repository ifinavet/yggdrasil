import type { Metadata } from "next";
import { FinanceOverview } from "@/components/finance/finance-overview";

export const metadata: Metadata = {
	title: "Økonomi",
};

export default function FinancePage() {
	return <FinanceOverview />;
}
