const mongoose = require("mongoose");
const { Complaint, NotificationLog, SystemConfig } = require("../models");
const { nowIso } = require("./complaintHelpers");
const { broadcastEvent, dispatchMultiChannelNotification } = require("../utils/notifications");

async function runSlaSweep() {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const now = Date.now();
    const openTickets = await Complaint.find({
      status: { $ne: "Resolved" },
      is_archived: { $ne: true },
      sla_due_at: { $ne: "" },
    });

    for (const ticket of openTickets) {
      const dueMs = Date.parse(ticket.sla_due_at);
      if (Number.isNaN(dueMs)) continue;

      const overdueNow = now > dueMs;
      if (overdueNow && !ticket.is_overdue) {
        ticket.is_overdue = true;
        if (!ticket.sla_reminded) {
          ticket.sla_reminded = true;
          ticket.history.push({
            action: "SLA Overdue Alert",
            status: ticket.status,
            note: `Ticket exceeded ${ticket.sla_hours}h SLA deadline.`,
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
        await ticket.save();
        broadcastEvent("complaint_updated", {
          complaint_id: ticket.complaint_id,
          is_overdue: true,
        });
      }
    }
  } catch (err) {
    console.error("SLA sweep error:", err.message);
  }
}

function startSlaScheduler() {
  const timer = setInterval(() => {
    void runSlaSweep();
  }, 60_000);
  if (typeof timer.unref === "function") timer.unref();
  return timer;
}

module.exports = {
  runSlaSweep,
  startSlaScheduler,
};
