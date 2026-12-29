"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { Button } from "@workspace/ui/components/button";
import {
	Command,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@workspace/ui/components/command";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import {
	getCreatableName,
	createLatestGate,
	filterSearchItems,
	type SearchSelectItem,
} from "@workspace/ui/lib/search-select";
import { cn } from "@workspace/ui/lib/utils";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type { SearchSelectItem } from "@workspace/ui/lib/search-select";

const DEBOUNCE_MS = 300;

type SearchState =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "done"; items: readonly SearchSelectItem[] }
	| { status: "error" };

type Source =
	| {
			items: readonly SearchSelectItem[] | undefined;
			search?: never;
			minQueryLength?: never;
	  }
	| {
			search: (query: string) => Promise<readonly SearchSelectItem[]>;
			minQueryLength?: number;
			items?: never;
	  };

type Selection =
	| {
			multiple?: false;
			value: string | null | undefined;
			onChange: (id: string | null, item: SearchSelectItem | null) => void;
			max?: never;
	  }
	| {
			multiple: true;
			value: readonly string[];
			onChange: (ids: string[]) => void;
			max?: number;
	  };

export type SearchSelectProps = Source &
	Selection & {
		id?: string;
		"aria-label"?: string;
		"aria-labelledby"?: string;
		"aria-describedby"?: string;
		"aria-invalid"?: boolean;
		placeholder?: string;
		searchPlaceholder?: string;
		emptyText?: string;
		loadingText?: string;
		errorText?: string;
		clearLabel?: string;
		valueLabel?: string;
		disabled?: boolean;
		onCreate?: (name: string) => void;
		createLabel?: (name: string) => string;
		className?: string;
	};

