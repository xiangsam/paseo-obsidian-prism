import type { PluginServerContext } from "@getpaseo/plugin/server";
import { obsidianPrismEffectsSettings } from "./shared/effects-settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(obsidianPrismEffectsSettings);
  return () => {};
}
