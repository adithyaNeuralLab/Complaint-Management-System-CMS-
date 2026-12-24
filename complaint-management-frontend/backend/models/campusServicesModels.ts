import mongoose, { type HydratedDocument, type Model } from "mongoose";

// ===============================
// 1. HOSTEL MODULE MODELS
// ===============================

export interface IHostelRoom {
  roomCode: string;
  block: string;
  floor: number;
  capacity: number;
  occupiedCount: number;
  occupants: Array<{ studentId: string; name: string; email: string }>;
  status: "Available" | "Occupied" | "Maintenance";
  wardenName: string;
  wardenEmail: string;
  amenities: string[];
  linkedComplaintIds: string[];
}

export interface IHostelRoomChangeRequest {
  requestId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  currentRoom: string;
  requestedRoom: string;
  reason: string;
  status: "Pending" | "Approved" | "Rejected";
  reviewedBy?: string;
  reviewNote?: string;
  reviewedAt?: string | null;
}

export interface IHostelVisitorLog {
  visitId: string;
  block: string;
  roomCode: string;
  studentName: string;
  visitorName: string;
  relation: string;
  idProofType: string;
  visitorPhone?: string;
  checkInAt: string;
  checkOutAt?: string | null;
  loggedBy: string;
}

export interface IHostelLeavePass {
  passId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  block: string;
  roomCode: string;
  passType: "Night-Out" | "Home Leave" | "Medical";
  fromDate: string;
  toDate: string;
  destination: string;
  reason: string;
  parentEmail: string;
  parentPhone: string;
  status: "Pending" | "Approved" | "Rejected" | "Returned";
  parentNotifiedAt?: string | null;
  reviewedBy?: string;
  reviewNote?: string;
}

// ===============================
// 2. MESS / CANTEEN MODULE MODELS
// ===============================

export type DayOfWeek = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export type MealType = "Breakfast" | "Lunch" | "Snacks" | "Dinner";

export interface IMessMenuItem {
  menuKey: string;
  vendorName: string;
  dayOfWeek: DayOfWeek;
  mealType: MealType;
  items: string[];
  caloriesEstimate: number;
  updatedBy: string;
}

export interface IMessMealRating {
  ratingId: string;
  vendorName: string;
  date: string;
  mealType: MealType;
  tasteRating: number;
  hygieneRating: number;
  portionRating: number;
  comment: string;
  ratedByEmail: string;
  ratedByName: string;
}

export interface IMessHygieneCheckItem {
  item: string;
  passed: boolean;
  note?: string;
}

export interface IMessHygieneInspection {
  inspectionId: string;
  vendorName: string;
  inspectedBy: string;
  inspectedAt: string;
  checklistItems: IMessHygieneCheckItem[];
  scorePct: number;
  status: "Pass" | "Conditional" | "Fail";
  correctiveAction: string;
}

// ===============================
// 3. TRANSPORT MODULE MODEL
// ===============================

export interface IBusDelayReport {
  reportId: string;
  delayMinutes: number;
  stopName: string;
  note: string;
  reportedBy: string;
  reportedAt: string;
}

export interface IBusRoute {
  routeCode: string;
  name: string;
  vehicleNumber: string;
  driverName: string;
  driverPhone: string;
  stops: string[];
  scheduleSummary: string;
  status: "On Time" | "Delayed" | "Suspended";
  currentDelayMinutes: number;
  lastReportedAt?: string | null;
  delayReports: IBusDelayReport[];
  linkedComplaintIds: string[];
}

// ===============================
// 4. LOST & FOUND MODULE MODEL
// ===============================

export interface ILostFoundItem {
  itemId: string;
  type: "Lost" | "Found";
  title: string;
  description: string;
  category: string;
  location: string;
  photoUrl: string;
  visualTags: string[];
  colorTags: string[];
  reportedBy: string;
  reporterEmail: string;
  status: "Open" | "Claim Pending" | "Verified & Returned" | "Expired";
  expiresAt: string;
  claimantName?: string;
  claimantEmail?: string;
  claimProof?: string;
  claimSubmittedAt?: string | null;
  claimVerifiedBy?: string;
  claimVerifiedAt?: string | null;
}

// ===============================
// 5. ANTI-RAGGING / ICC / SC-ST STATUTORY CELL MODEL
// ===============================

