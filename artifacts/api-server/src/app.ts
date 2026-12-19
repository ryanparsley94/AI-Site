import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { adminOnly } from "./lib/adminAuth";
import { installDocumentSendJson } from "./lib/document-send-json";

// Extend Request type to carry the raw body buffer for webhook signature verification
declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
    }
  }
}

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0].replace(/(\/public\/quotes\/)[^/]+/, "$1[redacted]"),
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors((req, callback) => {
  const publicEmbed = /^\/api\/widget(?:\/|\.|$)/.test(req.path);
  if (publicEmbed) { callback(null, { origin: true, credentials: false }); return; }
  const origin = req.get("origin");
  // Dashboard cookies are only readable by this app's own origin. Embedded
  // widgets have their separate, cookie-free public route above.
  let sameOrigin = false;
  try { sameOrigin = !!origin && new URL(origin).host === req.get("host"); } catch { /* reject malformed Origin */ }
  const mobileOrigin = process.env.REPLIT_EXPO_DEV_DOMAIN
    ? `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}` : undefined;
  const allowed = sameOrigin || (Boolean(mobileOrigin) && origin === mobileOrigin);
  callback(null, { origin: allowed ? origin : false, credentials: allowed });
}));
app.use(cookieParser());
installDocumentSendJson(app, adminOnly);
// Voice uploads are transient, authenticated and bounded separately from ordinary JSON.
app.use("/api/voice", express.json({ limit: "15mb" }));

// Capture raw body buffer before JSON parsing so webhook handlers can verify
// Resend (svix) signatures against the unmodified payload.
app.use(
  express.json({
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

export default app;
