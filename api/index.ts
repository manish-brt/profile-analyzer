// Plain Node ES modules (as on Vercel) need the .js extension on relative imports.
// Vercel runs this file as one serverless function; vercel.json sends every /api/* request here.
export { default } from '../server/app.js';
