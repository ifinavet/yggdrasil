import type { Doc } from "@workspace/backend/convex/dataModel";
import { isCardIcon, resourceTopic } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export default function ResourceCard({
	resource,
	className,
}: Readonly<{ resource: Doc<"resources">; className?: string }>) {
	const topic = resourceTopic(resource.tag);
	return (
		<PictureCard
			href={`/resources/${resource._id}`}
			title={resource.title}
			description={resource.excerpt}
			background={topic.background}
			icon={isCardIcon(resource.icon) ? resource.icon : topic.icon}
			className={className}
		/>
	);
}
