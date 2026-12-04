import { z } from "zod";

const selector = z.string().min(1).max(160);
export const previewActions = z.array(z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("click"), selector }),
  z.strictObject({ type: z.literal("fill"), selector, text: z.string().max(400) }),
  z.strictObject({ type: z.literal("key"), key: z.enum(["Tab", "Enter", "Escape", "Space"]), backwards: z.boolean().optional() }),
  z.strictObject({ type: z.literal("expect-text"), selector, text: z.string().min(1).max(300) }),
  z.strictObject({ type: z.literal("expect-focus"), selector }),
])).max(12);

const keyCode = { Tab: 9, Enter: 13, Escape: 27, Space: 32 };

async function evaluate(send, expression) {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true });
  if (exceptionDetails) throw new Error("The page could not run the requested check.");
  return result.value;
}

async function operate(send, action) {
  if (action.type === "key") {
    const key = action.key === "Space" ? " " : action.key;
    const params = { key, code: action.key, windowsVirtualKeyCode: keyCode[action.key], modifiers: action.backwards ? 8 : 0 };
    await send("Input.dispatchKeyEvent", { ...params, type: "rawKeyDown" });
    await send("Input.dispatchKeyEvent", { ...params, type: "keyUp" });
    return true;
  }
  const find = `document.querySelector(${JSON.stringify(action.selector)})`;
  if (action.type === "expect-text") return evaluate(send, `Boolean((${find})?.textContent?.includes(${JSON.stringify(action.text)}))`);
  if (action.type === "expect-focus") return evaluate(send, `Boolean((${find}) && (${find}) === document.activeElement)`);
  if (action.type === "fill") {
    const focused = await evaluate(send, `(() => { const el = ${find}; if (!el || el.matches('input[type=password], input[type=file]') ||
      !el.matches('input, textarea') || el.disabled || el.readOnly) return false;
      el.focus(); if (document.activeElement !== el) return false; el.select(); return true; })()`);
    if (!focused) return false;
    await send("Input.insertText", { text: action.text });
    return true;
  }
  const point = await evaluate(send, `(() => { const el = ${find}; if (!el || el.matches(':disabled')) return null;
    el.scrollIntoView({block:'center',behavior:'instant'});
    const r = el.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
    return r.width && r.height && el.contains(document.elementFromPoint(x,y)) ? {x,y} : null; })()`);
  if (!point) return false;
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { ...point, type, button: "left", clickCount: 1 });
  }
  return true;
}

export async function runPreviewActions(send, actions) {
  const checks = [];
  for (const [index, action] of actions.entries()) {
    try {
      const passed = await operate(send, action);
      checks.push({ step: index + 1, action: action.type, passed });
      if (!passed) break;
    } catch {
      checks.push({ step: index + 1, action: action.type, passed: false });
      break;
    }
  }
  return checks;
}
