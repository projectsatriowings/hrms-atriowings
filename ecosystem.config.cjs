// PM2 process configuration for Attenza (API + Web) on a VPS.
// Start:   pm2 start ecosystem.config.cjs
// Save:    pm2 save && pm2 startup
module.exports = {
  apps: [
    {
      name: "attenza-api",
      cwd: "./apps/api",
      script: "dist/main.js",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: "5033",
      },
      max_memory_restart: "512M",
    },
    {
      name: "attenza-web",
      cwd: "./apps/web",
      script: "../../node_modules/next/dist/bin/next",
      args: "start -p 5032 -H 127.0.0.1",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
      },
      max_memory_restart: "512M",
    },
  ],
};
