import {
  CampusAsset,
  Complaint,
  NotificationLog,
  SparePart,
  SystemConfig,
} from "../../models";
import { nowIso } from "../complaintHelpers";
import { dispatchMultiChannelNotification } from "../../utils/notifications";
import { ConflictError, NotFoundError } from "../../utils/errors";

export async function consumeSparePart(params: {
  sku: string;
  quantity: number;
  ticketOrWorkOrderId: string;
  usedBy: string;
}) {
  const part = await SparePart.findOne({ sku: params.sku });
  if (!part) throw new NotFoundError(`Spare part SKU '${params.sku}' not found`);
  if (part.stockQty < params.quantity) {
    throw new ConflictError(
      `Insufficient stock for ${part.sku}: requested ${params.quantity}, available ${part.stockQty}`
    );
  }

  const cost = Math.round(part.unitCost * params.quantity * 100) / 100;
  part.stockQty -= params.quantity;
  part.usageLog.push({
    ticketOrWorkOrderId: params.ticketOrWorkOrderId,
    quantity: params.quantity,
    totalCost: cost,
    usedBy: params.usedBy,
    usedAt: nowIso(),
  });
  await part.save();

  // If linked to a Complaint ticket, increment ticket estimated_cost & linked asset repairCostTotal
  const ticket = await Complaint.findOne({ complaint_id: params.ticketOrWorkOrderId });
  if (ticket) {
    ticket.estimated_cost = (ticket.estimated_cost || 0) + cost;
    await ticket.save();
    if (ticket.asset_id) {
      await CampusAsset.updateOne(
        { assetCode: ticket.asset_id },
        { $inc: { repairCostTotal: cost } }
      );
    }
  }

  const reorderTriggered = part.stockQty <= part.reorderLevel;
  if (reorderTriggered) {
    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "SPARE_PART_REORDER_ALERT",
      ticketId: part.sku,
      subject: `[Inventory Reorder Alert] ${part.name} (${part.sku}) low stock`,
      message: `Stock for ${part.name} (${part.sku}) dropped to ${part.stockQty} (reorder threshold: ${part.reorderLevel}). Supplier: ${part.supplierName}.`,
      recipientEmail: "admin@campus.edu",
      recipientPhone: "",
      recipientRole: "Administrator",
    });
  }

  return { part: part.toObject(), cost, reorderTriggered };
}

export interface AssetLifecycleAnalysis {
  assetCode: string;
  name: string;
  category: string;
  zone: string;
  status: string;
  purchaseDate: string;
  purchaseCost: number;
  usefulLifeYears: number;
  salvageValue: number;
  ageYears: number;
  remainingLifeYears: number;
  annualDepreciation: number;
  accumulatedDepreciation: number;
  currentBookValue: number;
  cumulativeRepairCost: number;
  linkedIncidentCount: number;
  totalCostOfOwnership: number;
  repairToPurchaseRatioPct: number;
  recommendation: "Replace Immediately" | "Plan Replacement" | "Repair & Maintain";
  rationale: string;
}

