import crypto from "crypto";
import express, { type Request, type Response } from "express";
import {
  AuditLog,
  BusRoute,
  Complaint,
  HostelLeavePass,
  HostelRoom,
  HostelRoomChangeRequest,
  HostelVisitorLog,
  LostFoundItem,
  MessHygieneInspection,
  MessMealRating,
  MessMenuItem,
  NotificationLog,
  StatutoryCase,
  SystemConfig,
  type StatutoryCellType,
} from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  addStatutoryEvidenceSchema,
  createBusRouteSchema,
  createHostelRoomSchema,
  createHygieneInspectionSchema,
  createLeavePassSchema,
  createLostFoundSchema,
  createMessRatingSchema,
  createRoomChangeSchema,
  createStatutoryCaseSchema,
  createVisitorLogSchema,
  crossSearchQuerySchema,
  idParamsSchema,
  reportBusDelaySchema,
  reportBusIncidentSchema,
  reviewDecisionSchema,
  roomCodeParamsSchema,
  roomMaintenanceSchema,
  routeCodeParamsSchema,
  submitClaimSchema,
  updateStatutoryCaseSchema,
  upsertMessMenuSchema,
  verifyClaimSchema,
  type AddStatutoryEvidenceDto,
  type CreateBusRouteDto,
  type CreateHostelRoomDto,
  type CreateHygieneInspectionDto,
  type CreateLeavePassDto,
  type CreateLostFoundDto,
  type CreateMessRatingDto,
  type CreateRoomChangeDto,
  type CreateStatutoryCaseDto,
  type CreateVisitorLogDto,
  type ReportBusDelayDto,
  type ReportBusIncidentDto,
  type ReviewDecisionDto,
  type RoomMaintenanceDto,
  type SubmitClaimDto,
  type UpdateStatutoryCaseDto,
  type UpsertMessMenuDto,
  type VerifyClaimDto,
} from "../schemas/campusServicesSchemas";
import {
  buildStatutoryComplianceReport,
  canViewerAccessStatutoryCase,
  computeStatutoryDeadlines,
  decryptStatutoryCaseForAuthorizedViewer,
  encryptEvidenceNote,
  encryptStatutorySummary,
  expireStaleLostFoundItems,
  extractVisualAndColorTags,
  findLostFoundAiMatches,
  isStatutoryCommitteeViewer,
  runCrossModuleSearch,
} from "../services/campusServices";
import {
  generateNextComplaintId,
  nowIso,
  todayDate,
} from "../services/complaintHelpers";
import { extractClientIp, requirePermission } from "../services/security";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";
import { ConflictError, ForbiddenError, NotFoundError } from "../utils/errors";
import { authenticateOptional, requireAuth } from "../utils/security";

const router = express.Router();

function genId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

// ===============================
// 0. UNIFIED CROSS-MODULE SEARCH
// ===============================

router.get(
  "/search",
  requireDatabase,
  authenticateOptional,
  validate({ query: crossSearchQuerySchema }),
  async (req: Request, res: Response) => {
    const q = String(req.query.q || "");
    const payload = await runCrossModuleSearch(q, req.user || null);
    res.json(payload);
  }
);

// ===============================
// 1. HOSTEL MODULE (ROOMS, ROOM CHANGES, MAINTENANCE, VISITORS, LEAVE PASSES)
// ===============================

router.get("/hostel/rooms", requireDatabase, authenticateOptional, async (_req: Request, res: Response) => {
  const rooms = await HostelRoom.find({}).sort({ block: 1, roomCode: 1 }).lean();
  res.json({ rooms });
});

