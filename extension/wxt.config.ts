import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Meal Planner – Dunnes Cart Helper',
    version: '0.2.0',
    description: 'Review selected Meal Planner products and add them to your Dunnes grocery basket.',
    permissions: ['storage', 'tabs'],
    host_permissions: [
      'http://localhost/*',
      'http://127.0.0.1/*',
      'https://www.dunnesstoresgrocery.com/*',
    ],
  },
});
