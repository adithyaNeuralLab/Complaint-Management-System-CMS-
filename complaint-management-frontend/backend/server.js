const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// ===============================
// CONFIGURATION & CONSTANTS
// ===============================

const PORT = Number(process.env.PORT) || 5000;
const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

const VALID_CATEGORIES = [
  "Hostel",
  "Transport",
  "Library",
  "Canteen",
  "Classroom",
  "IT & Wi-Fi",
  "Administration",
  "Other",
];

const VALID_PRIORITIES = ["High", "Medium", "Low"];
const VALID_STATUSES = ["Pending", "In Progress", "Escalated", "Resolved"];

const CATEGORY_ASSIGNMENTS = {
  Hostel: "Hostel Manager",
  Transport: "Transport Manager",
  Library: "Librarian",
  Canteen: "Canteen Manager",
  Classroom: "Technical Staff",
  "IT & Wi-Fi": "IT Support Desk",
  Administration: "Admin Officer",
  Other: "College Administration",
};

// ===============================
// CONNECT TO MONGODB
// ===============================

let dbError = null;

mongoose.set("bufferCommands", false);

mongoose
  .connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
  .then(() => {
    dbError = null;
    console.log("MongoDB connected successfully");
  })
  .catch((error) => {
    dbError = error.message;
    console.log("MongoDB connection error:", error.message);
  });

mongoose.connection.on("connected", () => {
  dbError = null;
});

mongoose.connection.on("disconnected", () => {
  console.log("MongoDB disconnected");
});

// ===============================
// SCHEMAS & MODEL
// ===============================

const historyEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    status: { type: String, default: "" },
    note: { type: String, default: "" },
    actor: { type: String, default: "System" },
    timestamp: { type: String, required: true },
  },
  { _id: false }
);

const commentSchema = new mongoose.Schema(
  {
    author: { type: String, required: true, trim: true },
    role: { type: String, enum: ["Student", "Staff", "Admin"], default: "Staff" },
    message: { type: String, required: true, trim: true },
    created_at: { type: String, required: true },
  },
  { _id: true }
);

const complaintSchema = new mongoose.Schema(
  {
    complaint_id: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    student_name: {
      type: String,
      required: true,
      trim: true,
    },
    student_id: {
      type: String,
      default: "",
      trim: true,
    },
    student_email: {
      type: String,
      default: "",
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: String,
      default: "",
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    priority: {
      type: String,
      required: true,
      enum: VALID_PRIORITIES,
    },
    status: {
      type: String,
      default: "Pending",
      enum: VALID_STATUSES,
    },
    assigned_to: {
      type: String,
      default: "",
      trim: true,
    },
    date_submitted: {
      type: String,
      default: "",
    },
    resolution_date: {
      type: String,
      default: null,
    },
    feedback: {
      type: String,
      default: null,
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: null,
    },
    history: {
      type: [historyEntrySchema],
      default: [],
    },
    comments: {
      type: [commentSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const Complaint = mongoose.model("Complaint", complaintSchema);

// ===============================
// HELPERS & MIDDLEWARE
// ===============================

function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      message: "Database unavailable. Ensure MongoDB is running.",
      error: dbError || "MongoDB not connected",
    });
  }
  return next();
}

function todayDate() {
  return new Date().toISOString().split("T")[0];
}

function nowIso() {
  return new Date().toISOString();
}

function getNumericId(complaintId) {
  const match = String(complaintId || "").match(/^C(\d+)$/i);
  return match ? Number(match[1]) : 0;
}

async function generateNextComplaintId() {
  const existing = await Complaint.find({}, { complaint_id: 1 }).lean();
  const maxNum = existing.reduce(
    (max, item) => Math.max(max, getNumericId(item.complaint_id)),
    0
  );
  return `C${String(maxNum + 1).padStart(3, "0")}`;
}

function sortComplaintsNaturally(list, sortBy = "complaint_id", order = "asc") {
  const dir = order === "desc" ? -1 : 1;
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  const priorityRank = { High: 3, Medium: 2, Low: 1 };
  const statusRank = { Pending: 1, "In Progress": 2, Escalated: 3, Resolved: 4 };

  return [...list].sort((a, b) => {
    if (sortBy === "priority") {
      return dir * ((priorityRank[a.priority] || 0) - (priorityRank[b.priority] || 0));
    }
    if (sortBy === "status") {
      return dir * ((statusRank[a.status] || 0) - (statusRank[b.status] || 0));
    }
    return dir * collator.compare(String(a[sortBy] || ""), String(b[sortBy] || ""));
  });
}

// ===============================
// HOME & HEALTH ROUTES
// ===============================

app.get("/", (req, res) => {
  res.json({
    service: "Smart Complaint Management System API",
    version: "2.0.0",
    status: "running",
    database:
      mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});

app.get("/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "degraded",
    database: connected ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime()),
    error: connected ? null : dbError,
  });
});

