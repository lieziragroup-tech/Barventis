import { defineConfig, devices } from '@playwright/test';

const appOrigin = 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: appOrigin,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off'
  },
  projects: [
    {
      name: 'Desktop Chrome',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }
    },
    {
      name: 'Mobile Pixel 7 (Barista Field)',
      use: { ...devices['Pixel 7'] }
    }
  ],
  webServer: {
    command: 'node --import tsx server.ts',
    url: appOrigin,
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: 'http://127.0.0.1:3311',
      VITE_SUPABASE_ANON_KEY: 'qa-local-placeholder',
      VITE_ENABLE_TRIAL_SHORTCUT: 'false',
      GEMINI_API_KEY: '',
    },
    timeout: 120 * 1000
  }
});
