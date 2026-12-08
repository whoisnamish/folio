/** Local runs read .env.local and .env (never committed). On Vercel the dashboard's variables are used. */
import fs from "node:fs";
for (const f of [".env.local", ".env"]) if (fs.existsSync(f)) process.loadEnvFile(f);
