import { defineConfig, type Plugin } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import glsl from "vite-plugin-glsl";
import { cloudflare } from "@cloudflare/vite-plugin";

const siteUrl = process.env.SITE_URL ?? "https://pinastcg.raycasimiro.com/";

function siteUrlPlugin(): Plugin {
  return {
    name: "site-url",
    transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl),
  };
}

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    glsl(),
    siteUrlPlugin(),
    cloudflare(),
  ],
});
