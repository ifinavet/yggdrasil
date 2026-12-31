"use client";

import type { api } from "@workspace/backend/convex/api";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { Button } from "@workspace/ui/components/button";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@workspace/ui/components/command";
import { FieldError } from "@workspace/ui/components/field";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import type { FunctionReturnType } from "convex/server";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useState } from "react";
import { type RegistryHit, useRegistrySearch } from "./use-registry-search";

export const companyPickerCopy = {
	placeholder: "Velg bedrift",
	search: "Søk etter bedrift",
	empty: "Fant ingen bedrifter.",
	newCompany: "Finner dere ikke bedriften? Søk i Enhetsregisteret",
	registrySearch: "Søk på navn eller organisasjonsnummer",
	registrySearching: "Søker ...",
	registryEmpty: "Ingen treff i Enhetsregisteret.",
	noOrgNumber: "Har dere ikke norsk organisasjonsnummer? Send en e-post til",
	registryTooShort: "Skriv minst to tegn.",
	blocked: {
		deleted: "Slettet fra registeret. Kan ikke velges.",
		bankrupt: "Konkurs. Kan ikke velges.",
		liquidation: "Under avvikling. Kan ikke velges.",
	} satisfies Record<NonNullable<RegistryHit["blockedReason"]>, string>,
	registryRetry: "Prøv igjen",
	backToList: "Velg fra listen i stedet",
} as const;

export function formatHitMeta(hit: {
	orgNumber: string;
	organizationForm?: string;
	city?: string;
}): string {
	return [formatOrgNumber(hit.orgNumber), hit.organizationForm, hit.city]
		.filter(Boolean)
		.join(" · ");
}

export type CompanyOption = FunctionReturnType<typeof api.companies.queries.pickerOptions>[number];

export type SelectedCompany =
	{ kind: "existing"; company: CompanyOption } | { kind: "registry"; hit: RegistryHit };

export function CompanyPicker({
	id,
	selectedName,
	selectedId,
	companies,
	isInvalid,
	describedBy,
	contactEmail,
	onChange,
}: Readonly<{
	id: string;
	selectedName: string;
	selectedId?: string;
	companies: readonly CompanyOption[];
	isInvalid: boolean;
	describedBy?: string;
	contactEmail: string;
	onChange: (company: SelectedCompany) => void;
}>) {
	const [open, setOpen] = useState(false);
	const [isRegistryMode, setIsRegistryMode] = useState(false);

	const selectCompany = (company: SelectedCompany) => {
		onChange(company);
		setOpen(false);
		setIsRegistryMode(false);
	};

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setIsRegistryMode(false);
			}}
		>
			<PopoverTrigger asChild>
				<Button
					id={id}
					type="button"
					variant="outline"
					role="combobox"
					aria-expanded={open}
					aria-invalid={isInvalid}
					aria-describedby={describedBy}
					className="w-full justify-between font-normal aria-invalid:border-destructive"
				>
					<span className={selectedName ? "truncate" : "truncate text-muted-foreground"}>
						{selectedName || companyPickerCopy.placeholder}
					</span>
					<ChevronsUpDown className="size-4 opacity-50" />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
				{isRegistryMode ? (
					<RegistrySearch
						contactEmail={contactEmail}
						onBack={() => setIsRegistryMode(false)}
						onSelect={(hit) =>
							selectCompany(
								hit.company
									? { kind: "existing", company: hit.company }
									: { kind: "registry", hit },
							)
						}
					/>
				) : (
					<Command>
						<CommandInput placeholder={companyPickerCopy.search} />
						<CommandList>
							<CommandEmpty>{companyPickerCopy.empty}</CommandEmpty>
							<CommandGroup>
								{companies.map((company) => (
									<CommandItem
										key={company._id}
										value={company._id}
										keywords={[company.name]}
										onSelect={() => selectCompany({ kind: "existing", company })}
									>
										<Check className={selectedId === company._id ? "size-4" : "size-4 opacity-0"} />
										{company.name}
									</CommandItem>
								))}
							</CommandGroup>
						</CommandList>
						<div className="border-t p-1">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								className="w-full justify-start"
								onClick={() => setIsRegistryMode(true)}
							>
								<Search className="size-4" />
								{companyPickerCopy.newCompany}
							</Button>
						</div>
					</Command>
				)}
			</PopoverContent>
		</Popover>
	);
}

function RegistrySearch({
	contactEmail,
	onBack,
	onSelect,
}: Readonly<{
	contactEmail: string;
	onBack: () => void;
	onSelect: (hit: RegistryHit) => void;
}>) {
	const [query, setQuery] = useState("");
	const { search: state, retry } = useRegistrySearch(query.trim());

	return (
		<Command shouldFilter={false}>
			<CommandInput
				autoFocus
				placeholder={companyPickerCopy.registrySearch}
				value={query}
				onValueChange={setQuery}
			/>
			<CommandList>
				{state.status === "idle" && (
					<p className="px-3 py-4 text-sm text-muted-foreground">
						{companyPickerCopy.registryTooShort}
					</p>
				)}
				{state.status === "searching" && (
					<p className="px-3 py-4 text-sm text-muted-foreground">
						{companyPickerCopy.registrySearching}
					</p>
				)}
				{state.status === "error" && (
					<div className="flex flex-col items-start gap-2 px-3 py-4">
						<FieldError>{state.message}</FieldError>
						<Button type="button" variant="outline" size="sm" onClick={retry}>
							{companyPickerCopy.registryRetry}
						</Button>
					</div>
				)}
				{state.status === "done" && state.hits.length === 0 && (
					<p className="px-3 py-4 text-sm text-muted-foreground">
						{companyPickerCopy.registryEmpty} {companyPickerCopy.noOrgNumber}{" "}
						<a
							href={`mailto:${contactEmail}`}
							className="break-words underline underline-offset-[3px]"
						>
							{contactEmail}
						</a>
					</p>
				)}
				{state.status === "done" && state.hits.length > 0 && (
					<CommandGroup>
						{state.hits.map((hit) => (
							<CommandItem
								key={hit.orgNumber}
								value={hit.orgNumber}
								disabled={hit.blockedReason !== undefined}
								onSelect={() => onSelect(hit)}
							>
								<div className="flex min-w-0 flex-col">
									<span className="truncate">{hit.name}</span>
									<span className="text-xs text-muted-foreground">
										{[
											formatHitMeta(hit),
											hit.blockedReason && companyPickerCopy.blocked[hit.blockedReason],
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								</div>
							</CommandItem>
						))}
					</CommandGroup>
				)}
			</CommandList>
			<div className="border-t p-1">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					className="w-full justify-start"
					onClick={onBack}
				>
					{companyPickerCopy.backToList}
				</Button>
			</div>
		</Command>
	);
}
