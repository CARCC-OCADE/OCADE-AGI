import { defineConfig } from '@playwright/test'
import core from './playwright.config'

export default defineConfig(core, { testMatch: 'companion.native.ts', use: { trace: 'off', screenshot: 'off' } })
