import { resourceTopic, topicPath } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

function describeCount(count: number | undefined) {
	if (count === undefined) return "Mappe";
	return count === 1 ? "1 ressurs" : `${count} ressurser`;
}

export function TopicCard({ topic, count }: Readonly<{ topic: string; count?: number }>) {
	return (
		<PictureCard
			target={topic}
			href={topicPath(topic)}
			title={topic}
			note={describeCount(count)}
			{...resourceTopic(topic)}
		/>
	);
}
