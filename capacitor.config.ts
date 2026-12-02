import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.statusloop.reminder",
  appName: "StatusLoop",
  webDir: "dist",
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { smallIcon: "ic_stat_icon", iconColor: "#16a34a" },
  },
};

export default config;
