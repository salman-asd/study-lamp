import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  {
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "confirm", message: "Use useConfirm() from confirm-provider instead of window.confirm." },
        { name: "alert", message: "Use toast.error() instead of window.alert." },
        { name: "prompt", message: "Use usePromptText() from confirm-provider instead of window.prompt." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "confirm", message: "Use useConfirm() from confirm-provider instead of window.confirm." },
        { object: "window", property: "alert", message: "Use toast.error() instead of window.alert." },
        { object: "window", property: "prompt", message: "Use usePromptText() from confirm-provider instead of window.prompt." },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
