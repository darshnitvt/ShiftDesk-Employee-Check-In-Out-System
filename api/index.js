// The whole API runs as this one Vercel Function. vercel.json sends every /api/... request here;
// the router in server.js then picks the route from the original address.
export { handler as default } from '../server.js';
