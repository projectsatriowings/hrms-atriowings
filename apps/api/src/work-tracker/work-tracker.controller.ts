import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { WorkTrackerService } from "./work-tracker.service";
import { CurrentUser, Public, RequestUser, Roles } from "../common/decorators";
import { ZodBody, ZodQuery } from "../common/zod.pipe";
import {
  classifyIdleSchema,
  collectorUsageBatchSchema,
  completeWorkTaskSchema,
  createOvertimeRequestSchema,
  createWorkActivitySchema,
  createWorkTaskSchema,
  dateString,
  decideOvertimeSchema,
  listOvertimeQuerySchema,
  listWorkTasksQuerySchema,
  monitoringPolicySchema,
  registerDeviceSchema,
  reviewWorkTaskSchema,
  startBreakSchema,
  updateWorkActivitySchema,
  updateWorkTaskSchema,
  upsertAppRuleSchema,
  workSessionHeartbeatSchema,
  workSessionHistoryQuerySchema,
  workSessionStartSchema,
  workSessionStopSchema,
  workTrackerReportsQuerySchema,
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

  // ── Phase 3: Task Management ──

  @Get("tasks")
  listTasks(
    @CurrentUser() user: RequestUser,
    @Query(ZodQuery(listWorkTasksQuerySchema)) q: z.infer<typeof listWorkTasksQuerySchema>,
  ) {
    return this.workTracker.listTasks(user, q);
  }

  @Post("tasks")
  createTask(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(createWorkTaskSchema)) body: z.infer<typeof createWorkTaskSchema>,
  ) {
    return this.workTracker.createTask(user, body);
  }

  @Patch("tasks/:id")
  updateTask(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(updateWorkTaskSchema)) body: z.infer<typeof updateWorkTaskSchema>,
  ) {
    return this.workTracker.updateTask(user, id, body);
  }

  @Post("tasks/:id/start")
  @HttpCode(200)
  startTask(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.workTracker.startTask(user, id);
  }

  @Post("tasks/:id/pause")
  @HttpCode(200)
  pauseTask(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.workTracker.pauseTask(user, id);
  }

  @Post("tasks/:id/complete")
  @HttpCode(200)
  completeTask(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(completeWorkTaskSchema.optional())) body: z.infer<typeof completeWorkTaskSchema> | undefined,
  ) {
    return this.workTracker.completeTask(user, id, body ?? {});
  }

  @Post("tasks/:id/review")
  @HttpCode(200)
  reviewTask(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(reviewWorkTaskSchema)) body: z.infer<typeof reviewWorkTaskSchema>,
  ) {
    return this.workTracker.reviewTask(user, id, body);
  }

  // ── Phase 5: Optional Collector, Devices & App Rules ──

  @Get("devices")
  listDevices(@CurrentUser() user: RequestUser) {
    return this.workTracker.listDevices(user);
  }

  @Post("devices/register")
  registerDevice(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(registerDeviceSchema)) body: z.infer<typeof registerDeviceSchema>,
  ) {
    return this.workTracker.registerDevice(user, body);
  }

  @Post("devices/:id/revoke")
  @HttpCode(200)
  revokeDevice(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.workTracker.revokeDevice(user, id);
  }

  @Get("app-rules")
  @Roles("hr", "md")
  listAppRules(@CurrentUser() user: RequestUser) {
    return this.workTracker.listAppRules(user);
  }

  @Post("app-rules")
  @Roles("hr", "md")
  upsertAppRule(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(upsertAppRuleSchema)) body: z.infer<typeof upsertAppRuleSchema>,
  ) {
    return this.workTracker.upsertAppRule(user, body);
  }

  @Public()
  @Get("collector/status")
  collectorStatus(@Headers("x-device-token") token: string | undefined) {
    return this.workTracker.collectorStatus(token ?? "");
  }

  @Public()
  @Post("collector/usage")
  @HttpCode(200)
  ingestCollectorUsage(
    @Headers("x-device-token") token: string | undefined,
    @Body(ZodBody(collectorUsageBatchSchema)) body: z.infer<typeof collectorUsageBatchSchema>,
  ) {
    return this.workTracker.ingestCollectorUsage(token ?? "", body);
  }

  // ── Phase 6: Overtime & Management Reports ──

  @Get("overtime")
  listOvertime(
    @CurrentUser() user: RequestUser,
    @Query(ZodQuery(listOvertimeQuerySchema)) q: z.infer<typeof listOvertimeQuerySchema>,
  ) {
    return this.workTracker.listOvertimeRequests(user, q);
  }

  @Post("overtime")
  createOvertime(
    @CurrentUser() user: RequestUser,
    @Body(ZodBody(createOvertimeRequestSchema)) body: z.infer<typeof createOvertimeRequestSchema>,
  ) {
    return this.workTracker.createOvertimeRequest(user, body);
  }

  @Post("overtime/:id/decide")
  @HttpCode(200)
  decideOvertime(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body(ZodBody(decideOvertimeSchema)) body: z.infer<typeof decideOvertimeSchema>,
  ) {
    return this.workTracker.decideOvertimeRequest(user, id, body);
  }

  @Get("reports")
  managementReport(
    @CurrentUser() user: RequestUser,
    @Query(ZodQuery(workTrackerReportsQuerySchema)) q: z.infer<typeof workTrackerReportsQuerySchema>,
  ) {
    return this.workTracker.managementReport(user, q);
  }

  @Get("employee/:id/timeline")
  employeeTimeline(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Query(ZodQuery(z.object({ date: dateString.optional() }))) q: { date?: string },
  ) {
    return this.workTracker.employeeTimeline(user, id, q.date);
  }
}
