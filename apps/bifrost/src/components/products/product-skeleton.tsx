import {
	CardSkeleton,
	FormSkeleton,
	LoadingRegion,
} from "@workspace/ui/components/loading-skeletons";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { DETAIL_COLUMNS } from "../common/layout-classes";
import { ProductsBreadcrumb } from "./products-breadcrumb";

export function ProductSkeleton() {
	return (
		<>
			<ProductsBreadcrumb current={<Skeleton className="h-4 w-32" />} />
			<LoadingRegion label="Laster produktet">
				<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
					<Skeleton className="h-8 w-64" />
					<Skeleton className="h-9 w-36" />
				</div>
				<div className={DETAIL_COLUMNS}>
					<Panel>
						<PanelBody>
							<FormSkeleton fields={6} />
						</PanelBody>
					</Panel>
					<CardSkeleton lines={4} />
				</div>
			</LoadingRegion>
		</>
	);
}
