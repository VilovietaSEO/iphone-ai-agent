const [app, pageTitle, button, resultTitle] = input.args;
const supportedBrowsers = new Set(["chrome", "safari", "opera", "opera gx"]);

function exactLabel(control, text) {
  return control.title?.trim() === text || control.label?.trim() === text;
}

function hasNamedPage(controls, name) {
  return controls.some(control => ["AXWindow", "AXWebArea", "AXHeading"].includes(control.role) &&
    exactLabel(control, name));
}

function visibleText(controls) {
  const lines = new Set();
  for (const control of controls) {
    if (!["AXWebArea", "AXHeading", "AXStaticText", "AXLink", "AXButton"].includes(control.role)) continue;
    for (const value of [control.title, control.label]) {
      if (typeof value === "string" && value.trim()) lines.add(value.replace(/\s+/gu, " ").trim());
    }
  }
  // At most 800 Unicode code points, leaving room for the fixed result lines within the 4,096-byte output.
  return Array.from([...lines].join("\n")).slice(0, 800).join("");
}

function brief(context, error) {
  const reason = typeof error?.message === "string" ? Array.from(error.message).slice(0, 120).join("") : "Unavailable.";
  return `${context} ${reason}`;
}

async function observe(window, title) {
  const result = await callTool("computer.observe", { window });
  if (result.pageAccessibilityExposed !== true) throw new Error("The current browser window did not expose its page controls.");
  if (!hasNamedPage(result.controls, title)) throw new Error("The accessible page title did not match the requested page.");
  return result;
}

async function observeResult(window, title) {
  // A form response can arrive after the input dispatch receipt. Look only at
  // the selected window, and return text only from the named result page.
  for (const delay of [0, 250, 500]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const result = await callTool("computer.observe", { window });
    const [root] = result.controls;
    if (result.pageAccessibilityExposed === true && root?.role === "AXWindow" &&
        root.path?.length === 0 && root.title?.trim() === title) return result;
  }
  throw new Error("The selected browser window did not show the expected result page.");
}

async function inspect() {
  if (!supportedBrowsers.has(app) || !pageTitle?.trim() || pageTitle.length > 100 ||
      (button !== undefined && (!button.trim() || button.length > 100)) ||
      (resultTitle !== undefined && (button === undefined || !resultTitle.trim() || resultTitle.length > 100))) {
    return "Give a supported local browser and the exact page title. To press a button, include its exact label and, if known, the expected result page title.";
  }

  let window;
  let before;
  try {
    const result = await callTool("computer.windows", { app });
    if (result.windows.length !== 1) return "Expected one visible window for that browser. Identify the intended window before inspecting it.";
    window = result.windows[0].window;
    before = await observe(window, pageTitle.trim());
  } catch (error) {
    return brief("Could not read the requested local page.", error);
  }

  if (button === undefined) return `Verified page text:\n${visibleText(before.controls)}`;

  try {
    await callTool("computer.open", { app });
    before = await observe(window, pageTitle.trim());
  } catch (error) {
    return brief("Could not focus and recheck the requested page. No button press was attempted.", error);
  }

  const controls = before.controls.filter(control => control.press && control.role === "AXButton" &&
    exactLabel(control, button.trim()));
  if (controls.length !== 1) return "The requested button did not resolve to one accessible control. No input was attempted.";

  let dispatch = "One approved press was dispatched.";
  try {
    await callTool("computer.press", { window, observation: before.observation, control: controls[0].path });
  } catch (error) {
    const blocked = error?.message?.startsWith("This operation is blocked. No action was taken.");
    dispatch = brief(blocked ? "The button press was blocked before input."
      : "The press did not return a confirmed result. No repeat press was attempted.", error);
  }

  try {
    const after = resultTitle === undefined
      ? await observe(window, pageTitle.trim())
      : await observeResult(window, resultTitle.trim());
    return `${dispatch}\nFresh page text:\n${visibleText(after.controls)}`;
  } catch (error) {
    return `${dispatch}\n${brief("Could not read the requested page afterward.", error)}`;
  }
}

finish({ summary: await inspect() });
