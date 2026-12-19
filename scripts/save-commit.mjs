// Saves the files of a check as one commit. If the repo moved on while the check ran:
// - only website code changed -> the same files are put on top of the newer version and saved
// - saved data changed (another check got in first) -> { conflict: true }, nothing is overwritten
export async function saveCommit(gh, branch, { head, tree, message, dataDir = 'public/data/', tries = 4 }) {
  const first = head;
  for (let i = 0; i < tries; i++) {
    const baseTree = (await gh(`git/commits/${head}`)).tree.sha;
    const newTree = await gh('git/trees', { method: 'POST', body: { base_tree: baseTree, tree } });
    const commit = await gh('git/commits', { method: 'POST', body: { message, tree: newTree.sha, parents: [head] } });
    try {
      await gh(`git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
      return { sha: commit.sha, rebased: head !== first };
    } catch (e) { if (e.status !== 422) throw e; }
    const now = (await gh(`git/ref/heads/${branch}`)).object.sha;
    const diff = await gh(`compare/${first}...${now}`);
    // the list stops at 300 files: then it is not known what changed, so nothing is saved over it
    if (diff.status !== 'ahead' || !diff.files || diff.files.length >= 300 || diff.files.some((f) => f.filename.startsWith(dataDir) || f.previous_filename?.startsWith(dataDir))) return { conflict: true };
    head = now;
  }
  return { conflict: true };
}
