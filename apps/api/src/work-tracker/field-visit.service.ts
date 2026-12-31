import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../common/audit.service";
import { RequestUser } from "../common/decorators";
import { dateOnly, minutesBetween, pageParams, pageResult, todayInTz, ymdOf } from "../common/utils";
import {
  canUseFieldVisits,
  type CreateFieldVisitInput,
  type EndFieldVisitInput,
  type ListFieldVisitsQuery,
  type StartFieldVisitInput,
} from "@hrms/shared";

const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

@Injectable()
export class FieldVisitService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private uploadRoot() {
    const base = process.env.UPLOAD_DIR?.trim()
      ? path.resolve(process.env.UPLOAD_DIR.trim())
      : path.resolve(process.cwd(), "uploads");
    return path.join(base, "field-visits");
  }

  private async companyOf(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException({ code: "not_found", message: "Company not found" });
    return company;
  }

  private async employeeOf(user: RequestUser) {
    if (!user.employeeId) {
      throw new BadRequestException({ code: "no_employee", message: "Your login is not linked to an employee record" });
    }
    const emp = await this.prisma.employee.findFirst({
      where: { id: user.employeeId, companyId: user.companyId },
      include: {
        department: { select: { name: true } },
        designation: { select: { title: true } },
      },
    });
    if (!emp) {
      throw new BadRequestException({ code: "no_employee", message: "Your login is not linked to an employee record" });
    }
    if (
      !canUseFieldVisits({
        role: user.role,
        departmentName: emp.department?.name ?? null,
        designationTitle: emp.designation?.title ?? null,
      })
    ) {
      throw new ForbiddenException({
        code: "field_visits_disabled",
        message: "Field visits are only enabled for field-facing roles and HR/MD",
      });
    }
    return emp;
  }

  private async canViewEmployee(user: RequestUser, targetEmployeeId: string): Promise<boolean> {
    if (user.role === "hr" || user.role === "md") return true;
    if (!user.employeeId) return false;
    if (user.employeeId === targetEmployeeId) return true;
    const target = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, companyId: user.companyId },
      select: { managerId: true, department: { select: { headEmployeeId: true } } },
    });
    if (!target) return false;
    return target.managerId === user.employeeId || target.department?.headEmployeeId === user.employeeId;
  }

  async listCustomers(user: RequestUser) {
    return this.prisma.customer.findMany({
      where: { companyId: user.companyId },
      select: { id: true, name: true, phone: true, email: true },
      orderBy: { name: "asc" },
    });
  }

  async createVisit(user: RequestUser, dto: CreateFieldVisitInput) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);

    const customer = await this.prisma.customer.findFirst({
      where: { id: dto.customerId, companyId: user.companyId },
      select: { id: true },
    });
    if (!customer) {
      throw new NotFoundException({ code: "customer_not_found", message: "Customer not found" });
    }

    if (dto.clientSyncId) {
      const existing = await this.prisma.fieldVisit.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: employee.id,
          clientSyncId: dto.clientSyncId,
        },
        include: { customer: { select: { id: true, name: true } }, photos: true },
      });
      if (existing) return existing;
    }

    const visitDate = dateOnly(dto.visitDate ?? todayInTz(company.timezone));
    return this.prisma.fieldVisit.create({
      data: {
        companyId: user.companyId,
        employeeId: employee.id,
        customerId: customer.id,
        visitDate,
        status: "planned",
        notes: dto.notes,
        clientSyncId: dto.clientSyncId,
      },
      include: { customer: { select: { id: true, name: true } }, photos: true },
    });
  }

  async startVisit(user: RequestUser, id: string, dto: StartFieldVisitInput) {
    const employee = await this.employeeOf(user);
    const visit = await this.prisma.fieldVisit.findFirst({
      where: { id, companyId: user.companyId, employeeId: employee.id },
    });
    if (!visit) throw new NotFoundException({ code: "not_found", message: "Field visit not found" });
    if (visit.status === "completed" || visit.status === "cancelled") {
      throw new ConflictException({ code: "visit_closed", message: "Field visit is already closed" });
    }
    if (visit.status === "active") return visit;

    const hasCoords = dto.latitude !== undefined && dto.longitude !== undefined;
    if (!hasCoords && !dto.gpsExceptionReason?.trim()) {
      throw new BadRequestException({
        code: "gps_or_reason_required",
        message: "Provide GPS coordinates or a GPS exception reason",
      });
    }

    return this.prisma.fieldVisit.update({
      where: { id: visit.id },
      data: {
        status: "active",
        startedAt: new Date(),
        ...(hasCoords
          ? { startLat: dto.latitude, startLng: dto.longitude, startAccuracy: dto.accuracy ?? null }
          : { gpsExceptionReason: dto.gpsExceptionReason?.trim() }),
        ...(dto.notes ? { notes: dto.notes } : {}),
      },
      include: { customer: { select: { id: true, name: true } }, photos: true },
    });
  }

  async uploadPhoto(
    user: RequestUser,
    visitId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    meta: { lat?: number; lng?: number; accuracy?: number; caption?: string },
  ) {
    const employee = await this.employeeOf(user);
    const visit = await this.prisma.fieldVisit.findFirst({
      where: { id: visitId, companyId: user.companyId, employeeId: employee.id },
    });
    if (!visit) throw new NotFoundException({ code: "not_found", message: "Field visit not found" });
    if (visit.status === "cancelled") {
      throw new ConflictException({ code: "visit_cancelled", message: "Cannot upload photos to a cancelled visit" });
    }

    if (!file || !file.buffer || file.size === 0) {
      throw new BadRequestException({ code: "file_required", message: "Photo file is required" });
    }
    const ext = ALLOWED_MIME[file.mimetype];
    if (!ext) {
      throw new BadRequestException({
        code: "invalid_file_type",
        message: "Only JPEG, PNG, and WebP images are allowed",
      });
    }
    if (!matchesImageMagicBytes(file.buffer, file.mimetype)) {
      throw new BadRequestException({
        code: "invalid_file_content",
        message: "File content does not match an allowed image format",
      });
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new BadRequestException({
        code: "file_too_large",
        message: "Photo size must be 5 MB or less",
      });
    }

    const relKey = path.join(user.companyId, visit.id, `${randomUUID()}.${ext}`);
    const fullPath = path.join(this.uploadRoot(), relKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.buffer);

    const photo = await this.prisma.fieldVisitPhoto.create({
      data: {
        companyId: user.companyId,
        employeeId: employee.id,
        visitId: visit.id,
        storageKey: relKey.replace(/\\/g, "/"),
        originalName: path.basename(file.originalname || `photo.${ext}`).slice(0, 180),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        lat: meta.lat,
        lng: meta.lng,
        accuracy: meta.accuracy,
        caption: meta.caption,
      },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: "field_visit.photo_uploaded",
      entityType: "FieldVisitPhoto",
      entityId: photo.id,
      after: { visitId: visit.id, sizeBytes: photo.sizeBytes, mimeType: photo.mimeType },
    });
    return photo;
  }

  async getPhotoFile(user: RequestUser, photoId: string) {
    const photo = await this.prisma.fieldVisitPhoto.findFirst({
      where: { id: photoId, companyId: user.companyId },
    });
    if (!photo) throw new NotFoundException({ code: "not_found", message: "Photo not found" });

    const allowed = await this.canViewEmployee(user, photo.employeeId);
    if (!allowed) {
      throw new ForbiddenException({ code: "forbidden", message: "You do not have permission to view this photo" });
    }

    const fullPath = path.resolve(this.uploadRoot(), photo.storageKey);
    if (!fullPath.startsWith(this.uploadRoot())) {
      throw new ForbiddenException({ code: "invalid_path", message: "Invalid storage path" });
    }
    const buffer = await fs.readFile(fullPath).catch(() => null);
    if (!buffer) {
      throw new NotFoundException({ code: "file_missing", message: "Photo file not found on disk" });
    }
    return { photo, buffer };
  }

  async endVisit(user: RequestUser, id: string, dto: EndFieldVisitInput) {
    const employee = await this.employeeOf(user);
    const visit = await this.prisma.fieldVisit.findFirst({
      where: { id, companyId: user.companyId, employeeId: employee.id },
    });
    if (!visit) throw new NotFoundException({ code: "not_found", message: "Field visit not found" });
    if (visit.status === "completed") return visit;
    if (visit.status !== "active") {
      throw new ConflictException({ code: "visit_not_active", message: "Start the visit before ending it" });
    }

    const hasCoords = dto.latitude !== undefined && dto.longitude !== undefined;
    if (!hasCoords && !dto.gpsExceptionReason?.trim() && !visit.gpsExceptionReason) {
      throw new BadRequestException({
        code: "gps_or_reason_required",
        message: "Provide final GPS coordinates or a GPS exception reason",
      });
    }

    const endedAt = new Date();
    const durationMinutes = visit.startedAt ? minutesBetween(visit.startedAt, endedAt) : 0;

    return this.prisma.fieldVisit.update({
      where: { id: visit.id },
      data: {
        status: "completed",
        endedAt,
        durationMinutes,
        ...(hasCoords ? { endLat: dto.latitude, endLng: dto.longitude, endAccuracy: dto.accuracy ?? null } : {}),
        ...(dto.gpsExceptionReason?.trim() ? { gpsExceptionReason: dto.gpsExceptionReason.trim() } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...(dto.interactionSummary !== undefined ? { interactionSummary: dto.interactionSummary } : {}),
      },
      include: { customer: { select: { id: true, name: true } }, photos: true },
    });
  }

  async listVisits(user: RequestUser, query: ListFieldVisitsQuery) {
    const { skip, take, page, pageSize } = pageParams(query.page, query.pageSize);
    const isAdmin = user.role === "hr" || user.role === "md";

    const where: Record<string, unknown> = {
      companyId: user.companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.date ? { visitDate: dateOnly(query.date) } : {}),
    };

    if (isAdmin) {
      if (query.employeeId) where.employeeId = query.employeeId;
    } else {
      if (!user.employeeId) return pageResult([], 0, page, pageSize);
      if (query.employeeId && query.employeeId !== user.employeeId) {
        const canView = await this.canViewEmployee(user, query.employeeId);
        if (!canView) {
          throw new ForbiddenException({ code: "forbidden", message: "You can only view your own or team visits" });
        }
        where.employeeId = query.employeeId;
      } else if (!query.employeeId) {
        where.OR = [
          { employeeId: user.employeeId },
          { employee: { managerId: user.employeeId } },
          { employee: { department: { headEmployeeId: user.employeeId } } },
        ];
      } else {
        where.employeeId = user.employeeId;
      }
    }

    const [rows, total] = await Promise.all([
      this.prisma.fieldVisit.findMany({
        where,
        orderBy: [{ visitDate: "desc" }, { createdAt: "desc" }],
        skip,
        take,
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true } },
          customer: { select: { id: true, name: true } },
          photos: {
            select: {
              id: true,
              originalName: true,
              mimeType: true,
              sizeBytes: true,
              lat: true,
              lng: true,
              caption: true,
              uploadedAt: true,
            },
          },
        },
      }),
      this.prisma.fieldVisit.count({ where }),
    ]);

    return pageResult(
      rows.map((v) => ({
        ...v,
        visitDate: ymdOf(v.visitDate),
      })),
      total,
      page,
      pageSize,
    );
  }
}

function matchesImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (mime === "image/jpeg") {
    // JPEG must start with SOI (FF D8 FF) and end with EOI (FF D9)
    return (
      buf.length >= 4 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8 &&
      buf[2] === 0xff &&
      buf[buf.length - 2] === 0xff &&
      buf[buf.length - 1] === 0xd9
    );
  }
  if (mime === "image/png") {
    // PNG must have 8-byte signature, IHDR chunk, and trailing IEND chunk
    return (
      buf.length >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a &&
      buf.subarray(12, 16).toString("ascii") === "IHDR" &&
      buf.includes(Buffer.from("IEND"))
    );
  }
  if (mime === "image/webp") {
    // WebP must have RIFF + matching file size + WEBP + VP8/VP8L/VP8X chunk
    if (buf.length < 20) return false;
    if (buf.subarray(0, 4).toString("ascii") !== "RIFF") return false;
    if (buf.subarray(8, 12).toString("ascii") !== "WEBP") return false;
    const chunk = buf.subarray(12, 16).toString("ascii");
    return chunk === "VP8 " || chunk === "VP8L" || chunk === "VP8X";
  }
  return false;
}