export type StatutoryCellType = "Anti-Ragging" | "ICC" | "SC-ST";

export interface IStatutoryEvidenceItem {
  evidenceId: string;
  title: string;
  fileUrl: string;
  mimeType: string;
  sha256: string;
  encryptedNote: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface IStatutoryCase {
  caseId: string;
  cellType: StatutoryCellType;
  complainantUserId: string;
  complainantName: string;
  complainantEmail: string;
  isConfidential: boolean;
  encryptedSummary: string;
  respondentDescription: string;
  incidentDate: string;
  location: string;
  status: "Filed" | "Preliminary Inquiry" | "Hearing Scheduled" | "Action Taken" | "Closed";
  mandatoryDeadlines: {
    preliminaryInquiryDueAt: string;
    inquiryReportDueAt: string;
    finalActionDueAt: string;
  };
  assignedCommitteeMember: string;
  hearingNotes: Array<{
    noteId: string;
    author: string;
    note: string;
    createdAt: string;
  }>;
  evidenceVault: IStatutoryEvidenceItem[];
  actionTakenSummary: string;
  closedAt?: string | null;
}

export type HostelRoomDocument = HydratedDocument<IHostelRoom>;
export type HostelRoomChangeRequestDocument = HydratedDocument<IHostelRoomChangeRequest>;
export type HostelVisitorLogDocument = HydratedDocument<IHostelVisitorLog>;
export type HostelLeavePassDocument = HydratedDocument<IHostelLeavePass>;
export type MessMenuItemDocument = HydratedDocument<IMessMenuItem>;
export type MessMealRatingDocument = HydratedDocument<IMessMealRating>;
export type MessHygieneInspectionDocument = HydratedDocument<IMessHygieneInspection>;
export type BusRouteDocument = HydratedDocument<IBusRoute>;
export type LostFoundItemDocument = HydratedDocument<ILostFoundItem>;
export type StatutoryCaseDocument = HydratedDocument<IStatutoryCase>;

const hostelRoomSchema = new mongoose.Schema<IHostelRoom>(
  {
    roomCode: { type: String, required: true, unique: true, trim: true, index: true },
    block: { type: String, required: true, trim: true, index: true },
    floor: { type: Number, default: 1 },
    capacity: { type: Number, default: 2 },
    occupiedCount: { type: Number, default: 0 },
    occupants: {
      type: [{ studentId: String, name: String, email: String }],
      default: [],
    },
    status: {
      type: String,
      enum: ["Available", "Occupied", "Maintenance"],
      default: "Available",
    },
    wardenName: { type: String, default: "Hostel Warden" },
    wardenEmail: { type: String, default: "warden@campus.edu" },
    amenities: { type: [String], default: [] },
    linkedComplaintIds: { type: [String], default: [] },
  },
  { timestamps: true }
);

const hostelRoomChangeRequestSchema = new mongoose.Schema<IHostelRoomChangeRequest>(
  {
    requestId: { type: String, required: true, unique: true, index: true },
    studentId: { type: String, default: "" },
    studentName: { type: String, required: true },
    studentEmail: { type: String, required: true, index: true },
    currentRoom: { type: String, required: true },
    requestedRoom: { type: String, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: ["Pending", "Approved", "Rejected"], default: "Pending" },
    reviewedBy: { type: String, default: "" },
    reviewNote: { type: String, default: "" },
    reviewedAt: { type: String, default: null },
  },
  { timestamps: true }
);

const hostelVisitorLogSchema = new mongoose.Schema<IHostelVisitorLog>(
  {
    visitId: { type: String, required: true, unique: true, index: true },
    block: { type: String, required: true },
    roomCode: { type: String, required: true },
    studentName: { type: String, required: true },
    visitorName: { type: String, required: true },
    relation: { type: String, required: true },
    idProofType: { type: String, default: "Aadhaar / Campus Pass" },
    visitorPhone: { type: String, default: "" },
    checkInAt: { type: String, required: true },
    checkOutAt: { type: String, default: null },
    loggedBy: { type: String, required: true },
  },
  { timestamps: true }
);

const hostelLeavePassSchema = new mongoose.Schema<IHostelLeavePass>(
  {
    passId: { type: String, required: true, unique: true, index: true },
    studentId: { type: String, default: "" },
    studentName: { type: String, required: true },
    studentEmail: { type: String, required: true, index: true },
    block: { type: String, required: true },
    roomCode: { type: String, required: true },
    passType: { type: String, enum: ["Night-Out", "Home Leave", "Medical"], default: "Night-Out" },
    fromDate: { type: String, required: true },
    toDate: { type: String, required: true },
    destination: { type: String, required: true },
    reason: { type: String, required: true },
    parentEmail: { type: String, required: true },
    parentPhone: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Returned"],
      default: "Pending",
    },
    parentNotifiedAt: { type: String, default: null },
    reviewedBy: { type: String, default: "" },
    reviewNote: { type: String, default: "" },
  },
  { timestamps: true }
);

