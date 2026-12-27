import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// The dashboard calls /dash/v1/*. In dev, Vite forwards those calls to the API and adds the
// dashboard's read key on the server side, so no key ever ships in the browser bundle.
// (It has no VITE_ prefix, which keeps Vite from exposing it to client code.)
//
// /dash/admin/* is different: the person using the dashboard supplies an admin key, and the
// proxy only passes it through (same as nginx in deploy). It moves X-Roculus-Admin-Key into
// "Authorization: Bearer" and never adds a key of its own.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.ROCULUS_API_URL ?? "http://127.0.0.1:3000";
  const key = env.ROCULUS_DASHBOARD_KEY;
  if (!key) console.warn("No ROCULUS_DASHBOARD_KEY in web/.env.local: run `npm run setup` to create the demo games.");
  return {
    plugins: [react()],
    // The dashboard, and the home and login pages served at pengo.cc.
    build: { rolldownOptions: { input: ["index.html", "home.html", "login.html"] } },
    server: {
      port: 5173,
      // Listed before /dash: the first matching prefix wins.
      proxy: {
        // Dev has no login in front of the dashboard; open /login.html to try it.
        "/auth": { target },
        "/dash/admin": {
          target,
          rewrite: (path) => path.replace(/^\/dash\/admin/, "/v1/admin"),
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq, req) => {
              const adminKey = req.headers["x-roculus-admin-key"];
              proxyReq.removeHeader("x-roculus-admin-key");
              proxyReq.removeHeader("authorization");
              if (typeof adminKey === "string" && adminKey) proxyReq.setHeader("authorization", `Bearer ${adminKey}`);
            });
          },
        },
        "/dash": {
          target,
          rewrite: (path) => path.replace(/^\/dash/, ""),
          headers: { authorization: `Bearer ${key}` },
        },
      },
    },
  };
});
