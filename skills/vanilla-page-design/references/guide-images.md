# Images and sharing

## Place each image where it helps

Use the guide's approved images and rights. Give each one a job such as comparing states, showing a UI step, or exposing a detail. A lone necessary figure works well inline. Use a carousel when related images benefit from a shared frame and the reader can understand the text without visiting every slide. Keep a comparison side by side when the reader needs to inspect both at once. Preserve any needed caption, qualification or credit from the source. Give each image useful alt text and retain its source and rights.

Use `width` and `height` to reserve space and responsive sources for wide or detailed photos. Keep the original or a large enough version available where small screenshot labels matter. Prefer showing screenshots whole. Load below-fold images lazily and size the important initial image deliberately. Verify visible assets against both page schemes, including dark or light areas around transparent images.

## Make the carousel readable by itself

Keep the images and links in the original HTML as a labeled horizontal list. Use native overflow and CSS scroll snap, with large Previous/Next buttons as enhancement. Avoid autoplay. Leave room for the track's focus outline and provide a clear way forward without touch. Keep controls keyboard reachable and disable the edge action visibly without losing keyboard focus. Check that the focused image, swipe and button navigation agree after viewport changes. Keep a static list or a native horizontal scroller with scripts off. A long image can be opened separately.

## Share a specific image

Give every image or slide a stable ID so a shared URL opens the guide at the exact image, including after reload. A production share link should resolve to the authorized public page and exact fragment. Keep a real permalink and an original-image link available independent of JavaScript. Offer native sharing on supporting browsers and Copy link where available. If native sharing is canceled, leave the page as it is. If sharing or clipboard access fails, expose a normal link the reader can copy or open. For actual file sharing, use the approved media and check file support with `navigator.canShare()` before sending it to a native share sheet.

Test a fresh visit to every image fragment in a narrow viewport, including a slide initially offscreen. Confirm the browser brings that slide into view within its track as well as bringing the gallery into view on the page. Check the native share payload or clipboard URL, the direct image address, alt text, aspect ratio, and keyboard focus.
