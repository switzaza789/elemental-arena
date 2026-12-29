import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sanitizeRetargetedClip } from '../HeroModelViewer';

function makeTracks(): THREE.KeyframeTrack[] {
  return [
    new THREE.QuaternionKeyframeTrack('mixamorig:Hips.quaternion', [0], [0, 0, 0, 1]),
    new THREE.VectorKeyframeTrack('mixamorig:Hips.position', [0], [0, 1, 0]),
    new THREE.VectorKeyframeTrack('mixamorig:Hips.scale', [0], [1, 1, 1]),
    new THREE.QuaternionKeyframeTrack('mixamorig:LeftArm.quaternion', [0], [0, 0, 0, 1]),
    new THREE.VectorKeyframeTrack('mixamorig:LeftArm.position', [0], [0.2, 0, 0]),
    new THREE.VectorKeyframeTrack('mixamorig:LeftArm.scale', [0], [1.1, 1.1, 1.1]),
  ];
}

describe('sanitizeRetargetedClip', () => {
  it('keeps only quaternion tracks for Idle and drops position/scale', () => {
    const raw = new THREE.AnimationClip('Idle', 1, makeTracks());
    const clean = sanitizeRetargetedClip(raw);

    expect(clean.tracks.map((t) => t.name)).toEqual([
      'mixamorig:Hips.quaternion',
      'mixamorig:LeftArm.quaternion',
    ]);
  });

  it('keeps hips position for Defeat while dropping other position and all scale tracks', () => {
    const raw = new THREE.AnimationClip('Defeat', 1, makeTracks());
    const clean = sanitizeRetargetedClip(raw);

    expect(clean.tracks.map((t) => t.name)).toEqual([
      'mixamorig:Hips.quaternion',
      'mixamorig:Hips.position',
      'mixamorig:LeftArm.quaternion',
    ]);
  });

  it('does not mutate the original AnimationClip', () => {
    const raw = new THREE.AnimationClip('Idle', 1, makeTracks());
    const origCount = raw.tracks.length;
    sanitizeRetargetedClip(raw);

    expect(raw.tracks.length).toBe(origCount);
  });
});