router.post(
  "/hostel/rooms",
  requireDatabase,
  requireAuth,
  requirePermission("hostel.manage"),
  validate({ body: createHostelRoomSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateHostelRoomDto;
    const exists = await HostelRoom.findOne({ roomCode: body.roomCode }).lean();
    if (exists) throw new ConflictError(`Room ${body.roomCode} already exists`);
    const room = await HostelRoom.create({
      ...body,
      occupiedCount: 0,
      occupants: [],
      status: "Available",
      linkedComplaintIds: [],
    });
    res.status(201).json({ room });
  }
);

router.post(
  "/hostel/rooms/:roomCode/maintenance",
  requireDatabase,
  requireAuth,
  validate({ params: roomCodeParamsSchema, body: roomMaintenanceSchema }),
  async (req: Request, res: Response) => {
    const { roomCode } = req.params as { roomCode: string };
    const body = req.body as RoomMaintenanceDto;
    const room = await HostelRoom.findOne({ roomCode });
    if (!room) throw new NotFoundError(`Hostel room ${roomCode} not found`);

    const complaintId = await generateNextComplaintId();
    const submittedIso = nowIso();
    const slaHours = body.priority === "High" ? 24 : body.priority === "Low" ? 120 : 72;

    const complaint = await Complaint.create({
      complaint_id: complaintId,
      tracking_token: genId("TRK"),
      reporter_user_id: req.user!.sub,
      reporter_role: req.user!.role,
      student_name: req.user!.name,
      student_email: req.user!.email,
      category: "Hostel",
      department: "Hostel & Residential",
      campus_zone: room.block,
      location: `${room.block} · Room ${room.roomCode}`,
      asset_id: room.roomCode,
      description: body.description,
      priority: body.priority,
      status: "Pending",
      assigned_to: room.wardenName,
      assigned_user_email: room.wardenEmail,
      date_submitted: todayDate(),
      sla_hours: slaHours,
      sla_due_at: new Date(Date.now() + slaHours * 3_600_000).toISOString(),
      history: [
        {
          action: "Hostel Maintenance Logged",
          status: "Pending",
          note: `Linked to hostel room ${room.roomCode} (${room.block}).`,
          actor: req.user!.name,
          timestamp: submittedIso,
        },
      ],
    });

    room.linkedComplaintIds = [...(room.linkedComplaintIds || []), complaintId];
    if (body.priority === "High") room.status = "Maintenance";
    await room.save();

    res.status(201).json({ complaint, room });
  }
);

router.get("/hostel/room-changes", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const isHostelStaff = ["Warden", "Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    req.user!.role
  );
  const requests = isHostelStaff
    ? await HostelRoomChangeRequest.find({}).sort({ createdAt: -1 }).lean()
    : await HostelRoomChangeRequest.find({ studentEmail: req.user!.email }).sort({ createdAt: -1 }).lean();
  res.json({ requests });
});

