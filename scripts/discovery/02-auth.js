/** Checks LEETCODE_SESSION via whoami(); exits if not signed in. */
const { getClient, sessionPresent } = require("./client");

async function main() {
  if (!sessionPresent()) {
    console.error("BLOCKER: LEETCODE_SESSION is not set.");
    process.exit(1);
  }

  const lc = await getClient({ auth: true });
  const me = await lc.whoami();
  const { userId, username, isSignedIn, isPremium, permissions, isMockUser } = me;

  console.log(
    JSON.stringify(
      {
        isSignedIn,
        isMockUser,
        isPremium,
        userIdType: typeof userId,
        usernamePresent: Boolean(username),
        usernameLength: username ? username.length : 0,
        permissionCount: Array.isArray(permissions) ? permissions.length : null,
        rawKeys: Object.keys(me),
      },
      null,
      2
    )
  );

  if (!isSignedIn) {
    console.error(
      "BLOCKER: whoami.isSignedIn is false. Session cookie is missing, invalid, or expired."
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("BLOCKER:", err.message);
  process.exit(1);
});
