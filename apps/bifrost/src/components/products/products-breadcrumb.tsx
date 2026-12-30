import type { ReactNode } from "react";
import { PageBreadcrumb } from "../common/page-breadcrumb";
import { FINANCE_ROUTES } from "../finance/finance-routes";

export function ProductsBreadcrumb({ current }: Readonly<{ current: ReactNode }>) {
	return (
		<PageBreadcrumb
			className="mb-4"
			trail={[
				{ label: "Økonomi", href: FINANCE_ROUTES.overview },
				{ label: "Prisliste", href: FINANCE_ROUTES.prices },
				{ label: current },
			]}
		/>
	);
}
