import type { Doc } from "@workspace/backend/convex/dataModel";
import { isCardPicture, resourceTopic } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export default function ResourceCard({
	resource,
	className,
}: Readonly<{ resource: Doc<"resources">; className?: string }>) {
	return (
		<PictureCard
			href={`/resources/${resource._id}`}
			title={resource.title}
			description={resource.excerpt}
			color={resourceTopic(resource.tag).color}
			picture={isCardPicture(resource.icon) ? resource.icon : "pencil"}
			className={className}
		/>
	);
}