// ===============================
// STATS ENDPOINT
// ===============================

app.get("/complaints/stats", requireDatabase, async (req, res) => {
  try {
    const complaints = await Complaint.find().lean();

    const byStatus = { Pending: 0, "In Progress": 0, Escalated: 0, Resolved: 0 };
    const byPriority = { High: 0, Medium: 0, Low: 0 };
    const byCategory = {};

    let resolutionDaysSum = 0;
    let resolutionCount = 0;
    let ratingSum = 0;
    let ratingCount = 0;

    for (const c of complaints) {
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      byPriority[c.priority] = (byPriority[c.priority] || 0) + 1;
      byCategory[c.category] = (byCategory[c.category] || 0) + 1;

      if (c.status === "Resolved" && c.date_submitted && c.resolution_date) {
        const start = Date.parse(c.date_submitted);
        const end = Date.parse(c.resolution_date);
        if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
          resolutionDaysSum += (end - start) / (1000 * 60 * 60 * 24);
          resolutionCount += 1;
        }
      }

      if (typeof c.rating === "number" && c.rating >= 1 && c.rating <= 5) {
        ratingSum += c.rating;
        ratingCount += 1;
      }
    }

    res.json({
      total: complaints.length,
      byStatus,
      byPriority,
      byCategory,
      avgResolutionDays:
        resolutionCount > 0
          ? Number((resolutionDaysSum / resolutionCount).toFixed(1))
          : 0,
      avgRating:
        ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null,
      ratingCount,
    });
  } catch (error) {
    console.error("Error computing stats:", error);
    res.status(500).json({
      message: "Error computing complaint statistics",
      error: error.message,
    });
  }
});

// ===============================
// GET ALL COMPLAINTS (WITH FILTERS)
// ===============================

app.get("/complaints", requireDatabase, async (req, res) => {
  try {
    const { status, priority, category, search, sortBy, order } = req.query;
    const query = {};

    if (status && status !== "All") query.status = status;
    if (priority && priority !== "All") query.priority = priority;
    if (category && category !== "All") query.category = category;

    if (search && String(search).trim()) {
      const escaped = String(search)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      query.$or = [
        { complaint_id: regex },
        { student_name: regex },
        { student_id: regex },
        { category: regex },
        { description: regex },
        { assigned_to: regex },
        { location: regex },
      ];
    }

    const complaints = await Complaint.find(query).lean();
    const sorted = sortComplaintsNaturally(
      complaints,
      sortBy || "complaint_id",
      order || "asc"
    );

    res.json(sorted);
  } catch (error) {
    console.error("Error fetching complaints:", error);
    res.status(500).json({
      message: "Error fetching complaints",
      error: error.message,
    });
  }
});

// ===============================
// ADD NEW COMPLAINT
// ===============================

