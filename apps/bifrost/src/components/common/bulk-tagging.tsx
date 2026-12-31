"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { listPreviousSemesters, STATS_WINDOW_SIZE } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Label } from "@workspace/ui/components/label";
import { TableRowsSkeleton } from "@workspace/ui/components/loading-skeletons";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Switch } from "@workspace/ui/components/switch";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { type ReactNode, useState } from "react";
import { hasSelectedAll, toggleSelection } from "@/components/common/bulk-selection";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { getCurrentSemester, SemesterSelect } from "@/components/products/semester-select";

export function useBulkSelection<T extends string>(visibleIds: readonly T[]) {
	const [selected, setSelected] = useState<ReadonlySet<T>>(new Set());

	return {
		selected,
		isAllSelected: hasSelectedAll(selected, visibleIds),
		toggle: (id: T, checked: boolean) => setSelected(toggleSelection(selected, id, checked)),
		selectAll: (checked: boolean) => setSelected(new Set(checked ? visibleIds : [])),
		clear: () => setSelected(new Set()),
	};
}

export function BulkTaggingToolbar<T extends string>({
	semester,
	onSemesterChange,
	isUnconfirmedOnly,
	onUnconfirmedFilterChange,
	unconfirmedLabel = "Bare gjettede og umerkede",
	options,
	value,
	onValueChange,
	selectLabel,
	placeholder,
	selectClassName,
	assignLabel,
	selectedCount,
	onAssign,
}: Readonly<{
	semester: string;
	onSemesterChange: (key: string) => void;
	isUnconfirmedOnly: boolean;
	onUnconfirmedFilterChange: (checked: boolean) => void;
	unconfirmedLabel?: string;
	options: readonly { value: T; label: string }[];
	value: T | undefined;
	onValueChange: (value: T) => void;
	selectLabel: string;
	placeholder: string;
	selectClassName: string;
	assignLabel: string;
	selectedCount: number;
	onAssign: () => void;
}>) {
	return (
		<div className="flex flex-wrap items-center gap-4">
			<SemesterSelect
				semesters={listPreviousSemesters(getCurrentSemester(), STATS_WINDOW_SIZE)}
				value={semester}
				onChange={onSemesterChange}
			/>
			<div className="flex items-center gap-2">
				<Switch
					id="only-unconfirmed"
					checked={isUnconfirmedOnly}
					onCheckedChange={onUnconfirmedFilterChange}
				/>
				<Label htmlFor="only-unconfirmed">{unconfirmedLabel}</Label>
			</div>
			<div className="ml-auto flex flex-wrap items-center gap-2">
				<OptionSelect
					value={value}
					onChange={onValueChange}
					options={options.map((option) => option.value)}
					optionLabel={(value) => options.find((option) => option.value === value)?.label}
					placeholder={placeholder}
					aria-label={selectLabel}
					className={selectClassName}
				/>
				<Button disabled={!value || selectedCount === 0} onClick={onAssign}>
					{assignLabel} ({selectedCount})
				</Button>
			</div>
		</div>
	);
}

function SelectAllHead({
	checked,
	onCheckedChange,
}: Readonly<{ checked: boolean; onCheckedChange: (checked: boolean) => void }>) {
	return (
		<TableHead className={`${LIST_HEAD} w-10`}>
			<Checkbox
				aria-label="Velg alle"
				checked={checked}
				onCheckedChange={(next) => onCheckedChange(next === true)}
			/>
		</TableHead>
	);
}

export function TaggingTable<
	T extends Readonly<{ _id: Id<"events">; title: string; eventStart: number }>,
>({
	events,
	selection,
	headerCells,
	columnCount,
	renderTitle = (event) => event.title,
	renderCells,
}: Readonly<{
	events: readonly T[] | undefined;
	selection: ReturnType<typeof useBulkSelection<Id<"events">>>;
	headerCells: ReactNode;
	columnCount: number;
	renderTitle?: (event: T) => ReactNode;
	renderCells: (event: T) => ReactNode;
}>) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<SelectAllHead checked={selection.isAllSelected} onCheckedChange={selection.selectAll} />
					<TableHead className={LIST_HEAD}>Arrangement</TableHead>
					<TableHead className={LIST_HEAD}>Dato</TableHead>
					{headerCells}
				</TableRow>
			</TableHeader>
			<TableBody>
				{!events && <TableRowsSkeleton columns={columnCount} cellClassName={LIST_CELL} />}
				{events?.map((event) => (
					<TableRow key={event._id}>
						<SelectRowCell
							title={event.title}
							checked={selection.selected.has(event._id)}
							onCheckedChange={(checked) => selection.toggle(event._id, checked)}
						/>
						<TableCell className={`${LIST_CELL} font-medium`}>{renderTitle(event)}</TableCell>
						<TableCell className={`${LIST_CELL} tabular-nums`}>
							{formatOsloDate(event.eventStart, DATE_PATTERNS.numericDate)}
						</TableCell>
						{renderCells(event)}
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export function TaggedValueCell({
	label,
	isGuessed,
}: Readonly<{ label: string | undefined; isGuessed: boolean }>) {
	return (
		<TableCell className={LIST_CELL}>
			{label ? (
				<span className="flex items-center gap-2">
					{label}
					{isGuessed && <Badge variant="outline">Gjettet</Badge>}
				</span>
			) : (
				<span className="text-muted-foreground">Ikke satt</span>
			)}
		</TableCell>
	);
}

function SelectRowCell({
	title,
	checked,
	onCheckedChange,
}: Readonly<{ title: string; checked: boolean; onCheckedChange: (checked: boolean) => void }>) {
	return (
		<TableCell className={LIST_CELL}>
			<Checkbox
				aria-label={`Velg ${title}`}
				checked={checked}
				onCheckedChange={(next) => onCheckedChange(next === true)}
			/>
		</TableCell>
	);
}
