import { defineConfig } from 'vitepress'

export default defineConfig({
  title: '@dupin/framework',
  description: 'A declarative, type-safe framework for Dupin extensions',
  base: '/dupin-extension-framework/',
  cleanUrls: true,
  lastUpdated: true,
  // Pages link to repository folders (examples, migrations) that live outside docs/.
  ignoreDeadLinks: [/^\.\.?\//, /^\/?(examples|migrations)\//],
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/api' },
      { text: 'Testing', link: '/testing' },
      { text: 'Migration', link: '/migration' },
      { text: 'GitHub', link: 'https://github.com/tanahiro2010/dupin-extension-framework' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'API', link: '/api' },
          { text: 'Testing', link: '/testing' },
          { text: 'Migrating a raw-SDK extension', link: '/migration' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Compatibility', link: '/compatibility' },
          { text: 'Design notes', link: '/design' },
        ],
      },
      {
        text: 'Evidence',
        items: [
          { text: 'Migration report', link: '/migration-report' },
          { text: 'Performance', link: '/performance' },
          { text: 'Numeric targets', link: '/targets' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/tanahiro2010/dupin-extension-framework' }],
    search: { provider: 'local' },
    outline: [2, 3],
    editLink: {
      pattern: 'https://github.com/tanahiro2010/dupin-extension-framework/edit/main/docs/:path',
    },
  },
})
