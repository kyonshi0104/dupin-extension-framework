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
      { text: 'Quick start', link: '/quick-start' },
      { text: 'Guide', link: '/concepts' },
      { text: 'API', link: '/api' },
      { text: 'GitHub', link: 'https://github.com/tanahiro2010/dupin-extension-framework' },
    ],
    sidebar: [
      {
        text: 'Start',
        items: [
          { text: 'Quick start', link: '/quick-start' },
          { text: 'Concepts', link: '/concepts' },
        ],
      },
      {
        text: 'Building an extension',
        items: [
          { text: 'Actions', link: '/actions' },
          { text: 'Commands', link: '/commands' },
          { text: 'Views and forms', link: '/views-and-forms' },
          { text: 'Preferences, storage, catalog', link: '/preferences-storage-catalog' },
          { text: 'Middleware and plugins', link: '/middleware-and-plugins' },
        ],
      },
      {
        text: 'Tooling',
        items: [
          { text: 'Manifest and build', link: '/manifest-and-build' },
          { text: 'CLI', link: '/cli' },
          { text: 'Testing', link: '/testing' },
          { text: 'Migration', link: '/migration' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'API', link: '/api' },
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
