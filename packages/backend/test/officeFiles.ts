import { DAY_MS } from "@workspace/shared/time";
import { strToU8, zipSync } from "fflate";

export const buildWordFile = (text: string) =>
	zipSync({
		"[Content_Types].xml": strToU8(
			'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
		),
		"_rels/.rels": strToU8(
			'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
		),
		"word/document.xml": strToU8(
			`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
		),
	});

type Cell = string | number | boolean | Date | null;

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

function buildCellXml(cell: Cell) {
	if (cell === null) return "";
	if (typeof cell === "string") return `<c t="inlineStr"><is><t>${cell}</t></is></c>`;
	if (typeof cell === "boolean") return `<c t="b"><v>${Number(cell)}</v></c>`;
	if (typeof cell === "number") return `<c><v>${cell}</v></c>`;
	return `<c s="1"><v>${(cell.getTime() - EXCEL_EPOCH) / DAY_MS}</v></c>`;
}

export function buildSpreadsheet(sheets: Record<string, Cell[][]>) {
	const names = Object.keys(sheets);
	const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
	const links = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
	const buildAddressAttribute = (row: number, column: number) =>
		` r="${String.fromCodePoint(65 + column)}${row + 1}"`;
	const buildSheetXml = (rows: Cell[][]) =>
		`<worksheet xmlns="${main}"><sheetData>${rows
			.map(
				(row, index) =>
					`<row r="${index + 1}">${row
						.map((cell, column) =>
							buildCellXml(cell).replace("<c", `<c${buildAddressAttribute(index, column)}`),
						)
						.join("")}</row>`,
			)
			.join("")}</sheetData></worksheet>`;
	return zipSync({
		"xl/workbook.xml": strToU8(
			`<workbook xmlns="${main}" xmlns:r="${links}"><sheets>${names
				.map((name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="r${index + 1}"/>`)
				.join("")}</sheets></workbook>`,
		),
		"xl/_rels/workbook.xml.rels": strToU8(
			`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names
				.map(
					(_, index) =>
						`<Relationship Id="r${index + 1}" Type="${links}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
				)
				.join(
					"",
				)}<Relationship Id="styles" Type="${links}/styles" Target="styles.xml"/></Relationships>`,
		),
		"xl/styles.xml": strToU8(
			`<styleSheet xmlns="${main}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
		),
		...Object.fromEntries(
			Object.values(sheets).map((rows, index) => [
				`xl/worksheets/sheet${index + 1}.xml`,
				strToU8(buildSheetXml(rows)),
			]),
		),
	});
}

export const buildPdf = (text: string) => {
	const content = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
	return strToU8(
		`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${content.length}>>stream
${content}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`,
	);
};
