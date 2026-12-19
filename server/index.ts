import express from 'express';
import { fileURLToPath } from 'node:url';
import type { ErrorRequestHandler } from 'express';
import type { AnalyzeRequest, AnalyzeResponse } from '../shared/types';
import { geminiAvailable, geminiLabels, geminiModels } from './gemini';
import { rankReports, scorePhoto } from './scoring';
import { validate } from './validate';

const app = express();
app.use(express.json({ limit: '2mb' })); // 3 × 768 px JPEGs fit

app.get('/api/config', (_req, res) => {
  res.json({ smartAvailable: geminiAvailable() });
});

app.post('/api/analyze', async (req, res) => {
  const body = req.body as AnalyzeRequest;
  const error = validate(body);
  if (error) return res.status(400).json({ error });

  const smart = body.mode === 'smart' && geminiAvailable();
  const reports = await Promise.all(
    body.photos.map(async ({ signals, image }) => {
      if (!smart || !image) return scorePhoto(signals, null, body.mode === 'smart' ? 'unavailable' : 'off');
      const labels = await geminiLabels(image);
      return scorePhoto(signals, labels, labels ? 'on' : 'unavailable');
    }),
  );

  const response: AnalyzeResponse = { reports };
  if (reports.length > 1) response.ranking = rankReports(reports);
  res.json(response);
});

// After `npm run build`, the same server also serves the web app (dev uses Vite instead).
app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url))));

// Broken JSON or an oversized body: answer in JSON, so the client shows a real message.
const jsonErrors: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = err.status ?? 500;
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.type === 'entity.too.large' ? 'Request too large' : 'Bad request body' });
};
app.use(jsonErrors);

const PORT = Number(process.env.API_PORT) || 3001;
app.listen(PORT, () => console.log(`API on http://localhost:${PORT} (Smart mode ${geminiAvailable() ? `on, models ${geminiModels()}` : 'off: no GEMINI_API_KEY'})`));

