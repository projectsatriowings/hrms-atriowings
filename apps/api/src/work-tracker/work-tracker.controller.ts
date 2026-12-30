import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { WorkTrackerService } from "./work-tracker.service";
import { CurrentUser, RequestUser, Roles } from "../common/decorators";
import { ZodBody, ZodQuery } from "../common/zod.pipe";
import {
  classifyIdleSchema,
  createWorkActivitySchema,
  monitoringPolicySchema,
  startBreakSchema,
  updateWorkActivitySchema,
  workSessionHeartbeatSchema,
  workSessionHistoryQuerySchema,
  workSessionStartSchema,
  workSessionStopSchema,
  z,
} from "@hrms/shared";

@Controller("work-tracker")
export class WorkTrackerController {
  constructor(private workTracker: WorkTrackerService) {}

  @Get("policy")
  getPolicy(@CurrentUser() user: RequestUser) {
    return this.workTracker.getPolicy(user);
  }

  @Patch("policy")
  @Roles("hr", "md")
  updatePolicy(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(monitoringPolicySchema)) body: z.infer<typeof monitoringPolicySchema>,
  ) {
    return this.workTracker.updatePolicy(user, body);
  }

  @Get("session/current")
  currentSession(@CurrentUser() user: RequestUser) {
    return this.workTracker.currentSession(user);
  }

  @Get("session/history")
  sessionHistory(
    @CurrentUser() user: RequestUser,
    @Query(ZodQuery(workSessionHistoryQuerySchema)) q: z.infer<typeof workSessionHistoryQuerySchema>,
  ) {
    return this.workTracker.sessionHistory(user, q);
  }

  @Post("session/start")
  @HttpCode(200)
  startSession(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(workSessionStartSchema.optional())) body: z.infer<typeof workSessionStartSchema> | undefined,
  ) {
    return this.workTracker.startSession(user, body ?? {});
  }

  @Post("session/stop")
  @HttpCode(200)
  stopSession(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(workSessionStopSchema.optional())) body: z.infer<typeof workSessionStopSchema> | undefined,
  ) {
    return this.workTracker.stopSession(user, body ?? { reason: "manual" });
  }

  @Post("session/heartbeat")
  @HttpCode(200)
  heartbeat(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(workSessionHeartbeatSchema)) body: z.infer<typeof workSessionHeartbeatSchema>,
  ) {
    return this.workTracker.heartbeat(user, body);
  }

  // ── Phase 2: Activities, Breaks & Idle ──

  @Get("activities")
  listActivities(@CurrentUser() user: RequestUser) {
    return this.workTracker.listActivities(user);
  }

  @Post("activities")
  createActivity(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(createWorkActivitySchema)) body: z.infer<typeof createWorkActivitySchema>,
  ) {
    return this.workTracker.createActivity(user, body);
  }

  @Patch("activities/:id")
  updateActivity(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(updateWorkActivitySchema)) body: z.infer<typeof updateWorkActivitySchema>,
  ) {
    return this.workTracker.updateActivity(user, id, body);
  }

  @Post("activities/:id/end")
  @HttpCode(200)
  endActivity(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.workTracker.endActivity(user, id);
  }

  @Post("breaks/start")
  @HttpCode(200)
  startBreak(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(startBreakSchema)) body: z.infer<typeof startBreakSchema>,
  ) {
    return this.workTracker.startBreak(user, body);
  }

  @Post("breaks/end")
  @HttpCode(200)
  endBreak(@CurrentUser() user: RequestUser) {
    return this.workTracker.endBreak(user);
  }

  @Patch("idle/:id")
  classifyIdle(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(classifyIdleSchema)) body: z.infer<typeof classifyIdleSchema>,
  ) {
    return this.workTracker.classifyIdle(user, id, body);
  }
}
