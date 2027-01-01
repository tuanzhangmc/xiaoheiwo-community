import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://xiaoheiwo.cn',
  outDir: '../../_site-dist',
  build: {
    format: 'preserve',
    assets: '_astro',
  },
  compressHTML: false,
  devToolbar: { enabled: false },
});