app.post("/complaints", requireDatabase, async (req, res) => {
  try {
    const {
      complaint_id,
      student_name,
      student_id,
      student_email,
      category,
      location,
      description,
      priority,
      status,
      assigned_to,
      date_submitted,
      resolution_date,
      feedback,
    } = req.body;

    if (!student_name || !String(student_name).trim()) {
      return res.status(400).json({ message: "Student name is required" });
    }
    if (!description || String(description).trim().length < 5) {
      return res.status(400).json({
        message: "Description must be at least 5 characters long",
      });
    }

    const normalizedCategory = VALID_CATEGORIES.includes(category)
      ? category
      : category || "Other";
    const normalizedPriority = VALID_PRIORITIES.includes(priority)
      ? priority
      : "Medium";
    const normalizedStatus = VALID_STATUSES.includes(status)
      ? status
      : "Pending";

    const finalId =
      complaint_id && String(complaint_id).trim()
        ? String(complaint_id).trim()
        : await generateNextComplaintId();

    const duplicate = await Complaint.findOne({ complaint_id: finalId }).lean();
    if (duplicate) {
      return res.status(409).json({
        message: `Complaint ID ${finalId} already exists`,
      });
    }

    const assignee =
      assigned_to && String(assigned_to).trim()
        ? String(assigned_to).trim()
        : CATEGORY_ASSIGNMENTS[normalizedCategory] || "College Administration";

    const submittedDate = date_submitted || todayDate();

    const complaint = new Complaint({
      complaint_id: finalId,
      student_name: String(student_name).trim(),
      student_id: student_id ? String(student_id).trim() : "",
      student_email: student_email ? String(student_email).trim() : "",
      category: normalizedCategory,
      location: location ? String(location).trim() : "",
      description: String(description).trim(),
      priority: normalizedPriority,
      status: normalizedStatus,
      assigned_to: assignee,
      date_submitted: submittedDate,
      resolution_date: resolution_date || null,
      feedback: feedback || null,
      history: [
        {
          action: "Submitted",
          status: normalizedStatus,
          note: `Complaint logged under ${normalizedCategory} and assigned to ${assignee}.`,
          actor: String(student_name).trim(),
          timestamp: nowIso(),
        },
      ],
      comments: [],
    });

    await complaint.save();
    res.status(201).json(complaint);
  } catch (error) {
    console.error("Error adding complaint:", error);
    res.status(500).json({
      message: "Error adding complaint",
      error: error.message,
    });
  }
});

// ===============================
// BULK STATUS & BULK DELETE
// ===============================

