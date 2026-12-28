import fs from "fs";
import path from "path";
import zlib from "zlib";

const distAssetsDir = path.resolve(process.cwd(), "dist", "assets");
if (!fs.existsSync(distAssetsDir)) {
  process.stderr.write("dist/assets not found. Run `npm run build` first.\n");
  process.exit(1);
}

const files = fs
  .readdirSync(distAssetsDir)
  .filter((f) => f.endsWith(".js") || f.endsWith(".css"))
  .map((name) => {
    const full = path.join(distAssetsDir, name);
    const raw = fs.readFileSync(full);
    const gzip = zlib.gzipSync(raw);
    return {
      name,
      rawKb: Number((raw.length / 1024).toFixed(2)),
      gzipKb: Number((gzip.length / 1024).toFixed(2)),
    };
  })
  .sort((a, b) => b.gzipKb - a.gzipKb);

const totalRawKb = Number(files.reduce((acc, f) => acc + f.rawKb, 0).toFixed(2));
const totalGzipKb = Number(files.reduce((acc, f) => acc + f.gzipKb, 0).toFixed(2));

process.stdout.write(
  `${JSON.stringify({ chunkCount: files.length, totalRawKb, totalGzipKb, chunks: files }, null, 2)}\n`
);
