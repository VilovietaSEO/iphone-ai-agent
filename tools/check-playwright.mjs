import { chromium } from "playwright";

const browser = await chromium.launch({ timeout: 10_000 });
await browser.close();
