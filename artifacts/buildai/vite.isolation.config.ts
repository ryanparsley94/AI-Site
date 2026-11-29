import { mergeConfig } from "vite";
import baseConfig from "./vite.config";

const target = process.env.CREWON_TEST_API_ORIGIN;
if (!target) throw new Error("CREWON_TEST_API_ORIGIN must identify the isolated API.");
const apiUrl = new URL(target);
if (!["127.0.0.1", "::1", "localhost"].includes(apiUrl.hostname)) {
  throw new Error("The integration-test API proxy must target loopback.");
}

export default mergeConfig(baseConfig, {
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": { target: apiUrl.origin, changeOrigin: false },
    },
  },
});
