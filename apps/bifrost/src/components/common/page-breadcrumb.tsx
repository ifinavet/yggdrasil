import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@workspace/ui/components/breadcrumb";
import { Fragment, type ReactNode } from "react";

export type BreadcrumbStep = { label: ReactNode; href?: string };

/** Hjem › each step of `trail`; the last step is the current page. Every earlier step needs its own `href`. */
export function PageBreadcrumb({
	trail,
	className,
}: Readonly<{ trail: BreadcrumbStep[]; className?: string }>) {
	return (
		<Breadcrumb className={className}>
			<BreadcrumbList>
				<BreadcrumbItem>
					<BreadcrumbLink href="/">Hjem</BreadcrumbLink>
				</BreadcrumbItem>
				{trail.map((step, index) => (
					<Fragment key={step.href ?? "current"}>
						<BreadcrumbSeparator />
						<BreadcrumbItem>
							{index === trail.length - 1 || !step.href ? (
								<BreadcrumbPage>{step.label}</BreadcrumbPage>
							) : (
								<BreadcrumbLink href={step.href}>{step.label}</BreadcrumbLink>
							)}
						</BreadcrumbItem>
					</Fragment>
				))}
			</BreadcrumbList>
		</Breadcrumb>
	);
}
