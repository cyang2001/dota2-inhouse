export const patches = ['7.41', '7.42'];
export const legacyPatchStart = '2026-03-25';
export const legacyPatchEnd = '2026-11-18';
export const mapSources = {
  '7.41': '/maps/dota-741.webp',
  '7.42': '/maps/dota-742-realistic.webp',
};

const fallbackMapSources = { '7.42': '/maps/dota-742.png' };
export const mapAssetPaths = [...Object.values(mapSources), ...Object.values(fallbackMapSources)];

export function loadMapImage(image, patch) {
  const fallback = fallbackMapSources[patch];
  if (fallback) image.addEventListener('error', () => { image.src = fallback; }, { once: true });
  image.src = mapSources[patch];
}

export function mapFamily(version) {
  const major = typeof version === 'string' && /^(\d+\.\d+)[a-z]?$/.exec(version)?.[1];
  return patches.includes(major) ? major : null;
}

export function recordedVersion(match) {
  if (match.patch != null) return mapFamily(match.patch) ? match.patch : null;
  // Legacy records were created before patch metadata was stored. Use the replay date only.
  return match.playedDate >= legacyPatchStart && match.playedDate < legacyPatchEnd ? '7.41' : null;
}

export function recordedPatch(match) {
  return mapFamily(recordedVersion(match));
}

export function patchMatches(matches, patch) {
  return patch ? matches.filter(match => recordedPatch(match) === patch) : matches;
}

export function patchKey(patch) {
  return `v${patch.replace('.', '')}`;
}
