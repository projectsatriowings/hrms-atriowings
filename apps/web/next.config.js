const { execSync } = require("child_process");

let gitCommit = process.env.NEXT_PUBLIC_APP_COMMIT || "";
if (!gitCommit) {
  try {
    gitCommit = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    gitCommit = "dev";
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_COMMIT: gitCommit,
  },
};

module.exports = nextConfig;
