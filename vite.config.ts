import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** 로컬 개발용: `npm run dev` 하나로 Vercel API(/api/rpc)까지 함께 실행 */
function localApi(): Plugin {
  return {
    name: 'local-vercel-api',
    configureServer(server) {
      server.middlewares.use('/api/rpc', async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const mod = (await server.ssrLoadModule('/server/rpc.ts')) as typeof import('./server/rpc');
          const { status, body } = await mod.handleRpc(Buffer.concat(chunks).toString('utf8'), req.headers.authorization);
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, message: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // 서버 전용 환경변수(VITE_ 접두사 없음)를 로컬 API에서 쓸 수 있게 process.env 로 복사
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) if (!(k in process.env)) process.env[k] = v;
  return {
    plugins: [react(), tailwindcss(), localApi()],
    server: { host: true, port: 5173 },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            firebase: ['firebase/app', 'firebase/auth', 'firebase/database'],
            react: ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
  };
});
