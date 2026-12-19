import express, { type Express, type ErrorRequestHandler, type RequestHandler } from "express";

/**
 * PDF attachments are base64 encoded and can exceed the global 100kb JSON
 * limit. Parse only authenticated document-send requests with a larger,
 * bounded limit; do not increase the limit for public or unrelated routes.
 */
export function installDocumentSendJson(app: Express, authorize: RequestHandler) {
  const parse = express.json({ limit: "12mb" });
  const handleParseError: ErrorRequestHandler = (error, _req, res, next) => {
    if (error.type === "entity.too.large") {
      res.status(413).json({ error: "The PDF is too large to email. Reduce its size and try again." });
      return;
    }
    if (error.type === "entity.parse.failed") {
      res.status(400).json({ error: "The document email request was not valid JSON." });
      return;
    }
    next(error);
  };
  app.post(/^\/api\/(?:quotes|invoices)\/[1-9]\d*\/send\/?$/i, authorize, parse, handleParseError);
}
