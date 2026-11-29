import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

const [output, reviewedWeeks] = process.argv.slice(2);
if (!output || process.argv.length > 4) {
  console.error("Usage: node GeneratePortfolioActivity.mjs OUTPUT.json [REVIEWED_WEEKS.json]");
  process.exit(2);
}

const login = "yrac";
const eventLabels = {
  PushEvent: "Updated",
  PullRequestEvent: "Worked on a pull request in",
  IssuesEvent: "Worked on an issue in",
  ReleaseEvent: "Published a release in",
  CreateEvent: "Created a repository or ref in",
};

async function github(path) {
  const response = await fetch("https://api.github.com" + path, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "yrac-portfolio-activity" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("GitHub API returned HTTP " + response.status);
  const result = await response.json();
  if (!Array.isArray(result)) throw new Error("Unexpected GitHub response");
  return result;
}

function monday(week) {
  if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return false;
  const date = new Date(week + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === week &&
    date.getUTCDay() === 1 && week <= new Date().toISOString().slice(0, 10);
}

function permalink(event, base) {
  const payload = event.payload ?? {};
  if (event.type === "PushEvent" && /^[a-f0-9]{40}$/.test(payload.head ?? "")) {
    return base + "/commit/" + payload.head;
  }
  const number = event.type === "PullRequestEvent" ? payload.number ?? payload.pull_request?.number :
    event.type === "IssuesEvent" ? payload.issue?.number : null;
  if (Number.isSafeInteger(number) && number > 0) {
    return base + (event.type === "PullRequestEvent" ? "/pull/" : "/issues/") + number;
  }
  return event.type === "ReleaseEvent" ? base + "/releases" : base;
}

async function generate() {
  const weeks = reviewedWeeks ? JSON.parse(await readFile(reviewedWeeks, "utf8")) : [];
  if (!Array.isArray(weeks) || !weeks.every(monday)) {
    throw new Error("Reviewed weeks must be an array of past or current Monday dates");
  }
  const [events, repositories] = await Promise.all([
    github("/users/" + login + "/events/public?per_page=100"),
    github("/users/" + login + "/repos?type=owner&per_page=100"),
  ]);
  const publicRepos = new Set(repositories.filter(repo => repo.private === false &&
    repo.visibility === "public" && new RegExp("^" + login + "/[\\w.-]+$", "i").test(repo.full_name))
    .map(repo => repo.full_name.toLowerCase()));
  const activities = new Map();
  events.sort((a, b) => String(b?.created_at).localeCompare(String(a?.created_at)));
  for (const event of events) {
    const name = event?.repo?.name;
    if (event?.public !== true || event.actor?.login?.toLowerCase() !== login ||
        typeof name !== "string" || !publicRepos.has(name.toLowerCase()) ||
        !Object.hasOwn(eventLabels, event.type)) continue;
    const timestamp = new Date(event.created_at);
    if (!Number.isFinite(+timestamp)) continue;
    const url = permalink(event, "https://github.com/" + name);
    if (!activities.has(url)) activities.set(url, {
      date: timestamp.toISOString().slice(0, 10),
      title: eventLabels[event.type] + " " + name.split("/")[1],
      url,
    });
  }
  const feed = {
    version: 1,
    publicActivity: [...activities.values()].slice(0, 20),
    professionalWeeks: [...new Set(weeks)].sort().reverse().slice(0, 20),
  };
  const out = resolve(output);
  const temporary = out + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(feed, null, 2) + "\n", { flag: "wx" });
    await rename(temporary, out);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
  console.log("Feed generated: " + feed.publicActivity.length + " public activities and " +
    feed.professionalWeeks.length + " reviewed weeks.");
}

try {
  await generate();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
