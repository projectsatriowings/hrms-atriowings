import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { FieldVisitService } from "./field-visit.service";
import { CurrentUser, RequestUser } from "../common/decorators";
import { ZodBody, ZodQuery } from "../common/zod.pipe";
import {
  createFieldVisitSchema,
  endFieldVisitSchema,
  listFieldVisitsQuerySchema,
  startFieldVisitSchema,
  z,
} from "@hrms/shared";

@Controller("field-visits")
export class FieldVisitController {
  constructor(private visits: FieldVisitService) {}

  @Get("customers")
  listCustomers(@CurrentUser() user: RequestUser) {
    return this.visits.listCustomers(user);
  }

  @Get()
  listVisits(
    @CurrentUser() user: RequestUser,
    @Query(ZodQuery(listFieldVisitsQuerySchema)) q: z.infer<typeof listFieldVisitsQuerySchema>,
  ) {
    return this.visits.listVisits(user, q);
  }

  @Post()
  createVisit(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(createFieldVisitSchema)) body: z.infer<typeof createFieldVisitSchema>,
  ) {
    return this.visits.createVisit(user, body);
  }

  @Post(":id/start")
  @HttpCode(200)
  startVisit(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(startFieldVisitSchema)) body: z.infer<typeof startFieldVisitSchema>,
  ) {
    return this.visits.startVisit(user, id, body);
  }

  @Post(":id/photos")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadPhoto(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @UploadedFile() file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    @Body() body: { latitude?: string; longitude?: string; accuracy?: string; caption?: string },
  ) {
    const lat = body.latitude ? Number(body.latitude) : undefined;
    const lng = body.longitude ? Number(body.longitude) : undefined;
    const accuracy = body.accuracy ? Number(body.accuracy) : undefined;
    return this.visits.uploadPhoto(user, id, file, {
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
      accuracy: Number.isFinite(accuracy) ? accuracy : undefined,
      caption: body.caption?.slice(0, 300),
    });
  }

  @Get("photos/:photoId/file")
  async getPhotoFile(@CurrentUser() user: RequestUser, @Param("photoId") photoId: string, @Res() res: Response) {
    const { photo, buffer } = await this.visits.getPhotoFile(user, photoId);
    res.setHeader("Content-Type", photo.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(buffer);
  }

  @Post(":id/end")
  @HttpCode(200)
  endVisit(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(endFieldVisitSchema)) body: z.infer<typeof endFieldVisitSchema>,
  ) {
    return this.visits.endVisit(user, id, body);
  }
}