router.post(
  "/hostel/room-changes",
  requireDatabase,
  requireAuth,
  validate({ body: createRoomChangeSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateRoomChangeDto;
    const targetRoom = await HostelRoom.findOne({ roomCode: body.requestedRoom }).lean();
    if (!targetRoom) throw new NotFoundError(`Requested room ${body.requestedRoom} not found`);

    const created = await HostelRoomChangeRequest.create({
      requestId: genId("RCH"),
      studentId: req.user!.sub,
      studentName: req.user!.name,
      studentEmail: req.user!.email,
      currentRoom: body.currentRoom,
      requestedRoom: body.requestedRoom,
      reason: body.reason,
      status: "Pending",
    });
    res.status(201).json({ request: created });
  }
);

router.post(
  "/hostel/room-changes/:id/review",
  requireDatabase,
  requireAuth,
  requirePermission("hostel.manage"),
  validate({ params: idParamsSchema, body: reviewDecisionSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as ReviewDecisionDto;
    const reqDoc = await HostelRoomChangeRequest.findOne({ requestId: id });
    if (!reqDoc) throw new NotFoundError(`Room-change request ${id} not found`);

    reqDoc.status = body.decision;
    reqDoc.reviewedBy = req.user!.name;
    reqDoc.reviewNote = body.reviewNote;
    reqDoc.reviewedAt = nowIso();
    await reqDoc.save();

    if (body.decision === "Approved") {
      const oldRoom = await HostelRoom.findOne({ roomCode: reqDoc.currentRoom });
      const newRoom = await HostelRoom.findOne({ roomCode: reqDoc.requestedRoom });
      if (oldRoom) {
        oldRoom.occupants = oldRoom.occupants.filter((o) => o.email !== reqDoc.studentEmail);
        oldRoom.occupiedCount = oldRoom.occupants.length;
        if (oldRoom.occupiedCount < oldRoom.capacity && oldRoom.status === "Occupied") {
          oldRoom.status = "Available";
        }
        await oldRoom.save();
      }
      if (newRoom && newRoom.occupiedCount < newRoom.capacity) {
        newRoom.occupants.push({
          studentId: reqDoc.studentId,
          name: reqDoc.studentName,
          email: reqDoc.studentEmail,
        });
        newRoom.occupiedCount = newRoom.occupants.length;
        if (newRoom.occupiedCount >= newRoom.capacity) newRoom.status = "Occupied";
        await newRoom.save();
      }
    }

    res.json({ request: reqDoc });
  }
);

router.get("/hostel/visitors", requireDatabase, requireAuth, async (_req: Request, res: Response) => {
  const visitors = await HostelVisitorLog.find({}).sort({ checkInAt: -1 }).limit(100).lean();
  res.json({ visitors });
});

router.post(
  "/hostel/visitors",
  requireDatabase,
  requireAuth,
  requirePermission("hostel.log_visitor"),
  validate({ body: createVisitorLogSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateVisitorLogDto;
    const visitor = await HostelVisitorLog.create({
      visitId: genId("VIS"),
      ...body,
      checkInAt: nowIso(),
      checkOutAt: null,
      loggedBy: req.user!.name,
    });
    res.status(201).json({ visitor });
  }
);

router.post(
  "/hostel/visitors/:id/checkout",
  requireDatabase,
  requireAuth,
  requirePermission("hostel.log_visitor"),
  validate({ params: idParamsSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const visitor = await HostelVisitorLog.findOneAndUpdate(
      { visitId: id },
      { $set: { checkOutAt: nowIso() } },
      { returnDocument: "after" }
    );
    if (!visitor) throw new NotFoundError(`Visitor entry ${id} not found`);
    res.json({ visitor });
  }
);

router.get("/hostel/leave-passes", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const isWarden = ["Warden", "HOD", "Administrator", "Super Administrator"].includes(req.user!.role);
  const passes = isWarden
    ? await HostelLeavePass.find({}).sort({ createdAt: -1 }).lean()
    : await HostelLeavePass.find({ studentEmail: req.user!.email }).sort({ createdAt: -1 }).lean();
  res.json({ passes });
});

router.post(
  "/hostel/leave-passes",
  requireDatabase,
  requireAuth,
  validate({ body: createLeavePassSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateLeavePassDto;
    const passId = genId("PASS");
    const notifiedAt = nowIso();

    const pass = await HostelLeavePass.create({
      passId,
      studentId: req.user!.sub,
      studentName: req.user!.name,
      studentEmail: req.user!.email,
      ...body,
      status: "Pending",
      parentNotifiedAt: notifiedAt,
    });

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "HOSTEL_LEAVE_PASS_REQUESTED",
      ticketId: passId,
      subject: `[Campus Hostel] ${body.passType} Pass Requested for ${req.user!.name}`,
      message: `${req.user!.name} (${body.block} · ${body.roomCode}) requested a ${body.passType} pass to ${body.destination} (${body.fromDate} → ${body.toDate}). Pending Warden approval.`,
      recipientEmail: body.parentEmail,
      recipientPhone: body.parentPhone,
      recipientRole: "Parent",
    });

    res.status(201).json({ pass, parentNotified: true });
  }
);

router.post(
  "/hostel/leave-passes/:id/review",
  requireDatabase,
  requireAuth,
  requirePermission("hostel.approve_pass"),
  validate({ params: idParamsSchema, body: reviewDecisionSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as ReviewDecisionDto;
    const pass = await HostelLeavePass.findOne({ passId: id });
    if (!pass) throw new NotFoundError(`Leave pass ${id} not found`);

    pass.status = body.decision;
    pass.reviewedBy = req.user!.name;
    pass.reviewNote = body.reviewNote;
    pass.parentNotifiedAt = nowIso();
    await pass.save();

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: `HOSTEL_LEAVE_PASS_${body.decision.toUpperCase()}`,
      ticketId: pass.passId,
      subject: `[Campus Hostel] ${pass.passType} Pass ${body.decision} — ${pass.studentName}`,
      message: `Warden ${req.user!.name} ${body.decision.toLowerCase()} ${pass.studentName}'s ${pass.passType} pass (${pass.fromDate} → ${pass.toDate}) to ${pass.destination}.`,
      recipientEmail: pass.parentEmail,
      recipientPhone: pass.parentPhone,
      recipientRole: "Parent",
    });

    res.json({ pass, parentNotified: true });
  }
);

// ===============================
// 2. MESS / CANTEEN MODULE (MENU, RATINGS, HYGIENE, VENDOR TRENDS)
// ===============================

router.get("/mess/menu", requireDatabase, async (_req: Request, res: Response) => {
  const menu = await MessMenuItem.find({}).sort({ vendorName: 1, dayOfWeek: 1, mealType: 1 }).lean();
  res.json({ menu });
});

router.post(
  "/mess/menu",
  requireDatabase,
  requireAuth,
  requirePermission("mess.manage"),
  validate({ body: upsertMessMenuSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UpsertMessMenuDto;
    const menuKey = `${body.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${body.dayOfWeek.toLowerCase()}-${body.mealType.toLowerCase()}`;
    const item = await MessMenuItem.findOneAndUpdate(
      { menuKey },
      {
        $set: {
          menuKey,
          vendorName: body.vendorName,
          dayOfWeek: body.dayOfWeek,
          mealType: body.mealType,
          items: body.items,
          caloriesEstimate: body.caloriesEstimate,
          updatedBy: req.user!.name,
        },
      },
      { upsert: true, returnDocument: "after" }
    );
    res.status(201).json({ menuItem: item });
  }
);

router.get("/mess/ratings", requireDatabase, async (_req: Request, res: Response) => {
  const ratings = await MessMealRating.find({}).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ ratings });
});

