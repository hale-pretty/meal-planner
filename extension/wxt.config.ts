import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Meal Planner – Cart Helper',
    version: '0.3.3',
    description: 'Review selected Meal Planner products and add them to your Dunnes, Tesco or Asia Market basket.',
    permissions: ['storage', 'tabs'],
    host_permissions: [
      'http://localhost/*',
      'http://127.0.0.1/*',
      'https://www.dunnesstoresgrocery.com/*',
      'https://www.tesco.ie/*',
      'https://www.asiamarket.ie/*',
      'https://asiamarket.ie/*',
    ],
  },
});
