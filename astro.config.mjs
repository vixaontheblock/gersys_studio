import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
// The confirmed production domain; override only when deliberately migrating.
const site = process.env.SITE_URL || 'https://gersys-studio.vercel.app';
// Pages are static. Only the routes under /api/ run on the server.
export default defineConfig({ site, trailingSlash: 'always', adapter: vercel() });
