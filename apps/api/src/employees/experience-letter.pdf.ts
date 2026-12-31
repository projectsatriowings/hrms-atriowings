import PDFDocument from "pdfkit";
import {
  LETTERHEAD_BLUE,
  LETTERHEAD_BOTTOM_MARGIN,
  LETTERHEAD_CONTENT_TOP,
  mergeOntoLetterhead,
} from "../billing/letterhead";

export interface ExperienceLetterData {
  legalName: string;
  employeeName: string;
  employeeCode: string;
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

/** Generate an Experience & Relieving Letter PDF overlaid on the company letterhead. */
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
  const refNo = `EXP/${data.employeeCode}/${year}`;

  // Reference & Date
  doc.font("Helvetica").fontSize(10).fillColor("#4B5563");
  doc.text(`Ref: ${refNo}`, 56, LETTERHEAD_CONTENT_TOP, { continued: true });
  doc.text(`Date: ${formatLongDate(data.issuedDate)}`, { align: "right" });

  doc.moveDown(2.2);

  // Title
  doc
    .font("Helvetica-Bold")
    .fontSize(14)
    .fillColor(LETTERHEAD_BLUE)
    .text("EXPERIENCE & RELIEVING LETTER", { align: "center", underline: true });

  doc.moveDown(2);

  // Salutation
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111827").text("TO WHOMSOEVER IT MAY CONCERN");
  doc.moveDown(1.2);

  const roleText = data.designation ? ` as ${data.designation}` : "";
  const deptText = data.department ? ` in the ${data.department} department` : "";

  doc.font("Helvetica").fontSize(11).fillColor("#1F2937").lineGap(5);
  doc.text(
    `This is to certify that ${data.employeeName} (Employee Code: ${data.employeeCode}) was employed with ${data.legalName}${roleText}${deptText} from ${formatLongDate(data.joiningDate)} to ${formatLongDate(data.exitDate)}.`,
  );

  doc.moveDown(1);
  doc.text(
    `During their tenure with us, they carried out their responsibilities diligently and professionally. They have been relieved from their duties at the close of business hours on ${formatLongDate(data.exitDate)}, and all company handovers and exit formalities have been duly completed.`,
  );

  doc.moveDown(1);
  doc.text("We wish them all the very best in their future endeavors.");

  doc.moveDown(3);

  // Signatory
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111827").text(`For ${data.legalName}`);
  doc.moveDown(2.5);
  doc.font("Helvetica").fontSize(10).fillColor("#4B5563").text("Authorized Signatory");
  doc.text("Human Resources & Management");

  doc.end();
  const raw = await done;
  return mergeOntoLetterhead(raw);
}
