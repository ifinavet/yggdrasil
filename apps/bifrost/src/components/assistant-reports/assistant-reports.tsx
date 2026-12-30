"use client";

import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { LookupCounts } from "./lookup-counts";
import { ReportList } from "./report-list";

export function AssistantReports() {
	return (
		<div className="grid min-h-0 flex-1 [scrollbar-width:thin] auto-rows-max grid-cols-1 gap-6 overflow-y-auto px-(--gutter)">
			<p className="text-sm text-muted-foreground">
				Her ser du svarene noen har meldt feil i. En melding forsvinner når samtalen slettes, og det
				skjer senest {ASSISTANT_RETENTION_DAYS} dager etter at den sist var i bruk.
			</p>
			<Tabs defaultValue="open">
				<TabsList>
					<TabsTrigger value="open">Åpne</TabsTrigger>
					<TabsTrigger value="handled">Ferdige</TabsTrigger>
				</TabsList>
				<TabsContent value="open">
					<ReportList isHandled={false} />
				</TabsContent>
				<TabsContent value="handled">
					<ReportList isHandled />
				</TabsContent>
			</Tabs>
			<LookupCounts />
		</div>
	);
}
