import { z } from "zod";
import { checkPreview, readableAddress } from "./check-preview.mjs";
import { findChrome, launchChrome } from "./launch-chrome.mjs";

export function previewTools({ complete, chrome, allowLocal = false }) {
  return [{
    name: "page_preview_check",
    schema: z.strictObject({
      url: z.string().max(2000).describe("The https address of the built page or its preview."),
      request: z.string().trim().max(2000).optional().describe("The design the owner asked for, in their words and any brand details, so the page can be compared with it."),
      schemes: z.array(z.enum(["light", "dark"])).max(2).optional().describe("Leave out to check both."),
    }),
    description: "Open a built page in a real browser at phone width (390) and desktop width (1440), in light and dark, measure it, look at it and compare it with the design that was asked for. Run it after every deploy of a page and before saying it is done. It reads the page and changes nothing.",
    run: async ({ url, request, schemes }) => {
      const address = readableAddress(url, { allowLocal });
      if (!address) return { error: "Only a public https address can be checked." };
      const executable = await findChrome(chrome);
      if (!executable) return { error: "No browser is available to open the page. Say the page was not looked at." };
      try {
        return await checkPreview({ address, request, schemes, complete, allowLocal,
          launch: options => launchChrome({ executable, ...options }) });
      } catch {
        return { error: "The page could not be opened and checked. Say the page was not looked at." };
      }
    },
  }];
}
