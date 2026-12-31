"use client";

import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Laptop, Moon, Sun, TriangleAlert } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const Icon = {
	"light": Sun,
	"dark": Moon,
	"system": Laptop
}

export default function ThemeSwitcher() {
	const [isMounted, setIsMounted] = useState(false);
	const { theme = "system", setTheme } = useTheme();

	useEffect(() => {
		setIsMounted(true);
	}, []);

	if (!isMounted) {
		return null;
	}

	const ICON_SIZE = 16;
	const CurrentIcon = Icon[theme as keyof typeof Icon] ?? TriangleAlert;

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant='ghost' size={"sm"} className='max-md:size-11' aria-label="Velg fargetema">
					<CurrentIcon size={ICON_SIZE} />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent className='w-content' align='start'>
				<DropdownMenuRadioGroup value={theme} onValueChange={(e) => setTheme(e)}>
					<DropdownMenuRadioItem className='flex gap-2' value='light'>
						<Sun size={ICON_SIZE} className='text-muted-foreground' /> <span>Lyst</span>
					</DropdownMenuRadioItem>
					<DropdownMenuRadioItem className='flex gap-2' value='dark'>
						<Moon size={ICON_SIZE} className='text-muted-foreground' /> <span>Mørkt</span>
					</DropdownMenuRadioItem>
					<DropdownMenuRadioItem className='flex gap-2' value='system'>
						<Laptop size={ICON_SIZE} className='text-muted-foreground' /> <span>Følg systemet</span>
					</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
