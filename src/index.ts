import { Plugin } from "@opencode/plugin"

/**
 * Minimal server part. It exists so the plugin has a server identity and its
 * `./gui-experimental` bundle is loaded by OpenCode Desktop.
 */
export default Plugin.define({
  id: "opencode-speedrun",
  setup() {},
})
