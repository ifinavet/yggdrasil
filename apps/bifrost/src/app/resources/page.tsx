import { Button } from "@workspace/ui/components/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import ResourcesGrid from "@/components/resources/resources-grid";

export const instant = false;

export default async function Resources({
	searchParams,
}: Readonly<{ searchParams: Promise<{ mappe?: string | string[] }> }>) {
	const { mappe } = await searchParams;
	const folder = typeof mappe === "string" ? mappe : undefined;

	return (
		<>
			<PageBreadcrumb
				trail={
					folder
						? [{ label: "Ressurser", href: "/resources" }, { label: folder }]
						: [{ label: "Ressurser" }]
				}
			/>

			<div className="flex justify-end">
				<Button asChild>
					<Link href={{ pathname: "/resources/new-resource", query: folder && { mappe: folder } }}>
						<Plus className="size-4" /> Lag en ny ressurs
					</Link>
				</Button>
			</div>

			<ResourcesGrid key={folder} folder={folder} />
		</>
	);
}
