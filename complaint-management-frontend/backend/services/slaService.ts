import mongoose from "mongoose";
import { Complaint, NotificationLog, SystemConfig } from "../models";
import { getSystemConfig } from "../config/db";
import { nowIso } from "./complaintHelpers";
import { logger } from "../utils/logger";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

let activeTimer: ReturnType<typeof setInterval> | null = null;

export function computeWorkingSlaDueDate(
  startMs: number,
  slaHours: number,
  workingDays: string[] = ["Mon", "Tue", "Wed", "Thu", "Fri"],
  holidays: string[] = []
): string {
  const holidaySet = new Set(Array.isArray(holidays) ? holidays : []);
  const activeDaySet = new Set(
    Array.isArray(workingDays) && workingDays.length > 0
      ? workingDays
      : ["Mon", "Tue", "Wed", "Thu", "Fri"]
  );
  let remainingHours = Math.max(1, Number(slaHours) || 72);
  let cursor = new Date(startMs || Date.now());
  let guard = 0;

  while (remainingHours > 0 && guard < 400) {
    cursor = new Date(cursor.getTime() + 3600 * 1000);
    guard += 1;
    const dayName = DAY_NAMES[cursor.getDay()];
    const isoDate = cursor.toISOString().split("T")[0];
    if (activeDaySet.has(dayName) && !holidaySet.has(isoDate)) {
      remainingHours -= 1;
    }
  }
  return cursor.toISOString();
}

export async function runSlaSweep(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const now = Date.now();
    const cfg = await getSystemConfig().catch(() => null);
    const policies =
      Array.isArray(cfg?.slaEscalationPolicies) && cfg.slaEscalationPolicies.length > 0
        ? cfg.slaEscalationPolicies
        : [
            {
              level: 1,
              afterHoursOverdue: 0,
              notifyRole: "Department Coordinator",
              autoEscalateStatus: false,
            },
            { level: 2, afterHoursOverdue: 12, notifyRole: "HOD", autoEscalateStatus: true },
            {
              level: 3,
              afterHoursOverdue: 36,
              notifyRole: "Administrator",
              autoEscalateStatus: true,
            },
          ];

    const openTickets = await Complaint.find({
      status: { $ne: "Resolved" },
      is_archived: { $ne: true },
      sla_due_at: { $ne: "" },
    });

    for (const ticket of openTickets) {
      const dueMs = Date.parse(ticket.sla_due_at);
      if (Number.isNaN(dueMs)) continue;

      const hoursOverdue = (now - dueMs) / 3600000;
      if (hoursOverdue <= 0) continue;

      let changed = false;
      if (!ticket.is_overdue) {
        ticket.is_overdue = true;
        changed = true;
      }

      if (!ticket.sla_reminded) {
        ticket.sla_reminded = true;
        changed = true;
        ticket.history.push({
          action: "SLA Overdue Alert",
          status: ticket.status,
          note: `Ticket exceeded ${ticket.sla_hours}h SLA working-calendar deadline.`,
          actor: "SLA Monitor",
          timestamp: nowIso(),
        });
        await dispatchMultiChannelNotification({
          NotificationLog,
          SystemConfig,
          event: "SLA_OVERDUE",
          ticketId: ticket.complaint_id,
          subject: `SLA Overdue Alert: ${ticket.complaint_id} (${ticket.category})`,
          message: `Complaint ${ticket.complaint_id} assigned to ${ticket.assigned_to} has exceeded its ${ticket.sla_hours}h SLA deadline.`,
          recipientEmail: ticket.assigned_user_email || "hod@campus.edu",
          recipientRole: "HOD",
        });
      }

      const matchingTier = [...policies]
        .filter((p) => hoursOverdue >= Number(p.afterHoursOverdue || 0))
        .sort((a, b) => Number(b.afterHoursOverdue || 0) - Number(a.afterHoursOverdue || 0))[0];

      if (matchingTier?.autoEscalateStatus && ticket.status !== "Escalated") {
        ticket.status = "Escalated";
        changed = true;
        ticket.history.push({
          action: `Smart Escalation (Level ${matchingTier.level})`,
          status: "Escalated",
          note: `Auto-escalated to ${matchingTier.notifyRole} after ${Math.round(hoursOverdue)}h overdue under SLA policy.`,
          actor: "Smart SLA Escalation Engine",
          timestamp: nowIso(),
        });
        await dispatchMultiChannelNotification({
          NotificationLog,
          SystemConfig,
          event: "SMART_ESCALATION",
          ticketId: ticket.complaint_id,
          subject: `Level ${matchingTier.level} Auto-Escalation: ${ticket.complaint_id}`,
          message: `Ticket ${ticket.complaint_id} auto-escalated to ${matchingTier.notifyRole}.`,
          recipientEmail:
            matchingTier.notifyRole === "Administrator" ? "admin@campus.edu" : "hod@campus.edu",
          recipientRole: matchingTier.notifyRole,
        });
      }

      if (changed) {
        await ticket.save();
        broadcastEvent("complaint_updated", {
          complaint_id: ticket.complaint_id,
          is_overdue: ticket.is_overdue,
          status: ticket.status,
        });
      }
    }
  } catch (err) {
    logger.error({ err }, "SLA sweep error");
  }
}

export function startSlaScheduler(): ReturnType<typeof setInterval> {
  if (activeTimer) {
    clearInterval(activeTimer);
  }
  activeTimer = setInterval(() => {
    void runSlaSweep();
  }, 60_000);
  if (typeof activeTimer.unref === "function") activeTimer.unref();
  return activeTimer;
}

export function stopSlaScheduler(): void {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
}
