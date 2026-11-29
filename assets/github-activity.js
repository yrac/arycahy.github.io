(() => {
  "use strict";

  const section = document.getElementById("github-activity");
  const list = document.getElementById("github-activity-list");
  const status = document.getElementById("github-activity-status");
  const feedUrl = new URL(section.dataset.feed || "activity.json", document.baseURI);
  const professionalLabel = "Professional engineering at Opsigo";
  const refreshInterval = 5 * 60 * 1000;
  const publicPath = /^\/yrac\/[\w.-]+(?:\/(?:pull|issues)\/\d+|\/commit\/[a-f0-9]{7,40}|\/releases(?:\/tag\/[\w.%-]+)?)?\/?$/i;

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }

  function publicUrl(value) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value);
      if (url.origin === "https://github.com" && !url.username && !url.password &&
          !url.search && !url.hash && publicPath.test(url.pathname)) return url.href;
    } catch {
      return null;
    }
    return null;
  }

  function entries(feed) {
    if (feed?.version !== 1 || !Array.isArray(feed.publicActivity) ||
        !Array.isArray(feed.professionalWeeks)) throw new Error("Unexpected activity feed");
    const rows = [];
    const seenUrls = new Set();
    for (const item of feed.publicActivity) {
      const url = publicUrl(item?.url);
      const title = typeof item?.title === "string" ? item.title.trim() : "";
      if (!url || !title || title.length > 140 || !validDate(item.date) || seenUrls.has(url)) continue;
      seenUrls.add(url);
      rows.push({ date: item.date, title, url });
    }
    for (const week of new Set(feed.professionalWeeks)) {
      if (validDate(week) && new Date(week + "T00:00:00Z").getUTCDay() === 1) {
        rows.push({ date: week, title: professionalLabel, url: null });
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  }

  async function refresh() {
    try {
      const response = await fetch(feedUrl, {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error("Activity feed unavailable");
      const rows = entries(await response.json());
      const fragment = document.createDocumentFragment();
      for (const row of rows) {
        const item = document.createElement("li");
        const meta = document.createElement("div");
        meta.className = "repo-meta";
        const date = document.createElement("time");
        date.dateTime = row.date;
        date.textContent = row.url ? row.date : "Week of " + row.date;
        meta.append(date);
        const heading = document.createElement("h3");
        if (row.url) {
          const link = document.createElement("a");
          link.href = row.url;
          link.textContent = row.title;
          heading.append(link);
        } else {
          heading.textContent = row.title;
        }
        item.append(meta, heading);
        fragment.append(item);
      }
      list.replaceChildren(fragment);
      status.textContent = rows.length ? "" : "No recent activity to show.";
    } catch {
      status.textContent = list.children.length
        ? "Could not refresh activity. Showing the last loaded entries."
        : "GitHub activity is temporarily unavailable.";
    }
  }

  void refresh();
  window.setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, refreshInterval);
})();
