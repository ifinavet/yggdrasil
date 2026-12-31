"use client";

import { getDegreeName } from "@workspace/shared/constants";
import { fromBase64 } from "@workspace/shared/utils";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import React, { useState } from "react";

type DegreeTableProps = {
	registrants: Record<string, Record<string, Record<number, number>>>;
};

export default function DegreeTable({ registrants }: Readonly<DegreeTableProps>) {
	const [selectedDegree, setSelectedDegree] = useState<string>(Object.keys(registrants)[0] || "Bachelor");

	return (
		<div className="my-2">
			<Tabs defaultValue={selectedDegree} onValueChange={setSelectedDegree}>
				<TabsList>
					{Object.keys(registrants).map((degree) => (
						<TabsTrigger value={degree} key={degree}>
							{getDegreeName(degree)}
						</TabsTrigger>
					))}
				</TabsList>
				<TabsContent value={selectedDegree}>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Studieprogram</TableHead>
								<TableHead>År</TableHead>
								<TableHead>Antall</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{Object.entries(registrants[selectedDegree] ?? {}).map(([program, semesters]) => (
								<React.Fragment key={program}>
									<TableRow>
										<TableCell colSpan={3}>{fromBase64(program)}</TableCell>
									</TableRow>
									{Object.entries(semesters).map(([year, count]) => (
										<TableRow key={year}>
											<TableCell></TableCell>
											<TableCell>{year}</TableCell>
											<TableCell>{count}</TableCell>
										</TableRow>
									))}
								</React.Fragment>
							))}
						</TableBody>
					</Table>
				</TabsContent>
			</Tabs>
		</div>
	);
}
