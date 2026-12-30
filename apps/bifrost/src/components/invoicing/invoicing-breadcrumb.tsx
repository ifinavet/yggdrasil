import type { ReactNode } from "react";
import { PageBreadcrumb } from "../common/page-breadcrumb";
import { INVOICE_ROUTES } from "./invoice-routes";

export function InvoicingBreadcrumb({ current }: Readonly<{ current?: ReactNode }>) {
	return (
		<PageBreadcrumb
			className="mb-4"
			trail={[
				{ label: "Fakturaer", href: INVOICE_ROUTES.list },
				...(current ? [{ label: current }] : []),
			]}
		/>
	);
}
