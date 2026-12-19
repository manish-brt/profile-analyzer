// Local server: the API plus, after `npm run build`, the built web app (dev uses Vite for the app instead).
import express from 'express';
import { fileURLToPath } from 'node:url';
import app from './app.js';
import { geminiAvailable, geminiModels } from './gemini.js';

app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url))));

const PORT = Number(process.env.API_PORT) || 3001;
app.listen(PORT, () => console.log(`API on http://localhost:${PORT} (Smart mode ${geminiAvailable() ? `on, models ${geminiModels()}` : 'off: no GEMINI_API_KEY'})`));
