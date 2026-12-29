import { codeLens } from "../../dist/vite.mjs";
export default {
  plugins: [codeLens({ endpoints: ["/api/parcels"] })],
  server: {
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:5174",
      "/public": "http://127.0.0.1:5174",
    },
  },
};
