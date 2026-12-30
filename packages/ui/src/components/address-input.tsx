"use client";

import { useState } from "react";
import { type AddressSearch, useAddressSuggestions } from "../hooks/use-address-suggestions";
import { SuggestInput } from "./suggest-input";

export function AddressInput({
	label,
	value,
	invalid,
	onChange,
	onBlur,
	onInputId,
	searchAddresses,
	pinnedSuggestions = [],
}: Readonly<{
	searchAddresses: AddressSearch;
	pinnedSuggestions?: readonly string[];
	label: string;
	value: string;
	invalid: boolean;
	onChange: (value: string) => void;
	onBlur: () => void;
	onInputId?: (id: string | undefined) => void;
}>) {
	const [active, setActive] = useState(false);
	const addresses = useAddressSuggestions(
		value,
		active && !pinnedSuggestions.includes(value.trim()),
		searchAddresses,
	);
	const suggestions = [...new Set([...pinnedSuggestions, ...addresses])];

	return (
		<SuggestInput
			label={label}
			value={value}
			autoComplete="street-address"
			aria-invalid={invalid}
			suggestions={suggestions.map((address) => ({ id: address, text: address }))}
			active={active}
			onActiveChange={setActive}
			openOnFocus={pinnedSuggestions.length > 0}
			onChange={onChange}
			onPick={({ text }) => onChange(text)}
			onBlur={onBlur}
			onInputId={onInputId}
		/>
	);
}
