import assert from "node:assert/strict";
import { test } from "node:test";
import { canUseConsole } from "./desktop-session.mjs";

const state = () => ({
  IORegistryEntryName: "Root",
  IOConsoleLocked: false,
  IOConsoleUsers: [
    { kCGSSessionUserIDKey: 501, kCGSSessionOnConsoleKey: false, kCGSessionLoginDoneKey: true },
    { kCGSSessionUserIDKey: 502, kCGSSessionOnConsoleKey: true, kCGSessionLoginDoneKey: true,
      CGSSessionScreenIsLocked: true },
  ],
});

function probe(snapshot, uid = 502, failedProgram) {
  const plist = Buffer.from("test registry plist");
  return canUseConsole({ uid, run: async (file, args, options) => {
    if (file === "/usr/sbin/ioreg") return { code: Number(file === failedProgram), out: plist };
    assert.equal(file, "/usr/bin/plutil");
    assert.equal(options.input, plist);
    return { code: Number(file === failedProgram), out: Buffer.from(JSON.stringify(snapshot)) };
  } });
}

test("uses the current screen lock and the foreground session after switching users", async () => {
  assert.equal(await probe(state()), true);
  assert.equal(await probe(state(), 501), false);
});

test("requires an unlocked screen and an unambiguous active login", async () => {
  for (const lock of [true, undefined]) assert.equal(await probe({ ...state(), IOConsoleLocked: lock }), false);
  const ambiguous = state();
  ambiguous.IOConsoleUsers[0].kCGSSessionOnConsoleKey = true;
  assert.equal(await probe(ambiguous), false);
  const loginWindow = state();
  loginWindow.IOConsoleUsers[1].kCGSessionLoginDoneKey = false;
  assert.equal(await probe(loginWindow), false);
  assert.equal(await probe(state(), 502, "/usr/sbin/ioreg"), false);
  assert.equal(await probe(state(), 502, "/usr/bin/plutil"), false);
});
