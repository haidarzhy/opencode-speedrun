import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

export default defineConfig({
  plugins: [gui()],
  build: {
    minify: false,
    sourcemap: false,
  },
})
