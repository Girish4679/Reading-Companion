import { ask, main } from "./ask.ts";
import { call, SITE } from "./site.ts";

await main(async () => {
  console.log(`Signing in to ${SITE}`);
  await call("POST", "/session", { email: (await ask("Email: ")).trim(), password: await ask("Password (hidden): ", true) });
  console.log("Signed in. The session is in your macOS Keychain; your password wasn't saved.");
});
