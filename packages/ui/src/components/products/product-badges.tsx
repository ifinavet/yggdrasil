import { Badge } from "@workspace/ui/components/badge";

export function ProductStatusBadge({ active }: Readonly<{ active: boolean }>) {
	return (
		<Badge variant={active ? "default" : "secondary"}>{active ? "Aktiv" : "Arkivert"}</Badge>
	);
}
