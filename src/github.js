import { publishBlockers } from "./logic.js";

export const REPO = { owner: "jmnco", name: "final-exam-study", branch: "main" };

const TOKEN_KEY = "final-exam-study:github-token";

export function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function writeToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function hasToken() {
  return Boolean(readToken());
}

function pretty(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function contentFiles(working) {
  const blockers = publishBlockers(working);
  if (blockers.length) throw new Error(blockers[0]);
  const files = [];
  const index = {
    classes: working.index.classes.map((entry) => ({
      id: entry.id,
      file: entry.file,
      name: entry.name,
    })),
  };
  files.push({ path: "data/index.json", text: pretty(index) });
  for (const entry of working.index.classes) {
    files.push({
      path: `data/classes/${entry.file}`,
      text: pretty(working.classes[entry.id]),
    });
  }
  return files;
}

export function deletionPaths(remoteNames, files) {
  const keep = new Set(files.map((file) => file.path));
  return (remoteNames || [])
    .filter((name) => typeof name === "string" && /^[a-z0-9][a-z0-9-]*\.json$/.test(name))
    .map((name) => `data/classes/${name}`)
    .filter((path) => !keep.has(path));
}

export function treeEntries(files, deletePaths) {
  const entries = files.map((file) => ({
    path: file.path,
    mode: "100644",
    type: "blob",
    content: file.text,
  }));
  for (const path of deletePaths) {
    entries.push({ path, mode: "100644", type: "blob", sha: null });
  }
  return entries;
}

async function gh(token, path, options = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    method: options.method || "GET",
    body: options.body,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  if (!response.ok) {
    const message = body?.message || response.statusText || "GitHub request failed";
    throw new Error(`${response.status} ${message}`);
  }
  return body;
}

export async function checkToken(token) {
  const repo = await gh(token, `/repos/${REPO.owner}/${REPO.name}`);
  return {
    name: repo.full_name,
    push: Boolean(repo.permissions?.push),
    defaultBranch: repo.default_branch || REPO.branch,
  };
}

export async function publishContent({ token, working, message }) {
  const files = contentFiles(working);
  const branch = REPO.branch;
  const ref = await gh(token, `/repos/${REPO.owner}/${REPO.name}/git/ref/heads/${branch}`);
  const parentSha = ref.object.sha;
  const parent = await gh(token, `/repos/${REPO.owner}/${REPO.name}/git/commits/${parentSha}`);
  let remoteNames = [];
  try {
    const listing = await gh(
      token,
      `/repos/${REPO.owner}/${REPO.name}/contents/data/classes?ref=${encodeURIComponent(branch)}`,
    );
    if (Array.isArray(listing)) remoteNames = listing.map((item) => item.name);
  } catch (error) {
    if (!String(error.message).startsWith("404")) throw error;
  }
  const tree = await gh(token, `/repos/${REPO.owner}/${REPO.name}/git/trees`, {
    method: "POST",
    body: JSON.stringify({
      base_tree: parent.tree.sha,
      tree: treeEntries(files, deletionPaths(remoteNames, files)),
    }),
  });
  const commit = await gh(token, `/repos/${REPO.owner}/${REPO.name}/git/commits`, {
    method: "POST",
    body: JSON.stringify({
      message: message?.trim() || "Update study content from Edit mode",
      tree: tree.sha,
      parents: [parentSha],
    }),
  });
  await gh(token, `/repos/${REPO.owner}/${REPO.name}/git/refs/heads/${branch}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: commit.sha }),
  });
  return { sha: commit.sha, url: commit.html_url };
}
