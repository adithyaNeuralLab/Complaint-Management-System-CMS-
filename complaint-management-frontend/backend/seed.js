const mongoose = require("mongoose");

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

const sampleComplaints = [
  {
    complaint_id: "C001",
    student_name: "Aarav Sharma",
    student_id: "STU-2026-014",
    student_email: "aarav.sharma@campus.edu",
    category: "Hostel",
    location: "Block B · Room 204",
    description:
      "Hot water geyser has not been heating since Tuesday morning and the bathroom exhaust fan makes loud rattling noise.",
    priority: "High",
    status: "In Progress",
    assigned_to: "Hostel Manager",
    date_submitted: "2026-12-01",
    resolution_date: null,
    feedback: null,
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Hostel and assigned to Hostel Manager.",
        actor: "Aarav Sharma",
        timestamp: "2026-12-01T09:15:00.000Z",
      },
      {
        action: "Status changed: Pending → In Progress",
        status: "In Progress",
        note: "Plumbing & electrical technician scheduled for inspection.",
        actor: "Hostel Manager",
        timestamp: "2026-12-02T11:30:00.000Z",
      },
    ],
    comments: [
      {
        author: "Hostel Manager",
        role: "Staff",
        message: "Technician inspected the heating element; replacement coil ordered.",
        created_at: "2026-12-02T14:20:00.000Z",
      },
    ],
  },
  {
    complaint_id: "C002",
    student_name: "Priya Nair",
    student_id: "STU-2026-042",
    student_email: "priya.nair@campus.edu",
    category: "IT & Wi-Fi",
    location: "Central Library · 2nd Floor",
    description:
      "Campus Wi-Fi drops every 10 minutes in the quiet reading zone, preventing access to online journal portals.",
    priority: "High",
    status: "Escalated",
    assigned_to: "IT Support Desk",
    date_submitted: "2026-12-02",
    resolution_date: null,
    feedback: "Escalated to core network team for access point firmware replacement.",
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under IT & Wi-Fi and assigned to IT Support Desk.",
        actor: "Priya Nair",
        timestamp: "2026-12-02T10:00:00.000Z",
      },
      {
        action: "Status changed: Pending → Escalated",
        status: "Escalated",
        note: "Multiple APs dropping DHCP leases on 2nd floor.",
        actor: "IT Support Desk",
        timestamp: "2026-12-03T16:10:00.000Z",
      },
    ],
    comments: [],
  },
  {
    complaint_id: "C003",
    student_name: "Rohan Verma",
    student_id: "STU-2026-089",
    student_email: "rohan.v@campus.edu",
    category: "Transport",
    location: "Route 4 · Main Gate",
    description:
      "Morning shuttle bus arrived 25 minutes late three days in a row, causing students to miss the 8:30 AM lab.",
    priority: "Medium",
    status: "Pending",
    assigned_to: "Transport Manager",
    date_submitted: "2026-12-04",
    resolution_date: null,
    feedback: null,
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Transport and assigned to Transport Manager.",
        actor: "Rohan Verma",
        timestamp: "2026-12-04T08:50:00.000Z",
      },
    ],
    comments: [],
  },
  {
    complaint_id: "C004",
    student_name: "Meera Krishnan",
    student_id: "STU-2026-103",
    student_email: "meera.k@campus.edu",
    category: "Classroom",
    location: "Academic Block A · LH-102",
    description:
      "Overhead projector displays a heavy yellow tint and HDMI port is loose at the lectern.",
    priority: "Medium",
    status: "Resolved",
    assigned_to: "Technical Staff",
    date_submitted: "2026-11-28",
    resolution_date: "2026-11-30",
    feedback: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
    rating: 5,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Classroom and assigned to Technical Staff.",
        actor: "Meera Krishnan",
        timestamp: "2026-11-28T11:00:00.000Z",
      },
      {
        action: "Status changed: Pending → Resolved",
        status: "Resolved",
        note: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
        actor: "Technical Staff",
        timestamp: "2026-11-30T15:40:00.000Z",
      },
    ],
    comments: [
      {
        author: "Meera Krishnan",
        role: "Student",
        message: "Works great now, thank you for fixing it before Monday's seminar!",
        created_at: "2026-12-01T09:00:00.000Z",
      },
    ],
  },
  {
    complaint_id: "C005",
    student_name: "Kabir Patel",
    student_id: "STU-2026-067",
    student_email: "kabir.patel@campus.edu",
    category: "Canteen",
    location: "Main Food Court",
    description:
      "Drinking water dispenser near the north counter has low flow and filter indicator light is blinking red.",
    priority: "Low",
    status: "Resolved",
    assigned_to: "Canteen Manager",
    date_submitted: "2026-11-29",
    resolution_date: "2026-12-01",
    feedback: "RO cartridge replaced and dispenser sanitized.",
    rating: 4,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Canteen and assigned to Canteen Manager.",
        actor: "Kabir Patel",
        timestamp: "2026-11-29T13:15:00.000Z",
      },
      {
        action: "Status changed: Pending → Resolved",
        status: "Resolved",
        note: "RO cartridge replaced and dispenser sanitized.",
        actor: "Canteen Manager",
        timestamp: "2026-12-01T10:30:00.000Z",
      },
    ],
    comments: [],
  },
];

async function seed() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const Complaint = mongoose.model(
      "Complaint",
      new mongoose.Schema({}, { strict: false })
    );

    let inserted = 0;
    for (const item of sampleComplaints) {
      const exists = await Complaint.findOne({
        complaint_id: item.complaint_id,
      }).lean();
      if (!exists) {
        await Complaint.create(item);
        inserted += 1;
      }
    }

    console.log(
      `Seed complete: ${inserted} new complaint(s) inserted (${sampleComplaints.length - inserted} already existed).`
    );
  } catch (err) {
    console.error("Seed failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seed();