const messMenuItemSchema = new mongoose.Schema<IMessMenuItem>(
  {
    menuKey: { type: String, required: true, unique: true, index: true },
    vendorName: { type: String, required: true, index: true },
    dayOfWeek: {
      type: String,
      enum: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      required: true,
    },
    mealType: {
      type: String,
      enum: ["Breakfast", "Lunch", "Snacks", "Dinner"],
      required: true,
    },
    items: { type: [String], default: [] },
    caloriesEstimate: { type: Number, default: 650 },
    updatedBy: { type: String, default: "Mess Committee" },
  },
  { timestamps: true }
);

const messMealRatingSchema = new mongoose.Schema<IMessMealRating>(
  {
    ratingId: { type: String, required: true, unique: true, index: true },
    vendorName: { type: String, required: true, index: true },
    date: { type: String, required: true },
    mealType: {
      type: String,
      enum: ["Breakfast", "Lunch", "Snacks", "Dinner"],
      required: true,
    },
    tasteRating: { type: Number, min: 1, max: 5, required: true },
    hygieneRating: { type: Number, min: 1, max: 5, required: true },
    portionRating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, default: "" },
    ratedByEmail: { type: String, required: true },
    ratedByName: { type: String, required: true },
  },
  { timestamps: true }
);

const messHygieneInspectionSchema = new mongoose.Schema<IMessHygieneInspection>(
  {
    inspectionId: { type: String, required: true, unique: true, index: true },
    vendorName: { type: String, required: true, index: true },
    inspectedBy: { type: String, required: true },
    inspectedAt: { type: String, required: true },
    checklistItems: {
      type: [{ item: String, passed: Boolean, note: { type: String, default: "" } }],
      default: [],
    },
    scorePct: { type: Number, min: 0, max: 100, required: true },
    status: { type: String, enum: ["Pass", "Conditional", "Fail"], required: true },
    correctiveAction: { type: String, default: "" },
  },
  { timestamps: true }
);

const busRouteSchema = new mongoose.Schema<IBusRoute>(
  {
    routeCode: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    vehicleNumber: { type: String, required: true },
    driverName: { type: String, required: true },
    driverPhone: { type: String, default: "" },
    stops: { type: [String], default: [] },
    scheduleSummary: { type: String, default: "" },
    status: { type: String, enum: ["On Time", "Delayed", "Suspended"], default: "On Time" },
    currentDelayMinutes: { type: Number, default: 0 },
    lastReportedAt: { type: String, default: null },
    delayReports: {
      type: [
        {
          reportId: String,
          delayMinutes: Number,
          stopName: String,
          note: String,
          reportedBy: String,
          reportedAt: String,
        },
      ],
      default: [],
    },
    linkedComplaintIds: { type: [String], default: [] },
  },
  { timestamps: true }
);

