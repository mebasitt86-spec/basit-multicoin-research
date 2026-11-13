// Copy version-pinned TradingView Lightweight Charts from npm into self-hosted public assets.
// No dynamic CDN scripts, no external browser credentials, no runtime npm install.
import {mkdir,copyFile,readFile} from "node:fs/promises";
import {join} from "node:path";
const root=process.cwd();
const pkg=JSON.parse(await readFile(join(root,"node_modules","lightweight-charts","package.json"),"utf8"));
if(pkg.version!=="5.3.0")throw Error("Unexpected chart library version "+pkg.version);
await mkdir(join(root,"public","vendor"),{recursive:true});
await copyFile(join(root,"node_modules","lightweight-charts","dist",
 "lightweight-charts.standalone.production.js"),
 join(root,"public","vendor","lightweight-charts.js"));
console.log("Self-hosted chart library ready — TradingView Lightweight Charts v"+pkg.version);
