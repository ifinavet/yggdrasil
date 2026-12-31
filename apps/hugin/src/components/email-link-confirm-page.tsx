"use client";

import { Button } from "@workspace/ui/components/button";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { MailCheck } from "lucide-react";
import Link from "next/link";
import { type ComponentType, type ReactNode, useState } from "react";
import { FormStatePanel } from "@/components/form-state-panel";
import { useEmailLinkToken } from "@/lib/use-email-link-token";

type Panel = { readonly title: string; readonly body: string };

export type EmailLinkConfirmCopy = Panel & {
	readonly button: string;
	readonly confirming: string;
	readonly backToForm: string;
	readonly retry: string;
	readonly refusedTitle?: string;
	readonly expired: Panel;
	readonly invalid: Panel;
	readonly error: Panel;
};

type ClosedLink<Receipt> =
	{ state: "confirmed"; receipt: Receipt } | { state: "expired" } | { state: "invalid" };

type TokenArgs = { token: string };

type LinkQuery = FunctionReference<
	"query",
	"public",
	TokenArgs,
	{ state: "pending" } | ClosedLink<unknown>
>;

type LinkReceipt<Query extends LinkQuery> = Extract<
	FunctionReturnType<Query>,
	{ state: "confirmed" }
>["receipt"];

type LinkProps<Query extends LinkQuery> = {
	link: Query;
	confirm: FunctionReference<
		"mutation",
		"public",
		TokenArgs,
		ClosedLink<LinkReceipt<Query>> | { state: "refused"; message: string }
	>;
	copy: EmailLinkConfirmCopy;
	Receipt: ComponentType<{ receipt: LinkReceipt<Query>; token: string }>;
};

export function EmailLinkConfirmPage<Query extends LinkQuery>({
	link,
	confirm,
	copy,
	formPath,
	Receipt,
}: Readonly<
	LinkProps<Query> & {
		formPath: string;
	}
>) {
	const token = useEmailLinkToken();
	const backToForm = (
		<Button asChild>
			<Link href={formPath}>{copy.backToForm}</Link>
		</Button>
	);
	if (token === undefined) return null;
	if (!token) return <FormStatePanel {...copy.invalid} action={backToForm} />;
	return (
		<ConfirmLink
			key={token}
			token={token}
			link={link}
			confirm={confirm}
			copy={copy}
			backToForm={backToForm}
			Receipt={Receipt}
		/>
	);
}

type Attempt<Receipt> =
	| ClosedLink<Receipt>
	| { state: "refused"; message: string }
	| { state: "idle" | "confirming" | "error" };

function ConfirmLink<Query extends LinkQuery>({
	token,
	link,
	confirm,
	copy,
	backToForm,
	Receipt,
}: Readonly<LinkProps<Query> & { token: string; backToForm: ReactNode }>) {
	const linkStatus = useQuery(link as LinkQuery, { token }) as
		| FunctionReturnType<Query>
		| undefined;
	const runConfirm = useMutation(confirm);
	const [attempt, setAttempt] = useState<Attempt<LinkReceipt<Query>>>({ state: "idle" });
	const result: Attempt<LinkReceipt<Query>> =
		attempt.state === "idle" && linkStatus && linkStatus.state !== "pending" ? linkStatus : attempt;

	const onConfirm = async () => {
		setAttempt({ state: "confirming" });
		try {
			setAttempt(await runConfirm({ token }));
		} catch {
			setAttempt({ state: "error" });
		}
	};

	if (linkStatus === undefined) return null;
	if (result.state === "confirmed") return <Receipt receipt={result.receipt} token={token} />;
	if (result.state === "expired" || result.state === "invalid") {
		return <FormStatePanel {...copy[result.state]} action={backToForm} />;
	}
	if (result.state === "refused") {
		return (
			<FormStatePanel
				title={copy.refusedTitle ?? copy.error.title}
				body={result.message}
				action={backToForm}
			/>
		);
	}
	if (result.state === "error") {
		return (
			<FormStatePanel
				{...copy.error}
				action={
					<Button type="button" onClick={() => void onConfirm()}>
						{copy.retry}
					</Button>
				}
			/>
		);
	}
	return (
		<FormStatePanel
			icon={<MailCheck className="size-6" />}
			title={copy.title}
			body={copy.body}
			action={
				<Button
					type="button"
					disabled={result.state === "confirming"}
					onClick={() => void onConfirm()}
					className="h-[52px] w-full rounded-[13px] font-semibold"
				>
					{result.state === "confirming" ? copy.confirming : copy.button}
				</Button>
			}
		/>
	);
}
