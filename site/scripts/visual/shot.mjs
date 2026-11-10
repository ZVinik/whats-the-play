// Full-page screenshot of one URL. Usage: node shot.mjs <url> <out.png> [width] [height]
import { writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";

const [url, out, W = "1600", H = "1000"] = process.argv.slice(2);
const cdp = await launch({ width: +W, height: +H });
try {
  const { send } = cdp;
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url }); await sleep(3000);
  const { cssContentSize: c } = await send("Page.getLayoutMetrics");
  const params = { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: c.width, height: c.height, scale: 1 } };
  writeFileSync(out, Buffer.from((await send("Page.captureScreenshot", params)).data, "base64"));
  console.log(`${c.width}x${c.height}`);
} finally { await cdp.close(); }
