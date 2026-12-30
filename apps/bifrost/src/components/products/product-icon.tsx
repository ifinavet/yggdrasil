import { PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@workspace/shared/products";
import {
	ArrowUpRightIcon,
	BriefcaseIcon,
	type LucideIcon,
	PackageIcon,
	PresentationIcon,
} from "lucide-react";
import { buildTintColor, INSIGHT_NEUTRAL_COLOR } from "@/components/common/chart-colors";

const CATEGORY_ICONS: Record<ProductCategory, LucideIcon> = {
	event: PresentationIcon,
	external_event: ArrowUpRightIcon,
	job_listing: BriefcaseIcon,
	other: PackageIcon,
};

export function ProductIcon({
	category,
	color = INSIGHT_NEUTRAL_COLOR,
}: Readonly<{ category: ProductCategory; color?: string }>) {
	const Icon = CATEGORY_ICONS[category];
	return (
		<span
			role="img"
			aria-label={PRODUCT_CATEGORY_LABELS[category]}
			className="grid size-8 shrink-0 place-items-center rounded-lg"
			style={{ color, background: buildTintColor(color, 14) }}
		>
			<Icon aria-hidden className="size-4" />
		</span>
	);
}
