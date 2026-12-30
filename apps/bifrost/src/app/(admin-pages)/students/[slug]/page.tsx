import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Heading } from "@workspace/ui/components/title";
import { preloadQuery } from "convex/nextjs";
import { PointsButton } from "@/components/students/points-button";
import StudentPoints from "@/components/students/points-table/student-points";
import { StudentEvents } from "@/components/students/student-events";
import UpdateStudentForm from "@/components/students/update-student-form";

export default async function StudentPage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"students"> }>;
}>) {
	const { slug: id } = await params;

	const token = await getAuthToken();
	const preloadedStudent = await preloadQuery(
		api.users.students.queries.getById,
		{ id },
		{ token },
	);

	return (
		<>
			<UpdateStudentForm preloadedStudent={preloadedStudent} />

			<p className="text-sm text-muted-foreground">
				NB! Dersom du trenger å låse opp studenten, eller endre noen andre ting som ikke er her gå
				til clerk dashboardet.
			</p>

			<Heading as="h3">Prikker</Heading>
			<div className="flex flex-col gap-4">
				<PointsButton studentId={id} />

				<StudentPoints student_id={id} />
			</div>

			<StudentEvents studentId={id} />
		</>
	);
}