const lostFoundItemSchema = new mongoose.Schema<ILostFoundItem>(
  {
    itemId: { type: String, required: true, unique: true, index: true },
    type: { type: String, enum: ["Lost", "Found"], required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    location: { type: String, required: true, trim: true },
    photoUrl: { type: String, default: "" },
    visualTags: { type: [String], default: [] },
    colorTags: { type: [String], default: [] },
    reportedBy: { type: String, required: true },
    reporterEmail: { type: String, required: true },
    status: {
      type: String,
      enum: ["Open", "Claim Pending", "Verified & Returned", "Expired"],
      default: "Open",
      index: true,
    },
    expiresAt: { type: String, required: true, index: true },
    claimantName: { type: String, default: "" },
    claimantEmail: { type: String, default: "" },
    claimProof: { type: String, default: "" },
    claimSubmittedAt: { type: String, default: null },
    claimVerifiedBy: { type: String, default: "" },
    claimVerifiedAt: { type: String, default: null },
  },
  { timestamps: true }
);

const statutoryCaseSchema = new mongoose.Schema<IStatutoryCase>(
  {
    caseId: { type: String, required: true, unique: true, index: true },
    cellType: { type: String, enum: ["Anti-Ragging", "ICC", "SC-ST"], required: true, index: true },
    complainantUserId: { type: String, required: true, index: true },
    complainantName: { type: String, required: true },
    complainantEmail: { type: String, required: true },
    isConfidential: { type: Boolean, default: true },
    encryptedSummary: { type: String, required: true },
    respondentDescription: { type: String, default: "" },
    incidentDate: { type: String, required: true },
    location: { type: String, required: true },
    status: {
      type: String,
      enum: ["Filed", "Preliminary Inquiry", "Hearing Scheduled", "Action Taken", "Closed"],
      default: "Filed",
      index: true,
    },
    mandatoryDeadlines: {
      preliminaryInquiryDueAt: { type: String, required: true },
      inquiryReportDueAt: { type: String, required: true },
      finalActionDueAt: { type: String, required: true },
    },
    assignedCommitteeMember: { type: String, default: "Statutory Cell Chair" },
    hearingNotes: {
      type: [{ noteId: String, author: String, note: String, createdAt: String }],
      default: [],
    },
    evidenceVault: {
      type: [
        {
          evidenceId: String,
          title: String,
          fileUrl: String,
          mimeType: String,
          sha256: String,
          encryptedNote: String,
          uploadedBy: String,
          uploadedAt: String,
        },
      ],
      default: [],
    },
    actionTakenSummary: { type: String, default: "" },
    closedAt: { type: String, default: null },
  },
  { timestamps: true }
);

export const HostelRoom: Model<IHostelRoom> =
  (mongoose.models.HostelRoom as Model<IHostelRoom> | undefined) ||
  mongoose.model<IHostelRoom>("HostelRoom", hostelRoomSchema);

export const HostelRoomChangeRequest: Model<IHostelRoomChangeRequest> =
  (mongoose.models.HostelRoomChangeRequest as Model<IHostelRoomChangeRequest> | undefined) ||
  mongoose.model<IHostelRoomChangeRequest>(
    "HostelRoomChangeRequest",
    hostelRoomChangeRequestSchema
  );

export const HostelVisitorLog: Model<IHostelVisitorLog> =
  (mongoose.models.HostelVisitorLog as Model<IHostelVisitorLog> | undefined) ||
  mongoose.model<IHostelVisitorLog>("HostelVisitorLog", hostelVisitorLogSchema);

export const HostelLeavePass: Model<IHostelLeavePass> =
  (mongoose.models.HostelLeavePass as Model<IHostelLeavePass> | undefined) ||
  mongoose.model<IHostelLeavePass>("HostelLeavePass", hostelLeavePassSchema);

export const MessMenuItem: Model<IMessMenuItem> =
  (mongoose.models.MessMenuItem as Model<IMessMenuItem> | undefined) ||
  mongoose.model<IMessMenuItem>("MessMenuItem", messMenuItemSchema);

export const MessMealRating: Model<IMessMealRating> =
  (mongoose.models.MessMealRating as Model<IMessMealRating> | undefined) ||
  mongoose.model<IMessMealRating>("MessMealRating", messMealRatingSchema);

export const MessHygieneInspection: Model<IMessHygieneInspection> =
  (mongoose.models.MessHygieneInspection as Model<IMessHygieneInspection> | undefined) ||
  mongoose.model<IMessHygieneInspection>("MessHygieneInspection", messHygieneInspectionSchema);

export const BusRoute: Model<IBusRoute> =
  (mongoose.models.BusRoute as Model<IBusRoute> | undefined) ||
  mongoose.model<IBusRoute>("BusRoute", busRouteSchema);

export const LostFoundItem: Model<ILostFoundItem> =
  (mongoose.models.LostFoundItem as Model<ILostFoundItem> | undefined) ||
  mongoose.model<ILostFoundItem>("LostFoundItem", lostFoundItemSchema);

export const StatutoryCase: Model<IStatutoryCase> =
  (mongoose.models.StatutoryCase as Model<IStatutoryCase> | undefined) ||
  mongoose.model<IStatutoryCase>("StatutoryCase", statutoryCaseSchema);
