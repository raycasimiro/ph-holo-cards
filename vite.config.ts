import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import glsl from 'vite-plugin-glsl'

const base = process.env.VERCEL ? '/' : '/ph-holo-cards/'

// Link previews (og:image, og:url) need absolute URLs, so resolve the site's
// address per host: Vercel's production domain, or GitHub Pages.
const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/`
  : 'https://raycasimiro.github.io/ph-holo-cards/'

function siteUrlPlugin(): Plugin {
  return {
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl),
  }
}

export default defineConfig({
  base,
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    glsl(),
    siteUrlPlugin(),
  ],
})
