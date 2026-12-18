import { Complaint, IncidentCluster, type IComplaint, type IIncidentCluster } from "../../models";
import { nowIso } from "../complaintHelpers";
import { computeLocalEmbedding, cosineSimilarity, tokenizeForRag } from "../rag/embeddings";
import { broadcastEvent } from "../../utils/notifications";

export interface ClusterCandidate {
  complaint_id: string;
  category: string;
  campus_zone?: string;
  location?: string;
  description: string;
  status: string;
  priority?: string;
  priority_score?: number;
  upvote_count?: number;
  date_submitted?: string;
  is_confidential?: boolean;
  is_archived?: boolean;
}

export interface ComputedIncidentCluster {
  cluster_id: string;
  title: string;
  category: string;
  campus_zone: string;
  master_ticket_id: string;
  member_ticket_ids: string[];
  centroid_embedding: number[];
  avg_similarity: number;
  status: "Open" | "In Progress" | "Escalated" | "Resolved";
  ticketCount: number;
}

function jaccardTokens(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function averageVectors(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const sum: number[] = Array.from({ length: dim }, () => 0);
  for (const v of vectors) {
    for (let i = 0; i < dim; i += 1) {
      sum[i] += v[i] || 0;
    }
  }
  let normSq = 0;
  for (let i = 0; i < dim; i += 1) {
    sum[i] /= vectors.length;
    normSq += sum[i] * sum[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return sum.map((val) => Number((val / norm).toFixed(6)));
}

function buildClusterTitle(master: ClusterCandidate, count: number): string {
  const shortDesc = String(master.description || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
  const zone = master.campus_zone || master.location || "Campus";
  return `${master.category} Incident (${zone} · ${count} tickets): ${shortDesc}`;
}

function pickClusterStatus(members: ClusterCandidate[]): "Open" | "In Progress" | "Escalated" | "Resolved" {
  if (members.some((m) => m.status === "Escalated")) return "Escalated";
  if (members.every((m) => m.status === "Resolved")) return "Resolved";
  if (members.some((m) => m.status === "In Progress")) return "In Progress";
  return "Open";
}

export function computeIncidentClusters(
  complaints: ClusterCandidate[],
  options: {
    similarityThreshold?: number;
    minClusterSize?: number;
    includeResolved?: boolean;
  } = {}
): ComputedIncidentCluster[] {
  const threshold = Math.max(0.25, Math.min(0.95, options.similarityThreshold ?? 0.48));
  const minClusterSize = Math.max(2, options.minClusterSize ?? 2);

  const eligible = complaints.filter(
    (c) =>
      !c.is_confidential &&
      !c.is_archived &&
      (options.includeResolved || c.status !== "Resolved")
  );

  const enriched = eligible.map((c) => {
    const text = `${c.category} ${c.campus_zone || ""} ${c.location || ""} ${c.description}`;
    return {
      complaint: c,
      embedding: computeLocalEmbedding(text),
      tokens: tokenizeForRag(text),
    };
  });

  interface WorkingGroup {
    members: typeof enriched;
    centroid: number[];
    similarities: number[];
  }

  const groups: WorkingGroup[] = [];

  for (const item of enriched) {
    let bestGroup: WorkingGroup | null = null;
    let bestSim = 0;

    for (const group of groups) {
      const lead = group.members[0];
      if (lead.complaint.category !== item.complaint.category) continue;

      const vecSim = cosineSimilarity(item.embedding, group.centroid);
      const lexSim = jaccardTokens(item.tokens, lead.tokens);
      const sameZoneBonus =
        lead.complaint.campus_zone &&
        item.complaint.campus_zone &&
        lead.complaint.campus_zone.toLowerCase() === item.complaint.campus_zone.toLowerCase()
          ? 0.1
          : 0;
      const combined = Math.min(1, vecSim * 0.65 + lexSim * 0.35 + sameZoneBonus);

      if (combined >= threshold && combined > bestSim) {
        bestSim = combined;
        bestGroup = group;
      }
    }

    if (bestGroup) {
      bestGroup.members.push(item);
      bestGroup.similarities.push(bestSim);
      bestGroup.centroid = averageVectors(bestGroup.members.map((m) => m.embedding));
    } else {
      groups.push({
        members: [item],
        centroid: item.embedding,
        similarities: [],
      });
    }
  }

  const validGroups = groups
    .filter((g) => g.members.length >= minClusterSize)
    .toSorted((a, b) => b.members.length - a.members.length);

  return validGroups.map((group, idx) => {
    // Master ticket = highest priority_score, then highest upvote_count, then earliest ticket ID
    const ordered = group.members
      .map((m) => m.complaint)
      .toSorted((a, b) => {
        const scoreDiff = (b.priority_score || 0) - (a.priority_score || 0);
        if (scoreDiff !== 0) return scoreDiff;
        const upDiff = (b.upvote_count || 0) - (a.upvote_count || 0);
        if (upDiff !== 0) return upDiff;
        return String(a.complaint_id).localeCompare(String(b.complaint_id));
      });

    const master = ordered[0];
    const avgSim =
      group.similarities.length > 0
        ? group.similarities.reduce((acc, s) => acc + s, 0) / group.similarities.length
        : 1;

    return {
      cluster_id: `INC-${String(idx + 1).padStart(3, "0")}`,
      title: buildClusterTitle(master, ordered.length),
      category: master.category,
      campus_zone: master.campus_zone || master.location || "Main Campus",
      master_ticket_id: master.complaint_id,
      member_ticket_ids: ordered.map((m) => m.complaint_id),
      centroid_embedding: group.centroid,
      avg_similarity: Number(avgSim.toFixed(3)),
      status: pickClusterStatus(ordered),
      ticketCount: ordered.length,
    };
  });
}

export async function runAndPersistIncidentClustering(options: {
  similarityThreshold?: number;
  minClusterSize?: number;
  includeResolved?: boolean;
  actor?: string;
}): Promise<IIncidentCluster[]> {
  const allComplaints = (await Complaint.find({
    is_archived: { $ne: true },
    is_confidential: { $ne: true },
  }).lean()) as IComplaint[];

  const computed = computeIncidentClusters(allComplaints, options);

  // Clear previous cluster assignments before writing fresh clusters
  await Complaint.updateMany(
    { cluster_id: { $ne: "" } },
    { $set: { cluster_id: "", is_master_ticket: false } }
  );
  await IncidentCluster.deleteMany({});

  const persisted: IIncidentCluster[] = [];
  for (const c of computed) {
    const doc = await IncidentCluster.create({
      cluster_id: c.cluster_id,
      title: c.title,
      category: c.category,
      campus_zone: c.campus_zone,
      master_ticket_id: c.master_ticket_id,
      member_ticket_ids: c.member_ticket_ids,
      centroid_embedding: c.centroid_embedding,
      avg_similarity: c.avg_similarity,
      status: c.status,
      resolution_note: "",
      created_by: options.actor || "Triage Clustering Engine",
    });

    await Complaint.updateMany(
      { complaint_id: { $in: c.member_ticket_ids } },
      { $set: { cluster_id: c.cluster_id, is_master_ticket: false } }
    );
    await Complaint.updateOne(
      { complaint_id: c.master_ticket_id },
      { $set: { is_master_ticket: true } }
    );

    persisted.push(doc.toObject());
  }

  return persisted;
}

export async function propagateClusterStatus(params: {
  clusterId: string;
  status: "Pending" | "In Progress" | "Escalated" | "Resolved";
  feedback?: string;
  actor: string;
}): Promise<{
  cluster: IIncidentCluster;
  updatedCount: number;
  memberTicketIds: string[];
} | null> {
  const cluster = await IncidentCluster.findOne({ cluster_id: params.clusterId });
  if (!cluster) return null;

  const today = new Date().toISOString().split("T")[0];
  const timestamp = nowIso();
  const note =
    params.feedback?.trim() ||
    `Bulk status propagated from Incident Cluster ${cluster.cluster_id} (Master ${cluster.master_ticket_id}) -> ${params.status}.`;

  const members = await Complaint.find({ complaint_id: { $in: cluster.member_ticket_ids } });
  for (const ticket of members) {
    ticket.status = params.status;
    if (params.status === "Resolved") {
      ticket.resolution_date = today;
      ticket.is_overdue = false;
      if (params.feedback?.trim()) {
        ticket.feedback = params.feedback.trim();
      }
    } else if (ticket.resolution_date) {
      ticket.resolution_date = null;
    }
    ticket.history.push({
      action: `Cluster Bulk Propagation (${cluster.cluster_id})`,
      status: params.status,
      note,
      actor: params.actor,
      timestamp,
    });
    await ticket.save();
  }

  cluster.status = params.status === "Pending" ? "Open" : params.status;
  if (params.feedback?.trim()) {
    cluster.resolution_note = params.feedback.trim();
  }
  await cluster.save();

  broadcastEvent("cluster_propagated", {
    cluster_id: cluster.cluster_id,
    master_ticket_id: cluster.master_ticket_id,
    status: params.status,
    updatedCount: members.length,
  });

  return {
    cluster: cluster.toObject(),
    updatedCount: members.length,
    memberTicketIds: cluster.member_ticket_ids,
  };
}
