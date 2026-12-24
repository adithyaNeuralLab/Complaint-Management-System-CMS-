import {
  BusRoute,
  HostelRoom,
  LostFoundItem,
  MessMenuItem,
  StatutoryCase,
} from "../../models";
import { isStatutoryCommitteeViewer } from "./statutoryCellService";

export interface CrossModuleSearchHit {
  module: "Hostel" | "Mess" | "Transport" | "Lost & Found" | "Statutory Cell";
  id: string;
  title: string;
  subtitle: string;
  status: string;
}

export async function runCrossModuleSearch(
  rawQuery: string,
  viewer?: { sub?: string; email?: string; role?: string } | null
): Promise<{ query: string; total: number; results: CrossModuleSearchHit[] }> {
  const q = String(rawQuery || "").trim().slice(0, 100);
  if (!q) return { query: "", total: 0, results: [] };

  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(escaped, "i");

  const [rooms, menus, routes, lfItems] = await Promise.all([
    HostelRoom.find({ $or: [{ roomCode: rx }, { block: rx }, { amenities: rx }] })
      .limit(8)
      .lean(),
    MessMenuItem.find({ $or: [{ vendorName: rx }, { items: rx }, { dayOfWeek: rx }] })
      .limit(8)
      .lean(),
    BusRoute.find({ $or: [{ routeCode: rx }, { name: rx }, { vehicleNumber: rx }, { stops: rx }] })
      .limit(8)
      .lean(),
    LostFoundItem.find({
      $or: [{ itemId: rx }, { title: rx }, { description: rx }, { location: rx }, { category: rx }],
    })
      .limit(8)
      .lean(),
  ]);

  const results: CrossModuleSearchHit[] = [];

  for (const r of rooms) {
    results.push({
      module: "Hostel",
      id: r.roomCode,
      title: `${r.block} · Room ${r.roomCode}`,
      subtitle: `Occupancy ${r.occupiedCount}/${r.capacity} · Warden: ${r.wardenName}`,
      status: r.status,
    });
  }

  for (const m of menus) {
    results.push({
      module: "Mess",
      id: m.menuKey,
      title: `${m.vendorName} (${m.dayOfWeek} ${m.mealType})`,
      subtitle: m.items.join(", "),
      status: `${m.caloriesEstimate} kcal`,
    });
  }

  for (const b of routes) {
    results.push({
      module: "Transport",
      id: b.routeCode,
      title: `${b.routeCode} · ${b.name}`,
      subtitle: `${b.vehicleNumber} · Stops: ${b.stops.slice(0, 3).join(" → ")}`,
      status: b.currentDelayMinutes > 0 ? `Delayed ${b.currentDelayMinutes}m` : b.status,
    });
  }

  for (const lf of lfItems) {
    results.push({
      module: "Lost & Found",
      id: lf.itemId,
      title: `[${lf.type}] ${lf.title}`,
      subtitle: `${lf.category} · ${lf.location}`,
      status: lf.status,
    });
  }

  // Strictly isolated: only Statutory Committee / Super Admin can search confidential cell cases
  if (isStatutoryCommitteeViewer(viewer?.role)) {
    const cases = await StatutoryCase.find({
      $or: [{ caseId: rx }, { cellType: rx }, { location: rx }, { status: rx }],
    })
      .limit(6)
      .lean();
    for (const sc of cases) {
      results.push({
        module: "Statutory Cell",
        id: sc.caseId,
        title: `${sc.cellType} Case ${sc.caseId}`,
        subtitle: `Location: ${sc.location} · Due: ${sc.mandatoryDeadlines.finalActionDueAt.slice(0, 10)}`,
        status: sc.status,
      });
    }
  }

  return { query: q, total: results.length, results };
}
