"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { useInlineRegion } from "@workspace/ui/hooks/use-inline-region";
import { useState } from "react";
import StudentPointsForm from "./student-points-form";

type StudentProps = Readonly<{ studentId: Id<"students"> }>;

export function PointsButton({ studentId }: StudentProps) {
	const [isOpen, setIsOpen] = useState(false);
	return (
		<>
			<Button
				className="self-end"
				variant="outline"
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
			>
				Gi prikk(er)
			</Button>
			{isOpen && <PointsForm studentId={studentId} onClose={() => setIsOpen(false)} />}
		</>
	);
}

function PointsForm({ studentId, onClose }: StudentProps & Readonly<{ onClose: () => void }>) {
	const panel = useInlineRegion<HTMLElement>(onClose);
	return (
		<Box as="section" ref={panel} aria-label="Gi prikker" className="grid gap-6 p-4">
			<p className="max-w-prose text-sm text-muted-foreground">
				Gi bare prikker manuelt når det har skjedd noe alvorlig eller ekstraordinært. Under normale
				forhold er prikkene som gis automatisk, nok.
			</p>
			<StudentPointsForm studentId={studentId} onClose={onClose} />
		</Box>
	);
}
