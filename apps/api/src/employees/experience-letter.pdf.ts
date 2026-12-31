import PDFDocument from "pdfkit";
import {
  LETTERHEAD_BLUE,
  LETTERHEAD_BOTTOM_MARGIN,
  LETTERHEAD_CONTENT_TOP,
  mergeOntoLetterhead,
} from "../billing/letterhead";

export interface ExperienceLetterData {
  legalName: string;
  cin?: string;
  employeeName: string;
  employeeCode: string;
  employmentType?: string;
  designation?: string | null;
  department?: string | null;
  joiningDate: string;
  exitDate: string;
  issuedDate: string;
}

function formatLongDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(dt);
}

function formatEmploymentType(raw?: string): string {
  if (!raw) return "full-time";
  return raw.replace(/_/g, "-").toLowerCase();
}

/** Generate a standard Indian corporate Experience Letter PDF overlaid on the company letterhead. */
export async function buildExperienceLetterPdf(data: ExperienceLetterData): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    compress: false,
    margins: { top: LETTERHEAD_CONTENT_TOP, bottom: LETTERHEAD_BOTTOM_MARGIN, left: 56, right: 56 },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const year = data.exitDate.slice(0, 4);
  const refNo = `HR/EXP/${year}/${data.employeeCode}`;
  const pageWidth = doc.page.width - 112; // 56pt left + 56pt right

  // Reference & Date
  doc.font("Helvetica").fontSize(10).fillColor("#4B5563");
  doc.text(`Ref No: ${refNo}`, 56, LETTERHEAD_CONTENT_TOP, { continued: true });
  doc.text(`Date: ${formatLongDate(data.issuedDate)}`, { align: "right" });

  doc.moveDown(1.8);

  // Title
  doc
    .font("Helvetica-Bold")
    .fontSize(14)
    .fillColor(LETTERHEAD_BLUE)
    .text("EXPERIENCE LETTER", { align: "center", underline: true });

  doc.moveDown(1.6);

  // Salutation
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111827").text("TO WHOMSOEVER IT MAY CONCERN");
  doc.moveDown(1);

  // Paragraph 1: Core employment & tenure
  const empBasis = formatEmploymentType(data.employmentType);
  doc.font("Helvetica").fontSize(10.5).fillColor("#1F2937").lineGap(4.5);
  doc.text(
    `This is to certify that ${data.employeeName} (Employee ID: ${data.employeeCode}) was employed with ${data.legalName} on a ${empBasis} basis from ${formatLongDate(data.joiningDate)} to ${formatLongDate(data.exitDate)}.`,
  );

  doc.moveDown(0.8);

  // Paragraph 2: Last held designation & department
  const rolePhrase = data.designation ? `the position of ${data.designation}` : "a full-time role";
  const deptPhrase = data.department ? ` within the ${data.department} department` : "";
  doc.text(`At the time of leaving the organization, they held ${rolePhrase}${deptPhrase}.`);

  doc.moveDown(1);

  // Structured BGV summary box
  const boxY = doc.y;
  const rows: Array<[string, string]> = [
    ["Employee Name", data.employeeName],
    ["Employee ID", data.employeeCode],
    ["Designation", data.designation || "—"],
    ["Department", data.department || "—"],
    ["Date of Joining", formatLongDate(data.joiningDate)],
    ["Last Working Day", formatLongDate(data.exitDate)],
  ];
  const rowH = 20;
  const boxH = rows.length * rowH + 12;

  doc
    .save()
    .roundedRect(56, boxY, pageWidth, boxH, 6)
    .fillAndStroke("#F8FAFC", "#E2E8F0")
    .restore();

  rows.forEach(([label, val], idx) => {
    const ry = boxY + 8 + idx * rowH;
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#475569").text(label, 70, ry, { width: 150 });
    doc.font("Helvetica").fontSize(9.5).fillColor("#0F172A").text(`:  ${val}`, 225, ry, { width: pageWidth - 180 });
  });

  doc.y = boxY + boxH + 16;

  // Paragraph 3: Conduct & performance
  doc.font("Helvetica").fontSize(10.5).fillColor("#1F2937").lineGap(4.5);
  doc.text(
    `During their tenure with us, ${data.employeeName} handled their assigned responsibilities sincerely and professionally. Their overall conduct and performance throughout their employment period were found to be satisfactory.`,
    56,
  );

  doc.moveDown(0.8);

  // Paragraph 4: Closing wishes
  doc.text(
    `We appreciate ${data.employeeName}'s contributions to the organization and wish them every success in all future professional endeavors.`,
  );

  doc.moveDown(2.2);

  // Signatory + Company Seal block
  const sigY = doc.y;
  doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#111827").text(`For ${data.legalName}`, 56, sigY);
  doc.font("Helvetica").fontSize(9.5).fillColor("#4B5563").text("Authorized Signatory", 56, sigY + 46);
  doc.text("Human Resources & Management", 56, sigY + 60);
  if (data.cin) {
    doc.fontSize(8.5).fillColor("#64748B").text(`CIN: ${data.cin}`, 56, sigY + 75);
  }

  // Right-side Company Seal box
  doc
    .save()
    .roundedRect(56 + pageWidth - 120, sigY + 8, 120, 56, 6)
    .dash(3, { space: 3 })
    .stroke("#CBD5E1")
    .restore();
  doc
    .font("Helvetica")
    .fontSize(8.5)
    .fillColor("#94A3B8")
    .text("Company Seal / Stamp", 56 + pageWidth - 120, sigY + 31, { width: 120, align: "center" });

  doc.end();
  const raw = await done;
  return mergeOntoLetterhead(raw);
}
