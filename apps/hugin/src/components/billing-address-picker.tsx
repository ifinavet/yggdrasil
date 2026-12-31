import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import type { SavedBillingAddress } from "@workspace/shared/companies/billing-address";
import { Box } from "@workspace/ui/components/box";
import { RadioGroup, RadioGroupItem } from "@workspace/ui/components/radio-group";
import { useQuery } from "convex/react";
import { useId } from "react";
import { billingCopy } from "@/lib/job-listing-order/copy";

const NEW_ADDRESS = "new";

export function useSavedBilling(companyId: string | undefined) {
	return useQuery(
		api.companies.billingAddresses.listMaskedAddresses,
		companyId ? { companyId: companyId as Id<"companies"> } : "skip",
	);
}

export function BillingAddressPicker({
	savedAddresses = [],
	value,
	onChange,
}: Readonly<{
	savedAddresses?: readonly SavedBillingAddress[];
	value: string;
	onChange: (addressId: string) => void;
}>) {
	const id = useId();
	if (savedAddresses.length === 0) return null;
	return (
		<Box
			as={RadioGroup}
			isDivided
			aria-label={billingCopy.address}
			value={value || NEW_ADDRESS}
			onValueChange={(next) => onChange(next === NEW_ADDRESS ? "" : next)}
			className="gap-0 rounded-xl"
		>
			{savedAddresses.map(({ _id, address, email }) => (
				<label key={_id} htmlFor={`${id}-${_id}`} className="flex cursor-pointer gap-3 p-4 text-sm">
					<RadioGroupItem id={`${id}-${_id}`} value={_id} className="mt-0.5" />
					<span className="min-w-0 wrap-anywhere">
						<span className="block whitespace-pre-line">{address}</span>
						<span className="block text-muted-foreground">{email}</span>
					</span>
				</label>
			))}
			<label htmlFor={`${id}-new`} className="flex cursor-pointer gap-3 p-4 text-sm">
				<RadioGroupItem id={`${id}-new`} value={NEW_ADDRESS} className="mt-0.5" />
				{billingCopy.newAddress}
			</label>
		</Box>
	);
}
