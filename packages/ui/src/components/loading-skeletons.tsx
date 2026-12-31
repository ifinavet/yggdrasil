import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";

const LOADING_LABEL = "Laster innhold";
const CONTROL_HEIGHT = "h-9 max-sm:h-11";
const LINE_WIDTHS = ["w-full", "w-full", "w-5/6", "w-4/5", "w-3/4", "w-2/3"];

export function LoadingRegion({
	label = LOADING_LABEL,
	className,
	children,
}: Readonly<{ label?: string; className?: string; children: ReactNode }>) {
	return (
		<div className="relative min-w-0">
			<output className="sr-only">{label}</output>
			<div inert className={className}>
				{children}
			</div>
		</div>
	);
}

export function TextSkeleton({
	lines = 3,
	className,
	lineClassName,
}: Readonly<{ lines?: number; className?: string; lineClassName?: string }>) {
	return (
		<div className={cn("space-y-2", className)}>
			{buildPlaceholderKeys("text-line", lines).map((key, index) => (
				<Skeleton
					key={key}
					className={cn("h-4", LINE_WIDTHS[index % LINE_WIDTHS.length], lineClassName)}
				/>
			))}
		</div>
	);
}

export function FieldSkeleton({
	controlClassName = CONTROL_HEIGHT,
}: Readonly<{ controlClassName?: string }>) {
	return (
		<div className="min-w-0 flex-1 space-y-2">
			<Skeleton className="h-4 w-24" />
			<Skeleton className={cn("w-full", controlClassName)} />
		</div>
	);
}

export function SearchFieldSkeleton() {
	return <Skeleton className={cn("w-full sm:w-96", CONTROL_HEIGHT)} />;
}

export function FormSkeleton({
	fields = 3,
	hasEditor = false,
	actions = 1,
	className,
}: Readonly<{ fields?: number; hasEditor?: boolean; actions?: number; className?: string }>) {
	return (
		<div className={cn("space-y-6", className)}>
			{buildPlaceholderKeys("form-field", fields).map((key) => (
				<FieldSkeleton key={key} />
			))}
			{hasEditor && <FieldSkeleton controlClassName="h-80" />}
			<ActionsSkeleton count={actions} />
		</div>
	);
}

export function ActionsSkeleton({ count = 1 }: Readonly<{ count?: number }>) {
	return (
		<div className="flex flex-wrap gap-4">
			{buildPlaceholderKeys("form-action", count).map((key) => (
				<Skeleton key={key} className="h-9 w-36" />
			))}
		</div>
	);
}

export function ListSkeleton({
	rows = 4,
	className,
}: Readonly<{ rows?: number; className?: string }>) {
	return (
		<Box isDivided className={className}>
			{buildPlaceholderKeys("list-row", rows).map((key) => (
				<div key={key} className="space-y-2 p-4">
					<Skeleton className="h-5 w-1/2" />
					<Skeleton className="h-4 w-1/3" />
				</div>
			))}
		</Box>
	);
}

export function CardSkeleton({
	lines = 2,
	className,
}: Readonly<{ lines?: number; className?: string }>) {
	return (
		<Card className={className}>
			<CardHeader>
				<Skeleton className="h-5 w-2/3" />
			</CardHeader>
			<CardContent>
				<TextSkeleton lines={lines} />
			</CardContent>
		</Card>
	);
}

export function TableRowsSkeleton({
	columns,
	rows = 5,
	cellClassName,
	label = LOADING_LABEL,
}: Readonly<{ columns: number; rows?: number; cellClassName?: string; label?: string }>) {
	return buildPlaceholderKeys("table-row", rows).map((rowKey, row) => (
		<TableRow key={rowKey}>
			{buildPlaceholderKeys("table-cell", columns).map((cellKey, column) => (
				<TableCell key={cellKey} className={cellClassName}>
					{row === 0 && column === 0 && <output className="sr-only">{label}</output>}
					<Skeleton className="h-5 w-3/4 min-w-5" />
				</TableCell>
			))}
		</TableRow>
	));
}

export function TableSkeleton({ columns, rows }: Readonly<{ columns: number; rows?: number }>) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					{buildPlaceholderKeys("table-head", columns).map((key) => (
						<TableHead key={key}>
							<Skeleton className="h-4 w-1/2 min-w-5" />
						</TableHead>
					))}
				</TableRow>
			</TableHeader>
			<TableBody>
				<TableRowsSkeleton columns={columns} rows={rows} />
			</TableBody>
		</Table>
	);
}