export async function computeAssetLifecycleReport(): Promise<{
  generatedAt: string;
  totals: {
    assetCount: number;
    totalPurchaseValue: number;
    totalCurrentBookValue: number;
    totalRepairSpend: number;
    totalTco: number;
    replaceCount: number;
  };
  assets: AssetLifecycleAnalysis[];
}> {
  const [assets, complaints] = await Promise.all([
    CampusAsset.find({}).sort({ assetCode: 1 }).lean(),
    Complaint.find({ asset_id: { $ne: "" }, is_archived: { $ne: true } }, { asset_id: 1, estimated_cost: 1 }).lean(),
  ]);

  const nowMs = Date.now();
  const analyzed: AssetLifecycleAnalysis[] = assets.map((asset) => {
    const purchaseCost = Number(asset.purchaseCost) || 85_000;
    const usefulLifeYears = Math.max(1, Number(asset.usefulLifeYears) || 6);
    const salvageValue = Math.min(purchaseCost * 0.5, Number(asset.salvageValue) || Math.round(purchaseCost * 0.1));
    const purchaseDate = asset.purchaseDate || "2023-07-01";
    const parsedPurchase = Date.parse(purchaseDate);
    const ageYears = Number.isFinite(parsedPurchase)
      ? Math.max(0.1, Math.round(((nowMs - parsedPurchase) / (365.25 * 86_400_000)) * 100) / 100)
      : 2.5;
    const remainingLifeYears = Math.max(0, Math.round((usefulLifeYears - ageYears) * 100) / 100);

    // Straight-line or double-declining balance depreciation
    const depreciableBase = Math.max(0, purchaseCost - salvageValue);
    let accumulatedDepreciation = 0;
    let annualDepreciation = Math.round((depreciableBase / usefulLifeYears) * 100) / 100;

    if (asset.depreciationMethod === "declining_balance") {
      const rate = Math.min(0.5, 2 / usefulLifeYears);
      const book = Math.max(salvageValue, purchaseCost * Math.pow(1 - rate, Math.min(ageYears, usefulLifeYears)));
      accumulatedDepreciation = Math.round((purchaseCost - book) * 100) / 100;
      annualDepreciation = Math.round(book * rate * 100) / 100;
    } else {
      accumulatedDepreciation = Math.min(
        depreciableBase,
        Math.round(annualDepreciation * ageYears * 100) / 100
      );
    }

    const currentBookValue = Math.max(
      salvageValue,
      Math.round((purchaseCost - accumulatedDepreciation) * 100) / 100
    );

    const linkedTickets = complaints.filter((c) => c.asset_id === asset.assetCode);
    const linkedTicketCost = linkedTickets.reduce((s, c) => s + (Number(c.estimated_cost) || 0), 0);
    const cumulativeRepairCost = Math.max(Number(asset.repairCostTotal) || 0, linkedTicketCost);
    const totalCostOfOwnership = Math.round((purchaseCost + cumulativeRepairCost) * 100) / 100;
    const repairToPurchaseRatioPct = Math.round((cumulativeRepairCost / Math.max(1, purchaseCost)) * 100);

    let recommendation: AssetLifecycleAnalysis["recommendation"] = "Repair & Maintain";
    let rationale = `Repair spend (${repairToPurchaseRatioPct}% of purchase cost) and remaining life (${remainingLifeYears} yrs) favor continued preventive maintenance.`;

    if (
      repairToPurchaseRatioPct >= 60 ||
      (remainingLifeYears <= 0.5 && cumulativeRepairCost > salvageValue) ||
      (cumulativeRepairCost > currentBookValue && linkedTickets.length >= 3)
    ) {
      recommendation = "Replace Immediately";
      rationale = `Cumulative repair spend (${repairToPurchaseRatioPct}% of original cost, exceeding book value ${currentBookValue}) or end-of-life (${remainingLifeYears} yrs left) makes replacement more economical.`;
    } else if (repairToPurchaseRatioPct >= 40 || remainingLifeYears <= 1.5) {
      recommendation = "Plan Replacement";
      rationale = `Approaching replacement threshold (${repairToPurchaseRatioPct}% repair ratio, ${remainingLifeYears} yrs remaining life); budget capital renewal next cycle.`;
    }

    return {
      assetCode: asset.assetCode,
      name: asset.name,
      category: asset.category,
      zone: asset.zone,
      status: asset.status,
      purchaseDate,
      purchaseCost,
      usefulLifeYears,
      salvageValue,
      ageYears,
      remainingLifeYears,
      annualDepreciation,
      accumulatedDepreciation,
      currentBookValue,
      cumulativeRepairCost,
      linkedIncidentCount: linkedTickets.length,
      totalCostOfOwnership,
      repairToPurchaseRatioPct,
      recommendation,
      rationale,
    };
  });

  return {
    generatedAt: nowIso(),
    totals: {
      assetCount: analyzed.length,
      totalPurchaseValue: Math.round(analyzed.reduce((s, a) => s + a.purchaseCost, 0)),
      totalCurrentBookValue: Math.round(analyzed.reduce((s, a) => s + a.currentBookValue, 0)),
      totalRepairSpend: Math.round(analyzed.reduce((s, a) => s + a.cumulativeRepairCost, 0)),
      totalTco: Math.round(analyzed.reduce((s, a) => s + a.totalCostOfOwnership, 0)),
      replaceCount: analyzed.filter((a) => a.recommendation === "Replace Immediately").length,
    },
    assets: analyzed,
  };
}
