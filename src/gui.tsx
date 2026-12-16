import { Plugin } from "@opencode/plugin/gui"
import { main } from "./main/index"
import { setupWindow } from "./window/index"

export default Plugin.define({
  i18n: {
    en: {
      title: "Xbox controller",
    },
  },
  setup: setupWindow,
  main,
})
