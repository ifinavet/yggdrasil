"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { StarIcon } from "lucide-react";
import { toast } from "sonner";

export function FavoriteButton({
	favoriteKey,
	name,
	className,
}: Readonly<{ favoriteKey: string; name: string; className?: string }>) {
	const { isAuthenticated } = useConvexAuth();
	const favorites = useQuery(api.pages.favorites.listUserFavorites, isAuthenticated ? {} : "skip");
	const setFavorite = useMutation(api.pages.favorites.set);
	const isFavorite =
		favorites?.folders.includes(favoriteKey) ||
		favorites?.resources.some(({ _id }) => _id === favoriteKey);

	return (
		<Button
			type="button"
			variant="outline"
			size="icon"
			disabled={!favorites}
			aria-pressed={Boolean(isFavorite)}
			aria-label={`Favoritt: ${name}`}
			title={isFavorite ? "Fjern fra favoritter" : "Legg til i favoritter"}
			className={cn("rounded-full", className)}
			onClick={() =>
				void setFavorite({ target: favoriteKey, favorite: !isFavorite }).catch(() =>
					toast.error("Fikk ikke lagret favoritten. Prøv igjen."),
				)
			}
		>
			<StarIcon className={cn(isFavorite && "fill-warning")} />
		</Button>
	);
}
