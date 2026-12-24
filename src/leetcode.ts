/** Authenticated leetcode-query client. Stops if the session is missing or expired. */
import { Credential, LeetCode } from "leetcode-query";
import { requireSession } from "./env";

export async function getAuthedClient(): Promise<LeetCode> {
  const session = requireSession();
  const credential = new Credential();
  await credential.init(session);
  const lc = new LeetCode(credential);
  const me = await lc.whoami();
  if (!me.isSignedIn) {
    throw new Error(
      "LeetCode whoami().isSignedIn is false. Session cookie is missing, invalid, or expired."
    );
  }
  return lc;
}
