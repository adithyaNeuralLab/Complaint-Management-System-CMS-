import crypto from "crypto";
import {
  CampusAsset,
  PreventiveWorkOrder,
  type IPreventiveWorkOrder,
} from "../../models";
import { nowIso, todayDate } from "../complaintHelpers";
import { ConflictError, NotFoundError } from "../../utils/errors";
import { consumeSparePart } from "./sparePartsAndLifecycleService";

export const PM_CHECKLIST_TEMPLATES: Record<string, { name: string; items: string[] }> = {
  "IT & Wi-Fi": {
    name: "Network Switch & AP Preventive Checklist",
    items: [
      "Verify firmware patch level & controller sync",
      "Check PoE voltage and thermal vents for dust buildup",
      "Run packet-loss & RF channel interference test",
      "Inspect rack cabling and UPS battery health",
    ],
  },
  Hostel: {
    name: "Hostel Utility & Plumbing Checklist",
    items: [
      "Inspect geyser heating element, thermostat & MCB breaker",
      "Check pressure relief valve and corridor water lines for leaks",
      "Test exhaust fan bearings and wiring insulation",
      "Verify overhead tank float sensor calibration",
    ],
  },
  Classroom: {
    name: "AV, Projector & HVAC Preventive Checklist",
    items: [
      "Clean projector air filter and verify lamp hours",
      "Test HDMI/VGA wall plate and audio amplifier output",
      "Inspect AC condensate drain and thermostat calibration",
      "Verify surge protector and classroom lighting breakers",
    ],
  },
  default: {
    name: "Standard Campus Facility Preventive Checklist",
    items: [
      "Visual safety and structural integrity inspection",
      "Clean filters, terminals, and moving assemblies",
      "Verify operational readings within manufacturer limits",
      "Update maintenance tag and log warranty status",
    ],
  },
};

export function getChecklistTemplateForCategory(category: string) {
  return PM_CHECKLIST_TEMPLATES[category] || PM_CHECKLIST_TEMPLATES.default;
}

export async function generateDuePreventiveWorkOrders(now = new Date()): Promise<{
  createdCount: number;
  workOrders: IPreventiveWorkOrder[];
}> {
  const assets = await CampusAsset.find({ status: { $ne: "Retired" } }).lean();
  const created: IPreventiveWorkOrder[] = [];
  const horizonMs = now.getTime() + 30 * 86_400_000;

  for (const asset of assets) {
    const existingOpen = await PreventiveWorkOrder.findOne({
      assetCode: asset.assetCode,
      status: { $in: ["Scheduled", "In Progress", "Overdue"] },
    }).lean();
    if (existingOpen) continue;

    let triggerType: IPreventiveWorkOrder["triggerType"] | null = null;
    let dueDate = "";

    const nextServiceMs = asset.nextServiceAt ? Date.parse(asset.nextServiceAt) : Number.NaN;
    const warrantyMs = asset.warrantyUntil ? Date.parse(asset.warrantyUntil) : Number.NaN;

    if (Number.isFinite(nextServiceMs) && nextServiceMs <= horizonMs) {
      triggerType = "service_interval";
      dueDate = asset.nextServiceAt.slice(0, 10);
    } else if (asset.lastMaintainedAt && (asset.serviceIntervalDays || 90) > 0) {
      const computedNextMs =
        Date.parse(asset.lastMaintainedAt) + (asset.serviceIntervalDays || 90) * 86_400_000;
      if (Number.isFinite(computedNextMs) && computedNextMs <= horizonMs) {
        triggerType = "service_interval";
        dueDate = new Date(computedNextMs).toISOString().slice(0, 10);
      }
    }

    if (!triggerType && Number.isFinite(warrantyMs) && warrantyMs <= horizonMs) {
      triggerType = "warranty_expiry";
      dueDate = asset.warrantyUntil.slice(0, 10);
    }

    if (!triggerType && asset.status === "Needs Service") {
      triggerType = "service_interval";
      dueDate = todayDate();
    }

    if (!triggerType) continue;

    const template = getChecklistTemplateForCategory(asset.category);
    const workOrderId = `PM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const isOverdue = Date.parse(dueDate) < now.getTime();

    const doc = await PreventiveWorkOrder.create({
      workOrderId,
      assetCode: asset.assetCode,
      assetName: asset.name,
      triggerType,
      title:
        triggerType === "warranty_expiry"
          ? `Pre-Warranty Expiry Audit: ${asset.name} (${asset.assetCode})`
          : `Scheduled Preventive Service: ${asset.name} (${asset.assetCode})`,
      dueDate,
      status: isOverdue ? "Overdue" : "Scheduled",
      assignedTechnician:
        asset.category === "IT & Wi-Fi" ? "Suresh Babu (IT Support Desk)" : "Vikram Menon (Hostel Manager)",
      assignedEmail: asset.category === "IT & Wi-Fi" ? "itcoord@campus.edu" : "coord@campus.edu",
      checklistTemplateName: template.name,
      checklist: template.items.map((item) => ({ item, done: false, note: "" })),
      partsUsed: [],
      totalPartsCost: 0,
    });
    created.push(doc.toObject());
  }

  return { createdCount: created.length, workOrders: created };
}

export async function completePreventiveWorkOrder(params: {
  workOrderId: string;
  photoUrl: string;
  signedBy: string;
  signatureText: string;
  checklist?: Array<{ item: string; done: boolean; note?: string }>;
  partsUsed?: Array<{ sku: string; quantity: number }>;
}) {
  const wo = await PreventiveWorkOrder.findOne({ workOrderId: params.workOrderId });
  if (!wo) throw new NotFoundError(`Work order ${params.workOrderId} not found`);
  if (wo.status === "Completed") {
    throw new ConflictError(`Work order ${params.workOrderId} is already completed`);
  }

  const completedAt = nowIso();
  const signatureHash = crypto
    .createHash("sha256")
    .update(`${wo.workOrderId}:${params.signedBy}:${params.signatureText}:${completedAt}`)
    .digest("hex");

  if (params.checklist?.length) {
    wo.checklist = params.checklist;
  } else {
    wo.checklist = wo.checklist.map((c) => ({ ...c, done: true }));
  }

  let totalPartsCost = wo.totalPartsCost || 0;
  for (const partReq of params.partsUsed || []) {
    const consumed = await consumeSparePart({
      sku: partReq.sku,
      quantity: partReq.quantity,
      ticketOrWorkOrderId: wo.workOrderId,
      usedBy: params.signedBy,
    });
    wo.partsUsed.push({
      sku: consumed.part.sku,
      name: consumed.part.name,
      quantity: partReq.quantity,
      unitCost: consumed.part.unitCost,
      totalCost: consumed.cost,
    });
    totalPartsCost += consumed.cost;
  }

  wo.totalPartsCost = totalPartsCost;
  wo.status = "Completed";
  wo.completionProof = {
    photoUrl: params.photoUrl,
    signatureHash,
    signedBy: params.signedBy,
    completedAt,
  };
  await wo.save();

  // Update asset maintenance schedule & cumulative repair/service cost
  const asset = await CampusAsset.findOne({ assetCode: wo.assetCode });
  if (asset) {
    const intervalDays = asset.serviceIntervalDays || 90;
    asset.lastMaintainedAt = todayDate();
    asset.nextServiceAt = new Date(Date.now() + intervalDays * 86_400_000).toISOString().slice(0, 10);
    asset.repairCostTotal = (asset.repairCostTotal || 0) + totalPartsCost;
    asset.status = "Operational";
    await asset.save();
  }

  return wo.toObject();
}