router.post(
  "/mess/ratings",
  requireDatabase,
  requireAuth,
  validate({ body: createMessRatingSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateMessRatingDto;
    const rating = await MessMealRating.create({
      ratingId: genId("MR"),
      vendorName: body.vendorName,
      date: body.date || todayDate(),
      mealType: body.mealType,
      tasteRating: body.tasteRating,
      hygieneRating: body.hygieneRating,
      portionRating: body.portionRating,
      comment: body.comment,
      ratedByEmail: req.user!.email,
      ratedByName: req.user!.name,
    });
    res.status(201).json({ rating });
  }
);

router.get("/mess/inspections", requireDatabase, async (_req: Request, res: Response) => {
  const inspections = await MessHygieneInspection.find({}).sort({ inspectedAt: -1 }).limit(50).lean();
  res.json({ inspections });
});

router.post(
  "/mess/inspections",
  requireDatabase,
  requireAuth,
  requirePermission("mess.manage"),
  validate({ body: createHygieneInspectionSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateHygieneInspectionDto;
    const passedCount = body.checklistItems.filter((c) => c.passed).length;
    const scorePct = Math.round((passedCount / body.checklistItems.length) * 100);
    const status = scorePct >= 80 ? "Pass" : scorePct >= 60 ? "Conditional" : "Fail";

    const inspection = await MessHygieneInspection.create({
      inspectionId: genId("INSP"),
      vendorName: body.vendorName,
      inspectedBy: req.user!.name,
      inspectedAt: nowIso(),
      checklistItems: body.checklistItems,
      scorePct,
      status,
      correctiveAction: body.correctiveAction,
    });
    res.status(201).json({ inspection });
  }
);

router.get("/mess/trends", requireDatabase, async (_req: Request, res: Response) => {
  const [menus, ratings, inspections, canteenComplaints] = await Promise.all([
    MessMenuItem.find({}, { vendorName: 1 }).lean(),
    MessMealRating.find({}).lean(),
    MessHygieneInspection.find({}).sort({ inspectedAt: -1 }).lean(),
    Complaint.find({ category: "Canteen", is_archived: { $ne: true } }).lean(),
  ]);

  const vendorNames = Array.from(
    new Set([
      ...menus.map((m) => m.vendorName),
      ...ratings.map((r) => r.vendorName),
      ...inspections.map((i) => i.vendorName),
    ])
  );

  const vendors = vendorNames.map((vendorName) => {
    const vRatings = ratings.filter((r) => r.vendorName === vendorName);
    const vInspections = inspections.filter((i) => i.vendorName === vendorName);
    const firstWord = vendorName.toLowerCase().split(/\s+/)[0];
    const vComplaints = canteenComplaints.filter((c) =>
      `${c.location} ${c.description}`.toLowerCase().includes(firstWord)
    );

    const avgTaste = vRatings.length
      ? Math.round((vRatings.reduce((s, r) => s + r.tasteRating, 0) / vRatings.length) * 100) / 100
      : null;
    const avgHygiene = vRatings.length
      ? Math.round((vRatings.reduce((s, r) => s + r.hygieneRating, 0) / vRatings.length) * 100) / 100
      : null;
    const avgPortion = vRatings.length
      ? Math.round((vRatings.reduce((s, r) => s + r.portionRating, 0) / vRatings.length) * 100) / 100
      : null;

    return {
      vendorName,
      ratingCount: vRatings.length,
      avgTaste,
      avgHygiene,
      avgPortion,
      latestInspectionScorePct: vInspections[0]?.scorePct ?? null,
      latestInspectionStatus: vInspections[0]?.status ?? "Pending",
      linkedCanteenComplaints: vComplaints.length,
      openCanteenComplaints: vComplaints.filter((c) => c.status !== "Resolved").length,
    };
  });

  res.json({ vendors, totalCanteenComplaints: canteenComplaints.length });
});

// ===============================
// 3. TRANSPORT MODULE (ROUTES, LIVE DELAYS, LINKED INCIDENTS)
// ===============================

router.get("/transport/routes", requireDatabase, async (_req: Request, res: Response) => {
  const routes = await BusRoute.find({}).sort({ routeCode: 1 }).lean();
  res.json({ routes });
});

router.post(
  "/transport/routes",
  requireDatabase,
  requireAuth,
  requirePermission("transport.manage"),
  validate({ body: createBusRouteSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateBusRouteDto;
    const exists = await BusRoute.findOne({ routeCode: body.routeCode }).lean();
    if (exists) throw new ConflictError(`Route ${body.routeCode} already exists`);
    const route = await BusRoute.create({
      ...body,
      status: "On Time",
      currentDelayMinutes: 0,
      delayReports: [],
      linkedComplaintIds: [],
    });
    res.status(201).json({ route });
  }
);

router.post(
  "/transport/routes/:routeCode/delay",
  requireDatabase,
  requireAuth,
  validate({ params: routeCodeParamsSchema, body: reportBusDelaySchema }),
  async (req: Request, res: Response) => {
    const { routeCode } = req.params as { routeCode: string };
    const body = req.body as ReportBusDelayDto;
    const route = await BusRoute.findOne({ routeCode });
    if (!route) throw new NotFoundError(`Bus route ${routeCode} not found`);

    const report = {
      reportId: genId("DLY"),
      delayMinutes: body.delayMinutes,
      stopName: body.stopName,
      note: body.note,
      reportedBy: req.user!.name,
      reportedAt: nowIso(),
    };

    route.delayReports = [report, ...(route.delayReports || [])].slice(0, 30);
    route.currentDelayMinutes = body.delayMinutes;
    route.status = body.delayMinutes >= 5 ? "Delayed" : "On Time";
    route.lastReportedAt = report.reportedAt;
    await route.save();

    broadcastEvent("transport:delay", {
      routeCode: route.routeCode,
      routeName: route.name,
      delayMinutes: body.delayMinutes,
      stopName: body.stopName,
    });

    res.status(201).json({ route, delayReport: report });
  }
);

router.post(
  "/transport/routes/:routeCode/incidents",
  requireDatabase,
  requireAuth,
  validate({ params: routeCodeParamsSchema, body: reportBusIncidentSchema }),
  async (req: Request, res: Response) => {
    const { routeCode } = req.params as { routeCode: string };
    const body = req.body as ReportBusIncidentDto;
    const route = await BusRoute.findOne({ routeCode });
    if (!route) throw new NotFoundError(`Bus route ${routeCode} not found`);

    const complaintId = await generateNextComplaintId();
    const submittedIso = nowIso();
    const slaHours = body.priority === "High" ? 24 : 72;

    const complaint = await Complaint.create({
      complaint_id: complaintId,
      tracking_token: genId("TRK"),
      reporter_user_id: req.user!.sub,
      reporter_role: req.user!.role,
      student_name: req.user!.name,
      student_email: req.user!.email,
      category: "Transport",
      department: "Transport & Logistics",
      campus_zone: "Transport Hub",
      location: `Route ${route.routeCode} (${route.vehicleNumber}) · ${body.stopName}`,
      asset_id: route.vehicleNumber,
      description: body.description,
      priority: body.priority,
      status: "Pending",
      assigned_to: "Transport Officer",
      date_submitted: todayDate(),
      sla_hours: slaHours,
      sla_due_at: new Date(Date.now() + slaHours * 3_600_000).toISOString(),
      history: [
        {
          action: "Transport Incident Reported",
          status: "Pending",
          note: `Linked to Route ${route.routeCode} · Vehicle ${route.vehicleNumber}.`,
          actor: req.user!.name,
          timestamp: submittedIso,
        },
      ],
    });

    route.linkedComplaintIds = [...(route.linkedComplaintIds || []), complaintId];
    await route.save();

    res.status(201).json({ complaint, route });
  }
);

// ===============================
// 4. LOST & FOUND BOARD (PHOTO, AI MATCHING, CLAIM VERIFICATION, AUTO-EXPIRY)
// ===============================

router.get("/lost-found", requireDatabase, async (_req: Request, res: Response) => {
  await expireStaleLostFoundItems();
  const items = await LostFoundItem.find({}).sort({ createdAt: -1 }).lean();
  res.json({ items });
});

router.post(
  "/lost-found",
  requireDatabase,
  requireAuth,
  validate({ body: createLostFoundSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateLostFoundDto;
    const extracted = extractVisualAndColorTags(`${body.title} ${body.description} ${body.category}`);
    const expiresAt = new Date(Date.now() + body.expiryDays * 86_400_000).toISOString();

    const item = await LostFoundItem.create({
      itemId: genId("LF"),
      type: body.type,
      title: body.title,
      description: body.description,
      category: body.category,
      location: body.location,
      photoUrl: body.photoUrl,
      visualTags: Array.from(new Set([...(body.visualTags || []), ...extracted.visualTags])),
      colorTags: Array.from(new Set([...(body.colorTags || []), ...extracted.colorTags])),
      reportedBy: req.user!.name,
      reporterEmail: req.user!.email,
      status: "Open",
      expiresAt,
    });

    const matches = await findLostFoundAiMatches(item.toObject());
    res.status(201).json({ item, aiMatches: matches });
  }
);

router.get(
  "/lost-found/:id/matches",
  requireDatabase,
  validate({ params: idParamsSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const item = await LostFoundItem.findOne({ itemId: id }).lean();
    if (!item) throw new NotFoundError(`Lost & Found item ${id} not found`);
    const matches = await findLostFoundAiMatches(item);
    res.json({ itemId: id, matches });
  }
);

router.post(
  "/lost-found/:id/claim",
  requireDatabase,
  requireAuth,
  validate({ params: idParamsSchema, body: submitClaimSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as SubmitClaimDto;
    const item = await LostFoundItem.findOne({ itemId: id });
    if (!item) throw new NotFoundError(`Lost & Found item ${id} not found`);
    if (item.status !== "Open") {
      throw new ConflictError(`Item ${id} is currently '${item.status}' and cannot be claimed`);
    }

    item.status = "Claim Pending";
    item.claimantName = req.user!.name;
    item.claimantEmail = req.user!.email;
    item.claimProof = body.claimProof;
    item.claimSubmittedAt = nowIso();
    await item.save();

    res.json({ item });
  }
);

router.post(
  "/lost-found/:id/verify-claim",
  requireDatabase,
  requireAuth,
  requirePermission("lostfound.verify_claim"),
  validate({ params: idParamsSchema, body: verifyClaimSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as VerifyClaimDto;
    const item = await LostFoundItem.findOne({ itemId: id });
    if (!item) throw new NotFoundError(`Lost & Found item ${id} not found`);

    if (body.decision === "Approve") {
      item.status = "Verified & Returned";
      item.claimVerifiedBy = req.user!.name;
      item.claimVerifiedAt = nowIso();
    } else {
      item.status = "Open";
      item.claimantName = "";
      item.claimantEmail = "";
      item.claimProof = "";
      item.claimSubmittedAt = null;
    }
    await item.save();

    res.json({ item });
  }
);

router.post(
  "/lost-found/expire",
  requireDatabase,
  requireAuth,
  requirePermission("lostfound.verify_claim"),
  async (_req: Request, res: Response) => {
    const expiredCount = await expireStaleLostFoundItems();
    res.json({ expiredCount });
  }
);

// ===============================
// 5. ANTI-RAGGING / ICC / SC-ST STATUTORY CELL WORKFLOW (STRICT ACCESS CONTROL)
// ===============================

router.post(
  "/statutory/cases",
  requireDatabase,
  requireAuth,
  validate({ body: createStatutoryCaseSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateStatutoryCaseDto;
    const caseId = genId("STAT");
    const deadlines = computeStatutoryDeadlines(body.cellType);

    const created = await StatutoryCase.create({
      caseId,
      cellType: body.cellType,
      complainantUserId: req.user!.sub,
      complainantName: req.user!.name,
      complainantEmail: req.user!.email,
      isConfidential: true,
      encryptedSummary: encryptStatutorySummary(body.summary),
      respondentDescription: body.respondentDescription,
      incidentDate: body.incidentDate,
      location: body.location,
      status: "Filed",
      mandatoryDeadlines: deadlines,
      assignedCommitteeMember: "Statutory Cell Chair",
      hearingNotes: [],
      evidenceVault: [],
    });

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "STATUTORY_CASE_FILED",
      targetType: "StatutoryCase",
      targetId: caseId,
      details: `Filed confidential ${body.cellType} statutory case (final action due ${deadlines.finalActionDueAt.slice(0, 10)})`,
      ip: extractClientIp(req),
    });

    res.status(201).json({
      case: decryptStatutoryCaseForAuthorizedViewer(created.toObject()),
    });
  }
);

router.get("/statutory/cases", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const isCommittee = isStatutoryCommitteeViewer(req.user!.role);
  const query = isCommittee ? {} : { complainantUserId: req.user!.sub };
  const rawCases = await StatutoryCase.find(query).sort({ createdAt: -1 }).lean();
  const cases = rawCases.map((c) => decryptStatutoryCaseForAuthorizedViewer(c));
  res.json({ cases, committeeAccess: isCommittee });
});

router.get(
  "/statutory/cases/:id",
  requireDatabase,
  requireAuth,
  validate({ params: idParamsSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const caseDoc = await StatutoryCase.findOne({ caseId: id }).lean();
    if (!caseDoc) throw new NotFoundError(`Statutory case ${id} not found`);

    if (!canViewerAccessStatutoryCase(caseDoc, req.user)) {
      throw new ForbiddenError(
        "Strictly confidential statutory case — restricted to Statutory Committee, Super Administrator, or the complainant"
      );
    }

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "STATUTORY_CASE_ACCESSED",
      targetType: "StatutoryCase",
      targetId: id,
      details: `Authorized access by ${req.user!.role}`,
      ip: extractClientIp(req),
    });

    res.json({ case: decryptStatutoryCaseForAuthorizedViewer(caseDoc) });
  }
);

router.patch(
  "/statutory/cases/:id",
  requireDatabase,
  requireAuth,
  requirePermission("statutory.manage_cases"),
  validate({ params: idParamsSchema, body: updateStatutoryCaseSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as UpdateStatutoryCaseDto;
    const caseDoc = await StatutoryCase.findOne({ caseId: id });
    if (!caseDoc) throw new NotFoundError(`Statutory case ${id} not found`);

    if (body.status) {
      caseDoc.status = body.status;
      if (body.status === "Closed") caseDoc.closedAt = nowIso();
    }
    if (body.assignedCommitteeMember) {
      caseDoc.assignedCommitteeMember = body.assignedCommitteeMember;
    }
    if (body.actionTakenSummary !== undefined) {
      caseDoc.actionTakenSummary = body.actionTakenSummary;
    }
    if (body.hearingNote) {
      caseDoc.hearingNotes.push({
        noteId: genId("HRG"),
        author: req.user!.name,
        note: body.hearingNote,
        createdAt: nowIso(),
      });
    }
    await caseDoc.save();

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "STATUTORY_CASE_UPDATED",
      targetType: "StatutoryCase",
      targetId: id,
      details: `Status=${caseDoc.status} updated by ${req.user!.role}`,
      ip: extractClientIp(req),
    });

    res.json({ case: decryptStatutoryCaseForAuthorizedViewer(caseDoc.toObject()) });
  }
);

router.post(
  "/statutory/cases/:id/evidence",
  requireDatabase,
  requireAuth,
  validate({ params: idParamsSchema, body: addStatutoryEvidenceSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as AddStatutoryEvidenceDto;
    const caseDoc = await StatutoryCase.findOne({ caseId: id });
    if (!caseDoc) throw new NotFoundError(`Statutory case ${id} not found`);

    if (!canViewerAccessStatutoryCase(caseDoc, req.user)) {
      throw new ForbiddenError(
        "Evidence Vault access is strictly restricted to Statutory Committee, Super Administrator, or the complainant"
      );
    }

    const evidenceId = genId("EVD");
    const checksum =
      body.sha256 ||
      crypto.createHash("sha256").update(`${body.title}:${body.fileUrl}:${Date.now()}`).digest("hex");

    caseDoc.evidenceVault.push({
      evidenceId,
      title: body.title,
      fileUrl: body.fileUrl,
      mimeType: body.mimeType,
      sha256: checksum,
      encryptedNote: encryptEvidenceNote(body.note),
      uploadedBy: req.user!.name,
      uploadedAt: nowIso(),
    });
    await caseDoc.save();

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "STATUTORY_EVIDENCE_VAULTED",
      targetType: "StatutoryCase",
      targetId: id,
      details: `Vaulted SHA-256 evidence ${evidenceId} (${checksum.slice(0, 12)})`,
      ip: extractClientIp(req),
    });

    res.status(201).json({
      evidenceId,
      sha256: checksum,
      case: decryptStatutoryCaseForAuthorizedViewer(caseDoc.toObject()),
    });
  }
);

router.get(
  "/statutory/compliance-report",
  requireDatabase,
  requireAuth,
  requirePermission("statutory.compliance_report"),
  async (req: Request, res: Response) => {
    const rawCell = String(req.query.cellType || "All");
    const cellFilter =
      rawCell === "Anti-Ragging" || rawCell === "ICC" || rawCell === "SC-ST"
        ? (rawCell as StatutoryCellType)
        : "All";
    const report = await buildStatutoryComplianceReport(cellFilter);
    res.json(report);
  }
);

export default router;
