import { Button } from "@workspace/ui/components/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import ResourcesGrid from "@/components/resources/resources-grid";

export default function Resources() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Ressurser" }]} />

			<div className="flex justify-end">
				<Button asChild>
					<Link href="/resources/new-resource">
						<Plus className="size-4" /> Lag en ny ressurs
					</Link>
				</Button>
			</div>

			<ResourcesGrid />
		</>
	);
}
