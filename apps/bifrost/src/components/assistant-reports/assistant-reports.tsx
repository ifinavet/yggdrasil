"use client";

import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";
import { LookupCounts } from "./lookup-counts";
import { ReportList } from "./report-list";

export function AssistantReports() {
	return (
		<div className="ph-no-capture mt-4 grid max-w-3xl grid-cols-1 gap-8">
			<div className="grid gap-2">
				<Heading as="h1">Meldte feil i Spør Navet</Heading>
				<p className="text-sm text-muted-foreground">
					Her ser du svarene noen har meldt feil i. En melding forsvinner når samtalen slettes, og
					det skjer senest {ASSISTANT_RETENTION_DAYS} dager etter at den sist var i bruk.
				</p>
			</div>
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
