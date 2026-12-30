"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { cn } from "@workspace/ui/lib/utils";
import { useState } from "react";
import { AssistantReports } from "@/components/assistant-reports/assistant-reports";
import { Assistant, ConversationButtons } from "./assistant";

const PAGE = "ph-no-capture -mx-4 flex flex-col gap-3 [--gutter:max(1rem,calc(50%-24rem))]";
const CHAT_HEIGHT = "h-[calc(100svh-7.25rem)] min-h-96 md:h-[calc(100svh-8.25rem)]";

function AdminTabs() {
	const [tab, setTab] = useState("chat");
	const isChat = tab === "chat";
	return (
		<Tabs value={tab} onValueChange={setTab} className={cn(PAGE, isChat && CHAT_HEIGHT)}>
			<div className="flex items-center justify-between gap-2 px-(--gutter)">
				<TabsList>
					<TabsTrigger value="chat">Samtale</TabsTrigger>
					<TabsTrigger value="reports">Meldte feil</TabsTrigger>
				</TabsList>
				{isChat && (
					<div className="flex gap-1">
						<ConversationButtons />
					</div>
				)}
			</div>
			<TabsContent
				value="chat"
				forceMount
				className="flex min-h-0 flex-col gap-3 data-[state=inactive]:hidden"
			>
				<Assistant />
			</TabsContent>
			<TabsContent value="reports" className="px-(--gutter)">
				<AssistantReports />
			</TabsContent>
		</Tabs>
	);
}

export function AssistantPage({ isAdmin }: Readonly<{ isAdmin: boolean }>) {
	if (isAdmin) return <AdminTabs />;
	return (
		<div className={cn(PAGE, CHAT_HEIGHT)}>
			<div className="flex justify-end gap-1 px-(--gutter)">
				<ConversationButtons />
			</div>
			<Assistant />
		</div>
	);
}
