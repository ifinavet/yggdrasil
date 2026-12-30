import { Skeleton } from "@workspace/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";

const SECTIONS = [
	{ value: "registered", title: "Påmeldte", rows: 8 },
	{ value: "waitlist", title: "Venteliste", rows: 3 },
];

export default function EventLoading() {
	return (
		<Tabs defaultValue="registered">
			<TabsList>
				<TabsTrigger value="registered">Påmeldte</TabsTrigger>
				<TabsTrigger value="waitlist" disabled>
					Venteliste
				</TabsTrigger>
			</TabsList>

			{SECTIONS.map(({ value, title, rows }) => (
				<TabsContent key={value} value={value}>
					<Heading underline>{title}</Heading>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Navn</TableHead>
								<TableHead>Bemærkninger</TableHead>
								<TableHead>Påmeldings tidspunkt</TableHead>
								<TableHead>Status</TableHead>
								<TableHead></TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{Array.from({ length: rows }).map((_, index) => (
								<TableRow key={index}>
									<TableCell>
										<Skeleton className="h-4 w-32" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-4 w-24" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-4 w-36" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-10 w-44" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-10 w-10" />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</TabsContent>
			))}
		</Tabs>
	);
}
