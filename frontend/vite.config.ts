import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function staffPageAccess(target: string): Plugin {
  const check: Connect.NextHandleFunction = async (req, res, next) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const page = /^\/(check-in|register-manual|dashboard|docks|receiving-times|reports|histories|backoffice|superadmin)(?:\/|$)/i.exec(pathname)?.[1];
    if (!page) return next();

    res.setHeader('Cache-Control', 'private, no-store');
    const token = /(?:^|;\s*)dqm_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    try {
      const status = token ? (await fetch(new URL('/api/auth/staff-page', target), {
        headers: { Authorization: 'Bearer ' + token, 'X-Staff-Page': page },
      })).status : 401;
      if (status === 204) return next();
      if (status === 401) {
        res.writeHead(302, { Location: '/login' }).end();
        return;
      }
      res.writeHead(status === 403 ? 403 : 503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(status === 403 ? '403 — Bạn không có quyền truy cập trang này.' : 'Không thể kiểm tra quyền truy cập.');
    } catch (error) {
      next(error);
    }
  };
  return {
    name: 'staff-page-access',
    configureServer(server) { server.middlewares.use(check); },
    configurePreviewServer(server) { server.middlewares.use(check); },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'DEV_');
  const proxyTarget = env.DEV_PROXY_TARGET || 'http://localhost:4000';

  return {
    plugins: [staffPageAccess(proxyTarget), react()],
    server: {
      allowedHosts: true,
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/datafile': { target: proxyTarget, changeOrigin: true },
        '/socket.io': { target: proxyTarget, ws: true, changeOrigin: true },
      },
    },
  };
});
