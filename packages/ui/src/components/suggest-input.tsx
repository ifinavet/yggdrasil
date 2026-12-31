"use client";

import { Command, CommandItem, CommandList } from "@workspace/ui/components/command";
import { Input } from "@workspace/ui/components/input";
import { Popover, PopoverAnchor, PopoverContent } from "@workspace/ui/components/popover";
import { Command as CommandPrimitive } from "cmdk";
import { type ComponentProps, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { getAddressKeyTarget, isHighlightMoveKey } from "../lib/address-keys";

export type Suggestion = { id: string; text: string; detail?: string };

export function SuggestInput<Item extends Suggestion>({
	label,
	value,
	suggestions,
	active,
	onActiveChange,
	openOnFocus,
	onChange,
	onPick,
	onBlur,
	onKeyDown,
	onInputId,
	...input
}: Readonly<{
	label: string;
	value: string;
	suggestions: readonly Item[];
	active: boolean;
	onActiveChange: (active: boolean) => void;
	openOnFocus: boolean;
	onChange: (value: string) => void;
	onPick: (item: Item) => void;
	onBlur?: () => void;
	onInputId?: (id: string | undefined) => void;
}> &
	Omit<ComponentProps<typeof Input>, "id" | "ref" | "value" | "onChange" | "onBlur" | "onFocus">) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [hasNavigated, setHasNavigated] = useState(false);
	const open = active && suggestions.length > 0;

	useEffect(() => onInputId?.(inputRef.current?.id), [onInputId]);

	const close = () => {
		onActiveChange(false);
		setHasNavigated(false);
	};

	const pick = (item: Item) => {
		onPick(item);
		close();
	};

	const handleInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
		if (getAddressKeyTarget(event, { open, hasNavigated }) === "input") {
			event.stopPropagation();
			if (event.key === "Enter") close();
			onKeyDown?.(event);
			return;
		}
		if (isHighlightMoveKey(event)) setHasNavigated(true);
	};

	return (
		<Command
			shouldFilter={false}
			label={label}
			className="h-auto overflow-visible bg-transparent"
		>
			<Popover open={open} onOpenChange={(next) => !next && close()}>
				<PopoverAnchor asChild>
					<CommandPrimitive.Input asChild value={value}>
						<Input
							{...input}
							ref={inputRef}
							onFocus={() => {
								if (openOnFocus) onActiveChange(true);
							}}
							aria-expanded={open}
							onKeyDown={handleInputKey}
							onBlur={() => {
								close();
								onBlur?.();
							}}
							onChange={(event) => {
								onChange(event.target.value);
								onActiveChange(true);
								setHasNavigated(false);
							}}
						/>
					</CommandPrimitive.Input>
				</PopoverAnchor>
				<PopoverContent
					align="start"
					className="w-(--radix-popover-trigger-width) min-w-72 p-1"
					onOpenAutoFocus={(event) => event.preventDefault()}
					onInteractOutside={(event) => {
						if (event.target instanceof Node && inputRef.current?.contains(event.target)) {
							event.preventDefault();
						}
					}}
				>
					<CommandList>
						{suggestions.map((item) => (
							<CommandItem
								key={item.id}
								value={item.id}
								onMouseDown={(event) => event.preventDefault()}
								onSelect={() => pick(item)}
							>
								<span className="min-w-0 wrap-anywhere">
									{item.text}
									{item.detail && (
										<span className="block text-xs text-muted-foreground">{item.detail}</span>
									)}
								</span>
							</CommandItem>
						))}
					</CommandList>
				</PopoverContent>
			</Popover>
		</Command>
	);
}
