import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { FieldVisitService } from "./field-visit.service";
import type { RequestUser } from "../common/decorators";

const empUser: RequestUser = {
  userId: "u-1",
  companyId: "c-1",
  role: "employee",
  email: "emp@example.com",
  employeeId: "e-1",
};

function makeMocks() {
  const prisma = {
    company: {
      findUnique: jest.fn().mockResolvedValue({ id: "c-1", timezone: "Asia/Kolkata" }),
    },
    employee: {
      findFirst: jest.fn().mockResolvedValue({
        id: "e-1",
        companyId: "c-1",
        department: { name: "Sales" },
        designation: { title: "Sales Executive" },
      }),
    },
    customer: {
      findFirst: jest.fn().mockResolvedValue({ id: "cust-1", name: "Acme Corp" }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    fieldVisit: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "fv-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    fieldVisitPhoto: {
      findFirst: jest.fn(),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "fvp-1", ...data })),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const svc = new FieldVisitService(prisma as never, audit as never);
  return { svc, prisma, audit };
}

describe("FieldVisitService (Phase 4)", () => {
  it("deduplicates offline visit creation using clientSyncId", async () => {
    const { svc, prisma } = makeMocks();
    const existingVisit = { id: "fv-existing", clientSyncId: "sync-123", status: "planned" };
    prisma.fieldVisit.findFirst.mockResolvedValue(existingVisit);

    const res = await svc.createVisit(empUser, { customerId: "cust-1", clientSyncId: "sync-123" });
    expect(res).toBe(existingVisit);
    expect(prisma.fieldVisit.create).not.toHaveBeenCalled();
  });

  it("rejects starting a visit without GPS coordinates or an exception reason", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "planned" });

    await expect(svc.startVisit(empUser, "fv-1", {})).rejects.toThrow(BadRequestException);
  });

  it("allows starting a visit with GPS exception reason when location is denied", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "planned" });

    const res = await svc.startVisit(empUser, "fv-1", { gpsExceptionReason: "User denied Geolocation" });
    expect(res.status).toBe("active");
    expect(res.gpsExceptionReason).toBe("User denied Geolocation");
  });

  it("rejects invalid photo MIME types", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "active" });

    await expect(
      svc.uploadPhoto(
        empUser,
        "fv-1",
        { originalname: "doc.pdf", mimetype: "application/pdf", size: 1024, buffer: Buffer.from("pdf") },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects spoofed image MIME header when magic bytes do not match", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "active" });

    await expect(
      svc.uploadPhoto(
        empUser,
        "fv-1",
        {
          originalname: "evil.jpg",
          mimetype: "image/jpeg",
          size: 32,
          buffer: Buffer.from("<script>alert(1)</script>"),
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects truncated/malformed JPEG lacking EOI marker even when header starts with FF D8 FF", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "active" });

    await expect(
      svc.uploadPhoto(
        empUser,
        "fv-1",
        {
          originalname: "malformed.jpg",
          mimetype: "image/jpeg",
          size: 16,
          buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects oversized uploads above 5 MB", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({ id: "fv-1", status: "active" });
    const bigBuf = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(5 * 1024 * 1024 + 10),
      Buffer.from([0xff, 0xd9]),
    ]);

    await expect(
      svc.uploadPhoto(
        empUser,
        "fv-1",
        {
          originalname: "huge.jpg",
          mimetype: "image/jpeg",
          size: bigBuf.length,
          buffer: bigBuf,
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("denies photo access to unauthorized employees", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisitPhoto.findFirst.mockResolvedValue({
      id: "fvp-1",
      companyId: "c-1",
      employeeId: "e-other",
      storageKey: "c-1/fv-1/photo.jpg",
    });
    prisma.employee.findFirst.mockResolvedValue({
      id: "e-other",
      managerId: "e-mgr",
      department: { headEmployeeId: "e-head" },
    });

    await expect(svc.getPhotoFile(empUser, "fvp-1")).rejects.toThrow(ForbiddenException);
  });

  it("ends an active visit with final GPS coordinates and computes duration", async () => {
    const { svc, prisma } = makeMocks();
    prisma.fieldVisit.findFirst.mockResolvedValue({
      id: "fv-1",
      status: "active",
      startedAt: new Date(Date.now() - 45 * 60_000),
      gpsExceptionReason: null,
    });

    const res = await svc.endVisit(empUser, "fv-1", {
      latitude: 13.0827,
      longitude: 80.2707,
      accuracy: 15,
      interactionSummary: "Demo completed",
    });
    expect(res.status).toBe("completed");
    expect(res.durationMinutes).toBeGreaterThanOrEqual(44);
    expect(res.endLat).toBe(13.0827);
  });
});
