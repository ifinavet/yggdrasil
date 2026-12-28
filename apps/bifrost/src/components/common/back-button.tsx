"use client";

import { Button } from "@workspace/ui/components/button";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

export function BackButton() {
	const router = useRouter();

	return (
		<Button
			variant="outline"
			onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
		>
			<ArrowLeft aria-hidden />
			Gå tilbake
		</Button>
	);
}
