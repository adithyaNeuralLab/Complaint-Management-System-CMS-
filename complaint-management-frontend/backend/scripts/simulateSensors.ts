import { DEMO_IOT_DEVICE_API_KEY } from "../services/iot/iotSeed";
import { logger } from "../utils/logger";

const BASE_URL =
  process.argv.find((a) => a.startsWith("--url="))?.split("=")[1] ||
  process.env.CMS_API_URL ||
  "http://127.0.0.1:5000";

const ROUNDS = Number(
  process.argv.find((a) => a.startsWith("--rounds="))?.split("=")[1] || 3
);
const INJECT_ANOMALY =
  (process.argv.find((a) => a.startsWith("--inject-anomaly="))?.split("=")[1] || "true") === "true";

const SIMULATED_SENSORS = [
  { deviceId: "SENS-WTR-B01", normal: () => 55 + Math.random() * 25, anomaly: () => 9 },
  { deviceId: "SENS-LEAK-B02", normal: () => 0, anomaly: () => 1 },
  { deviceId: "SENS-PWR-A01", normal: () => 40 + Math.random() * 8, anomaly: () => 118 },
  { deviceId: "SENS-TMP-SRV01", normal: () => 21 + Math.random() * 3, anomaly: () => 34.8 },
  { deviceId: "SENS-AQI-LIB01", normal: () => 45 + Math.random() * 25, anomaly: () => 182 },
  { deviceId: "SENS-WIFI-LIB02", normal: () => 95 + Math.random() * 5, anomaly: () => 48 },
  { deviceId: "SENS-DOOR-GATE1", normal: () => 0, anomaly: () => 1 },
];

async function runSimulator(): Promise<void> {
  const apiKey = process.env.IOT_SIMULATOR_API_KEY || DEMO_IOT_DEVICE_API_KEY;
  logger.info(
    { baseUrl: BASE_URL, rounds: ROUNDS, injectAnomaly: INJECT_ANOMALY },
    "Starting Campus CMS IoT Sensor Simulator"
  );

  for (let round = 1; round <= ROUNDS; round += 1) {
    const isAnomalyRound = INJECT_ANOMALY && round === ROUNDS;
    for (const s of SIMULATED_SENSORS) {
      const value = Number((isAnomalyRound ? s.anomaly() : s.normal()).toFixed(2));
      const resp = await fetch(`${BASE_URL}/api/iot/ingest/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Api-Key": apiKey,
        },
        body: JSON.stringify({
          deviceId: s.deviceId,
          value,
          meta: { simulated: true, round },
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { triggeredRules?: unknown[] };
      logger.info(
        {
          round,
          deviceId: s.deviceId,
          value,
          status: resp.status,
          triggeredRules: data.triggeredRules || [],
        },
        "Simulated IoT telemetry reading"
      );
    }
  }
}

if (require.main === module) {
  runSimulator().catch((err) => {
    logger.error({ err }, "Sensor simulator failed");
    process.exitCode = 1;
  });
}
