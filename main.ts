// Envelope checker for the 27 Dec boost round.
//
// The entry itself lives on X: one to four public posts, each quoting or
// directly replying to a different recent @makefunai post, each carrying
// make.fun (or the tag) plus the entrant's play code, with a like left on
// every make.fun post answered. This program never talks to X. It reads
// POSTS.json, refuses anything that cannot be a real list of those posts,
// and copies the file byte for byte into the output folder.
//
// Node 22 standard library only; no network, no packages.

import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const botDir = process.env.MAKEFUN_BOT_DIR ?? "/bot";
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const sourcePath = join(botDir, "POSTS.json");

function refuse(reason: string): never {
  console.error(`POSTS.json refused: ${reason}`);
  process.exit(1);
}

let raw: Buffer;
try {
  raw = readFileSync(sourcePath);
} catch {
  refuse(`cannot read ${sourcePath}`);
}

let parsed: unknown;
try {
  parsed = JSON.parse(raw.toString("utf8"));
} catch {
  refuse("not valid JSON");
}

if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
  refuse('top level must be an object like {"posts": [...]}');
}

const record = parsed as Record<string, unknown>;
const extraKeys = Object.keys(record).filter((key) => key !== "posts");
if (extraKeys.length > 0) {
  refuse(`unexpected top-level key(s): ${extraKeys.join(", ")}`);
}
const posts = record.posts;
if (!Array.isArray(posts)) {
  refuse('"posts" must be an array of post addresses');
}
if (posts.length < 1 || posts.length > 4) {
  refuse(`"posts" must hold 1 to 4 addresses, found ${posts.length}`);
}

// X screen names that are really site routes, never an account posting.
const routeWords = new Set([
  "home", "explore", "notifications", "messages", "search", "settings",
  "compose", "login", "logout", "signup", "i", "intent", "share",
  "hashtag", "following", "followers", "lists", "bookmarks", "topics",
  "moments", "privacy", "tos", "about", "download", "jobs", "help",
]);

const seenIds = new Set<string>();
let account: string | null = null;

for (const [index, entry] of posts.entries()) {
  const where = `posts[${index}]`;
  if (typeof entry !== "string") {
    refuse(`${where} is not a string`);
  }
  const address = entry.trim();
  if (address !== entry || address.length === 0) {
    refuse(`${where} has stray whitespace or is empty`);
  }
  if (/placeholder|<handle>|<id>/i.test(address)) {
    refuse(`${where} is still a placeholder; swap in a real post address`);
  }

  let url: URL;
  try {
    url = new URL(address);
  } catch {
    refuse(`${where} is not a URL: ${address}`);
  }
  if (url.protocol !== "https:") {
    refuse(`${where} must start with https://`);
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|mobile\.)/, "");
  if (host !== "x.com" && host !== "twitter.com") {
    refuse(`${where} must be on x.com or twitter.com, not ${url.hostname}`);
  }
  if (url.username || url.password || url.port) {
    refuse(`${where} carries credentials or a port; keep it a plain address`);
  }

  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length !== 3 || parts[1] !== "status") {
    refuse(`${where} must look like https://x.com/<handle>/status/<id>`);
  }
  const [handle, , postId] = parts;

  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
    refuse(`${where} handle "${handle}" is not a valid X screen name`);
  }
  const lowered = handle.toLowerCase();
  if (lowered === "makefunai") {
    refuse(`${where} is @makefunai's own post; entries come from your account`);
  }
  if (routeWords.has(lowered)) {
    refuse(`${where} handle "${handle}" is an X route, not an account`);
  }
  if (!/^\d+$/.test(postId) || /^0+$/.test(postId)) {
    refuse(`${where} post id "${postId}" is not a real numeric id`);
  }
  // Live post ids run to about nineteen digits; anything far shorter is a
  // truncated paste or a made-up number, not an address X will resolve.
  if (postId.length < 10) {
    refuse(`${where} post id "${postId}" is too short to be a live post`);
  }
  if (url.hash.length > 0) {
    refuse(`${where} carries a fragment; hand in the plain post address`);
  }
  if (seenIds.has(postId)) {
    refuse(`${where} repeats post id ${postId}`);
  }
  seenIds.add(postId);

  if (account === null) {
    account = lowered;
  } else if (account !== lowered) {
    refuse(`posts come from more than one account (${account}, ${lowered})`);
  }
}

mkdirSync(outDir, { recursive: true });
copyFileSync(sourcePath, join(outDir, "POSTS.json"));
console.log(
  `ok: ${posts.length} post(s) from @${account} copied to ${join(outDir, "POSTS.json")}`,
);
