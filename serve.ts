import { handoffConfig } from "./src/onboard";
import { startServer } from "./server";
import { chooseMailer } from "./src/mail";
import { dailyMaxFrom } from "./src/shaman/funnel";

const port = Number(process.env.PORT ?? "3000");
const handoff = handoffConfig(process.env) ?? undefined;
const mail = chooseMailer(process.env);
const server = startServer({ port, dataDir: process.env.DATA_DIR ?? "data", staticDir: process.env.STATIC_DIR ?? "dist", handoff, mail: { mailer: mail.mailer, stopFile: process.env.UNSUBSCRIBES_FILE || undefined, dailyMax: dailyMaxFrom(process.env.MAIL_DAILY_MAX) } });

console.log(`intake server (local only) on http://localhost:${server.port}; control plane handoff ${handoff ? `on (${handoff.apiUrl})` : "off"}; report mail ${mail.mode}`);
