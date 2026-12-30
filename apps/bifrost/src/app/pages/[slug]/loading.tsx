import { FormSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";

export default function EditPageLoading() {
	return (
		<LoadingRegion label="Laster siden">
			<FormSkeleton fields={1} hasEditor actions={2} />
		</LoadingRegion>
	);
}