app.post("/complaints/bulk-status", requireDatabase, async (req, res) => {
  try {
    const { complaint_ids, status, feedback } = req.body;
    if (!Array.isArray(complaint_ids) || complaint_ids.length === 0) {
      return res.status(400).json({ message: "complaint_ids array is required" });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Invalid target status" });
    }

    const updateSet = { status };
    if (status === "Resolved") {
      updateSet.resolution_date = todayDate();
      updateSet.feedback =
        (feedback && String(feedback).trim()) ||
        "Issue resolved via bulk update.";
    } else {
      updateSet.resolution_date = null;
      if (status === "Pending" || status === "In Progress") {
        updateSet.feedback = null;
      }
    }

    const historyEntry = {
      action: `Status updated to ${status}`,
      status,
      note:
        status === "Resolved"
          ? updateSet.feedback
          : `Bulk status update to ${status}.`,
      actor: "Staff",
      timestamp: nowIso(),
    };

    const result = await Complaint.updateMany(
      { complaint_id: { $in: complaint_ids } },
      {
        $set: updateSet,
        $push: { history: historyEntry },
      }
    );

    res.json({
      message: `Updated ${result.modifiedCount} complaint(s) to ${status}`,
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Error in bulk status update:", error);
    res.status(500).json({
      message: "Error updating complaints",
      error: error.message,
    });
  }
});

app.post("/complaints/bulk-delete", requireDatabase, async (req, res) => {
  try {
    const { complaint_ids } = req.body;
    if (!Array.isArray(complaint_ids) || complaint_ids.length === 0) {
      return res.status(400).json({ message: "complaint_ids array is required" });
    }

    const result = await Complaint.deleteMany({
      complaint_id: { $in: complaint_ids },
    });

    res.json({
      message: `Deleted ${result.deletedCount} complaint(s)`,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    console.error("Error in bulk delete:", error);
    res.status(500).json({
      message: "Error deleting complaints",
      error: error.message,
    });
  }
});

// ===============================
// UPDATE COMPLAINT (PUT / PATCH)
// ===============================

async function handleUpdateComplaint(req, res) {
  try {
    const existing = await Complaint.findOne({
      complaint_id: req.params.complaint_id,
    });

    if (!existing) {
      return res.status(404).json({ message: "Complaint not found" });
    }

    const allowedFields = [
      "student_name",
      "student_id",
      "student_email",
      "category",
      "location",
      "description",
      "priority",
      "status",
      "assigned_to",
      "resolution_date",
      "feedback",
      "rating",
    ];

    const updates = {};
    for (const field of allowedFields) {
      if (Object.hasOwn(req.body, field)) {
        updates[field] = req.body[field];
      }
    }

    if (updates.status && !VALID_STATUSES.includes(updates.status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }
    if (updates.priority && !VALID_PRIORITIES.includes(updates.priority)) {
      return res.status(400).json({ message: "Invalid priority value" });
    }
    if (
      Object.hasOwn(updates, "rating") &&
      updates.rating !== null &&
      (Number(updates.rating) < 1 || Number(updates.rating) > 5)
    ) {
      return res
        .status(400)
        .json({ message: "Rating must be between 1 and 5" });
    }

    const historyEntries = [];
    const actor = req.body.actor || "Staff";

    if (updates.status && updates.status !== existing.status) {
      if (updates.status === "Resolved" && !updates.resolution_date) {
        updates.resolution_date = todayDate();
      } else if (
        updates.status !== "Resolved" &&
        !Object.hasOwn(updates, "resolution_date")
      ) {
        updates.resolution_date = null;
      }
      historyEntries.push({
        action: `Status changed: ${existing.status} → ${updates.status}`,
        status: updates.status,
        note: updates.feedback || `Moved to ${updates.status}.`,
        actor,
        timestamp: nowIso(),
      });
    } else if (updates.assigned_to && updates.assigned_to !== existing.assigned_to) {
      historyEntries.push({
        action: "Reassigned",
        status: existing.status,
        note: `Assigned from ${existing.assigned_to || "Unassigned"} to ${updates.assigned_to}.`,
        actor,
        timestamp: nowIso(),
      });
    } else if (updates.rating && updates.rating !== existing.rating) {
      historyEntries.push({
        action: "Satisfaction Rated",
        status: existing.status,
        note: `Rated ${updates.rating}/5 stars.`,
        actor: existing.student_name,
        timestamp: nowIso(),
      });
    } else if (Object.keys(updates).length > 0) {
      historyEntries.push({
        action: "Details Updated",
        status: updates.status || existing.status,
        note: "Complaint fields updated.",
        actor,
        timestamp: nowIso(),
      });
    }

    const updateOps = { $set: updates };
    if (historyEntries.length > 0) {
      updateOps.$push = { history: { $each: historyEntries } };
    }

    const updatedComplaint = await Complaint.findOneAndUpdate(
      { complaint_id: req.params.complaint_id },
      updateOps,
      { new: true, runValidators: true }
    );

    res.json(updatedComplaint);
  } catch (error) {
    console.error("Error updating complaint:", error);
    res.status(500).json({
      message: "Error updating complaint",
      error: error.message,
    });
  }
}

app.put("/complaints/:complaint_id", requireDatabase, handleUpdateComplaint);
app.patch("/complaints/:complaint_id", requireDatabase, handleUpdateComplaint);

// ===============================
// ADD COMMENT TO COMPLAINT
// ===============================

app.post(
  "/complaints/:complaint_id/comments",
  requireDatabase,
  async (req, res) => {
    try {
      const { author, role, message } = req.body;
      if (!message || !String(message).trim()) {
        return res.status(400).json({ message: "Comment message is required" });
      }

      const comment = {
        author: (author && String(author).trim()) || "Staff Member",
        role: ["Student", "Staff", "Admin"].includes(role) ? role : "Staff",
        message: String(message).trim(),
        created_at: nowIso(),
      };

      const updated = await Complaint.findOneAndUpdate(
        { complaint_id: req.params.complaint_id },
        {
          $push: {
            comments: comment,
            history: {
              action: "Comment Added",
              status: "",
              note: `${comment.author} (${comment.role}): ${comment.message.slice(0, 80)}`,
              actor: comment.author,
              timestamp: comment.created_at,
            },
          },
        },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ message: "Complaint not found" });
      }

      res.status(201).json(updated);
    } catch (error) {
      console.error("Error adding comment:", error);
      res.status(500).json({
        message: "Error adding comment",
        error: error.message,
      });
    }
  }
);

// ===============================
// DELETE COMPLAINT
// ===============================

app.delete("/complaints/:complaint_id", requireDatabase, async (req, res) => {
  try {
    const deletedComplaint = await Complaint.findOneAndDelete({
      complaint_id: req.params.complaint_id,
    });

    if (!deletedComplaint) {
      return res.status(404).json({
        message: "Complaint not found",
      });
    }

    res.json({
      message: "Complaint deleted successfully",
      complaint_id: req.params.complaint_id,
    });
  } catch (error) {
    console.error("Error deleting complaint:", error);
    res.status(500).json({
      message: "Error deleting complaint",
      error: error.message,
    });
  }
});

// ===============================
// START SERVER
// ===============================

app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
