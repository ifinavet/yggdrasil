import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import StudentsOverview from "@/components/students/students-overview";
import StudentsWithPointsOverview from "@/components/students/students-with-points-overview";

export default function StudentsPage() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Studenter" }]} />

			<Tabs defaultValue="all">
				<TabsList>
					<TabsTrigger value="all">Alle studenter</TabsTrigger>
					<TabsTrigger value="points">Studenter som har prikker</TabsTrigger>
				</TabsList>
				<TabsContent value="all">
					<StudentsOverview />
				</TabsContent>
				<TabsContent value="points">
					<StudentsWithPointsOverview />
				</TabsContent>
			</Tabs>
		</>
	);
}
