import { defineConfig } from 'vite';
import { workbench } from './src/workbench.mjs';

export default defineConfig({
  plugins: [
    {
      name: 'testtrace-workbench',
      transformIndexHtml(html) {
        return html.replace('<!-- workbench -->', () => workbench(html.includes('<html lang="zh-CN"')));
      },
    },
  ],
  build: { rollupOptions: { input: ['index.html', 'zh.html'] } },
});
