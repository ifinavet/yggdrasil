import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { FoodTagging } from "@/components/events/food/food-tagging";

export const instant = false;

export default function TagEventFood() {
	return (
		<>
			<PageBreadcrumb
				className="mb-4"
				trail={[{ label: "Arrangementer", href: "/events" }, { label: "Merk mat" }]}
			/>
			<FoodTagging />
		</>
	);
}
