import { FormSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";

export function CompanyFormSkeleton() {
	return (
		<LoadingRegion label="Laster bedriften">
			<FormSkeleton fields={3} hasEditor actions={2} />
		</LoadingRegion>
	);
}
