import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_COMPLAINTS,
  classifyLocally,
  computeLocalPredictions,
  computePriorityMatrix,
  escapeCsvCell,
  findLocalDuplicates,
  getNextComplaintId,
  getSlaStatusInfo,
  sortComplaintList,
} from "../src/constants/complaints.js";
import { TRANSLATIONS, createTranslator } from "../src/i18n/translations.js";

test("escapeCsvCell neutralizes spreadsheet formula injection prefixes", () => {
  assert.equal(escapeCsvCell("=CMD('calc')"), "'=CMD('calc')");
  assert.equal(escapeCsvCell("+1+1"), "'+1+1");
  assert.equal(escapeCsvCell("-2+3"), "'-2+3");
  assert.equal(escapeCsvCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(escapeCsvCell("Normal complaint text"), "Normal complaint text");
});

test("computePriorityMatrix and classifyLocally assign accurate scores and categories", () => {
  const high = computePriorityMatrix(5, 4, 4);
  assert.equal(high.priority_score, 80);
  assert.equal(high.priority, "High");

  const low = computePriorityMatrix(1, 2, 2);
  assert.equal(low.priority_score, 4);
  assert.equal(low.priority, "Low");

  const classified = classifyLocally("Hot water geyser leaking in Hostel Block B room");
  assert.equal(classified.suggestedCategory, "Hostel");
  assert.ok(classified.confidence >= 60);
});

test("findLocalDuplicates and computeLocalPredictions work on demo dataset", () => {
  const dups = findLocalDuplicates(
    "Hot water geyser has not been heating and bathroom exhaust fan rattling",
    DEMO_COMPLAINTS
  );
  assert.ok(dups.length >= 1);
  assert.equal(dups[0].complaint_id, "C001");

  const pred = computeLocalPredictions(DEMO_COMPLAINTS);
  assert.ok(pred.predictions.length >= 1);
  assert.ok(pred.zoneHotspots.length >= 1);
});

test("sortComplaintList sorts naturally and getNextComplaintId increments cleanly", () => {
  const unsorted = [
    { complaint_id: "C010", priority: "Low" },
    { complaint_id: "C002", priority: "High" },
    { complaint_id: "C001", priority: "Medium" },
  ];
  const sorted = sortComplaintList(unsorted, "complaint_id", "ascending");
  assert.deepEqual(
    sorted.map((x) => x.complaint_id),
    ["C001", "C002", "C010"]
  );
  assert.equal(getNextComplaintId(unsorted), "C011");

  const resolvedSla = getSlaStatusInfo({ status: "Resolved" });
  assert.equal(resolvedSla.overdue, false);
});

test("English and Kannada translation dictionaries have full key parity", () => {
  const tEn = createTranslator("en");
  const tKn = createTranslator("kn");

  for (const key of Object.keys(TRANSLATIONS.en.tabs)) {
    assert.ok(tEn(`tabs.${key}`), `Missing en tab ${key}`);
    assert.ok(tKn(`tabs.${key}`), `Missing kn tab ${key}`);
    assert.notEqual(tKn(`tabs.${key}`), `tabs.${key}`);
  }
  for (const role of Object.keys(TRANSLATIONS.en.roles)) {
    assert.ok(tKn(`roles.${role}`));
    assert.notEqual(tKn(`roles.${role}`), `roles.${role}`);
  }
});
