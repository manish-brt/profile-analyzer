// The Express app on its own: run locally by server/index.ts, on Vercel by api/index.ts.
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import type { AnalyzeRequest, AnalyzeResponse } from '../shared/types.js';
import { geminiAvailable, geminiLabels } from './gemini.js';
import { rankReports, scorePhoto } from './scoring.js';
import { allowSmart } from './rateLimit.js';
import { validate } from './validate.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' })); // 3 × 768 px JPEGs fit

app.get('/api/config', (_req, res) => {
  res.json({ smartAvailable: geminiAvailable() });
});

app.post('/api/analyze', async (req, res) => {
  const body = req.body as AnalyzeRequest;
  const error = validate(body);
  if (error) return res.status(400).json({ error });

  const wantsSmart = body.mode === 'smart' && geminiAvailable();
  // Vercel sets x-real-ip to the caller's address (clients can't override it there).
  const ip = String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? 'unknown');
  const withImage = body.photos.filter((p) => p.image).length;
  const limited = wantsSmart && withImage > 0 && !allowSmart(ip, withImage);
  const smart = wantsSmart && !limited;
  const reports = await Promise.all(
    body.photos.map(async ({ signals, image }) => {
      if (!smart || !image) return scorePhoto(signals, null, limited ? 'limited' : body.mode === 'smart' ? 'unavailable' : 'off');
      const labels = await geminiLabels(image);
      return scorePhoto(signals, labels, labels ? 'on' : 'unavailable');
    }),
  );

  const response: AnalyzeResponse = { reports };
  if (reports.length > 1) response.ranking = rankReports(reports);
  res.json(response);
});

// Broken JSON or an oversized body: answer in JSON, so the client shows a real message.
const jsonErrors: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = err.status ?? 500;
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.type === 'entity.too.large' ? 'Request too large' : 'Bad request body' });
};
app.use(jsonErrors);

export default app;
