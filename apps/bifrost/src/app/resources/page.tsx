import { Button } from "@workspace/ui/components/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import ResourcesGrid from "@/components/resources/resources-grid";

export const instant = false;

export default async function Resources({
	searchParams,
}: Readonly<{ searchParams: Promise<{ tema?: string | string[] }> }>) {
	const { tema } = await searchParams;
	const topic = typeof tema === "string" ? tema : undefined;

	return (
		<>
			<PageBreadcrumb
				trail={
					topic
						? [{ label: "Ressurser", href: "/resources" }, { label: topic }]
						: [{ label: "Ressurser" }]
				}
			/>

			<div className="flex justify-end">
				<Button asChild>
					<Link href={{ pathname: "/resources/new-resource", query: topic && { tema: topic } }}>
						<Plus className="size-4" /> Lag en ny ressurs
					</Link>
				</Button>
			</div>

			<ResourcesGrid key={topic} topic={topic} />
		</>
	);
}
