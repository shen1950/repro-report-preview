import { rename } from "node:fs/promises";

await rename("dist/widget.iife.js", "dist/widget.js");