function useDebouncedSearch(
	search: ((query: string) => Promise<readonly SearchSelectItem[]>) | undefined,
	query: string,
	minQueryLength: number,
): SearchState {
	const [state, setState] = useState<SearchState>({ status: "idle" });
	const [nextRequest] = useState(createLatestGate);
	const searchRef = useRef(search);
	useEffect(() => {
		searchRef.current = search;
	});
	const enabled = search !== undefined;

	useEffect(() => {
		const isLatest = nextRequest();
		const trimmed = query.trim();
		if (!enabled || trimmed.length < minQueryLength) {
			setState({ status: "idle" });
			return;
		}

		setState({ status: "loading" });
		const timer = setTimeout(() => {
			searchRef.current?.(trimmed).then(
				(items) => {
					if (isLatest()) setState({ status: "done", items });
				},
				() => {
					if (isLatest()) setState({ status: "error" });
				},
			);
		}, DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [query, enabled, minQueryLength, nextRequest]);

	return state;
}

function formatStatusText(
	state: SearchState,
	shownCount: number,
	texts: { loadingText: string; errorText: string; emptyText: string },
): string | null {
	if (state.status === "loading") return texts.loadingText;
	if (state.status === "error") return texts.errorText;
	if (state.status === "done" && shownCount === 0) return texts.emptyText;
	return null;
}

export function SearchSelect(props: Readonly<SearchSelectProps>) {
	const {
		id,
		placeholder = "Velg...",
		searchPlaceholder = "Søk...",
		emptyText = "Fant ingen treff.",
		loadingText = "Laster...",
		errorText = "Søket feilet. Prøv igjen.",
		clearLabel,
		valueLabel,
		disabled,
		className,
		onCreate,
		createLabel = (name) => `Lag «${name}»`,
	} = props;
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const searched = useDebouncedSearch(props.search, query, props.minQueryLength ?? 1);

	let state: SearchState = searched;
	if (!props.search) {
		state = props.items ? { status: "done", items: props.items } : { status: "loading" };
	}
	const loadedItems = state.status === "done" ? state.items : [];
	const shown = props.search ? loadedItems : filterSearchItems(loadedItems, query);

	const selectedIds: readonly string[] = props.multiple ? props.value : [props.value ?? ""];
	const isSelected = (itemId: string) => selectedIds.includes(itemId);
	const hasSelection = selectedIds.some(Boolean);
	const isFull = props.multiple && props.max !== undefined && props.value.length >= props.max;
	const triggerText =
		valueLabel ??
		(loadedItems
			.filter((item) => isSelected(item.id))
			.map((item) => item.label)
			.join(", ") ||
			null);

	const toggleOpen = (next: boolean) => {
		setOpen(next);
		if (!next) setQuery("");
	};

	const pick = (item: SearchSelectItem) => {
		if (props.multiple) {
			props.onChange(
				isSelected(item.id)
					? props.value.filter((selectedId) => selectedId !== item.id)
					: [...props.value, item.id],
			);
			return;
		}
		if (item.id !== props.value) props.onChange(item.id, item);
		toggleOpen(false);
	};

	const clear = () => {
		if (props.multiple) props.onChange([]);
		else props.onChange(null, null);
		toggleOpen(false);
	};

	const createName = onCreate && state.status === "done" ? getCreatableName(loadedItems, query) : null;
	const create = (name: string) => {
		onCreate?.(name);
		toggleOpen(false);
	};

	const message = formatStatusText(state, shown.length + (createName ? 1 : 0), {
		loadingText,
		errorText,
		emptyText,
	});

	return (
		<Popover open={open} onOpenChange={toggleOpen}>
			<PopoverTrigger asChild>
				<Button
					id={id}
					type="button"
					variant="outline"
					role="combobox"
					aria-expanded={open}
					aria-label={props["aria-label"]}
					aria-labelledby={props["aria-labelledby"]}
					aria-describedby={props["aria-describedby"]}
					aria-invalid={props["aria-invalid"]}
					disabled={disabled}
					className={cn("w-full min-w-0 justify-between font-normal contain-inline-size", className)}
				>
					<span className={cn("min-w-0 truncate", !triggerText && "text-muted-foreground")}>
						{triggerText ?? placeholder}
					</span>
					<ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-(--radix-popover-trigger-width) min-w-[200px] p-0" align="start">
				<Command shouldFilter={false} loop label={searchPlaceholder}>
					<CommandInput placeholder={searchPlaceholder} value={query} onValueChange={setQuery} />
					<CommandList>
						{message && (
							<p role="status" className="py-6 text-center text-muted-foreground text-sm">
								{message}
							</p>
						)}
						<CommandGroup>
							{clearLabel && hasSelection && (
								<CommandItem value="__clear__" onSelect={clear} className="text-muted-foreground">
									<span className="size-4" />
									{clearLabel}
								</CommandItem>
							)}
							{shown.map((item) => (
								<CommandItem
									key={item.id}
									value={item.id}
									disabled={item.disabledReason !== undefined || (isFull && !isSelected(item.id))}
									onSelect={() => pick(item)}
								>
									<Check
										className={cn("size-4", isSelected(item.id) ? "opacity-100" : "opacity-0")}
									/>
									{item.image !== undefined && (
										<Avatar className="size-8">
											<AvatarImage src={item.image} alt="" />
											<AvatarFallback>{item.label.charAt(0)}</AvatarFallback>
										</Avatar>
									)}
									<span className="min-w-0 flex-1">
										<span className="block truncate">{item.label}</span>
										{item.description && (
											<span className="block truncate text-muted-foreground text-xs">
												{item.description}
											</span>
										)}
									</span>
									{item.disabledReason && (
										<span className="ml-auto text-muted-foreground text-xs">
											{item.disabledReason}
										</span>
									)}
								</CommandItem>
							))}
							{createName && (
								<CommandItem value="__create__" onSelect={() => create(createName)}>
									<Plus className="size-4" />
									<span className="truncate">{createLabel(createName)}</span>
								</CommandItem>
							)}
						</CommandGroup>
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}
