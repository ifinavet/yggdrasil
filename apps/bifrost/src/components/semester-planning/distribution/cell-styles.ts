import type { CellKind } from "./cell-kind";

export const CLOSED_COLUMN = "bg-muted/60 dark:bg-muted/40";

export const CHIP_BASE =
	"mx-auto my-2 grid h-8 w-10 place-items-center rounded-lg font-semibold text-[13px] tabular-nums transition-colors";

export const CELL_KIND_CLASSES: Record<Exclude<CellKind, "got">, string> = {
	can: "border border-border bg-background text-foreground group-hover:border-foreground/40 group-hover:bg-muted",
	busy: "border border-border bg-background text-muted-foreground line-through opacity-50",
	req: "border border-foreground/40 border-dashed bg-background text-foreground group-hover:bg-muted",
};

export const DROP_TARGET =
	"ring-2 ring-primary ring-offset-1 ring-offset-card dark:ring-foreground";
