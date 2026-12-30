import { TextSkeleton } from "@workspace/ui/components/loading-skeletons";

export default function ParagraphSkeleton(props: Readonly<{ lines?: number; className?: string }>) {
	return <TextSkeleton {...props} lineClassName="dark:bg-primary-foreground/80" />;
}
