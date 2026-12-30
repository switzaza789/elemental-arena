import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { sfx } from '../audio/sfxEngine';
import {
  DEFAULT_HERO_EQUIPMENT,
  HERO_SKINS,
  WEAPON_CATALOG,
  type HeroEquipmentSelection,
} from '../data/equipment';
import type { ElementType, HeroId, PlayerId } from '../types/game';
import type { ArenaImpulseBus } from './ArenaVfx3D';
import { ElementalAuraShader } from './ElementalAuraShader';

export function sanitizeRetargetedClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cloned = clip.clone();
  const allowHipsPos = clip.name === 'Defeat';
  cloned.tracks = cloned.tracks.filter((track) => {
    if (track.name.endsWith('.quaternion')) return true;
    if (allowHipsPos && /hips\.position$/i.test(track.name)) return true;
    return false;
  });
  return cloned;
}

const ELEMENT_AURA_COLOR: Record<ElementType, { primary: string; secondary: string }> = {
  fire: { primary: '#ff5a1f', secondary: '#fbbf24' },
  water: { primary: '#38bdf8', secondary: '#a5f3fc' },
  earth: { primary: '#e0a43b', secondary: '#fde68a' },
  wind: { primary: '#10b981', secondary: '#86efac' },
  dark: { primary: '#9333ea', secondary: '#d8b4fe' },
};

const HERO_ELEMENT: Record<HeroId, ElementType> = {
  ignis: 'fire',
  marina: 'water',
  terra: 'earth',
  aero: 'wind',
  umbra: 'dark',
};

function SocketMeshAttachment({
  modelUrl,
  parentObject,
  mountRotation,
}: {
  modelUrl: string;
  parentObject: THREE.Object3D | null;
  mountRotation?: [number, number, number];
}) {
  // useGLTF(..., true) automatically enables Drei's Draco decoder for compressed Blender .glb files
  const { scene } = useGLTF(modelUrl, true);
  const cloned = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    if (mountRotation) {
      c.rotation.set(mountRotation[0], mountRotation[1], mountRotation[2]);
    }
    return c;
  }, [scene, mountRotation]);

  useEffect(() => {
    if (!parentObject) return;
    parentObject.add(cloned);
    return () => {
      parentObject.remove(cloned);
    };
  }, [parentObject, cloned]);

  return null;
}

export interface HeroModelViewerProps {
  heroId: HeroId;
  /** Optional direct Blender .glb override (e.g. "/models/ignis.glb") */
  modelUrl?: string;
  equipment?: HeroEquipmentSelection;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  forceShowcase?: boolean;
  isChargingSkill?: boolean;
  matchOutcome?: 'victory' | 'defeat' | null;
  ownerId?: PlayerId;
  impulseBus?: React.MutableRefObject<ArenaImpulseBus>;
  hidePedestal?: boolean;
  isTargetable?: boolean;
  isMobile?: boolean;
  onClick?: () => void;
  onHoverChange?: (hovering: boolean) => void;
}

function HeroModelViewerInner({
  heroId,
  modelUrl,
  equipment,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  forceShowcase = false,
  isChargingSkill = false,
  matchOutcome = null,
  ownerId,
  impulseBus,
  hidePedestal = false,
  isTargetable = false,
  isMobile = false,
  onClick,
  onHoverChange,
}: HeroModelViewerProps) {
  const activeSelection = equipment ?? DEFAULT_HERO_EQUIPMENT[heroId];
  const skin =
    HERO_SKINS[activeSelection.skinId] ?? HERO_SKINS[DEFAULT_HERO_EQUIPMENT[heroId].skinId];
  const weapon = activeSelection.weaponId ? WEAPON_CATALOG[activeSelection.weaponId] : null;
  const element = HERO_ELEMENT[heroId];

  const resolvedModelUrl = modelUrl ?? skin.bodyModelUrl;
  // Draco-enabled GLTF loader
  const { scene, animations } = useGLTF(resolvedModelUrl, true);

  const [hovered, setHovered] = useState(false);
  const showcaseActive = hovered || forceShowcase || isChargingSkill;

  const rootRef = useRef<THREE.Group>(null);
  const modelAnchorRef = useRef<THREE.Group>(null);
  const chargeRingRef = useRef<THREE.Mesh>(null);
  const powerProgress = useRef(0);
  const entranceProgressRef = useRef(0);
  const leaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    entranceProgressRef.current = 0;
    if (modelAnchorRef.current) {
      modelAnchorRef.current.position.y = -0.35;
      modelAnchorRef.current.scale.setScalar(0.86);
    }
  }, [heroId, resolvedModelUrl]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
    };
  }, []);

  const { clonedBody, flashableMaterials } = useMemo(() => {
    const c = cloneSkinned(scene);
    const hiddenAncestors = new Set<THREE.Object3D>();
    const mats: Array<{
      mat: THREE.MeshStandardMaterial;
      origEmissive: THREE.Color;
      origIntensity: number;
    }> = [];

    c.traverse((obj) => {
      if (hidePedestal && /^pedestal/i.test(obj.name)) {
        obj.visible = false;
        hiddenAncestors.add(obj);
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        let isHidden = !mesh.visible;
        let p = mesh.parent;
        while (p && !isHidden) {
          if (hiddenAncestors.has(p) || !p.visible) isHidden = true;
          p = p.parent;
        }
        mesh.castShadow = !isHidden;
        mesh.receiveShadow = !isHidden;

        // Clone per-instance materials so crimson hit-flash never bleeds across sibling heroes
        if (!isHidden && mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => {
              const clonedM = m.clone();
              if ('emissive' in clonedM) {
                const sm = clonedM as THREE.MeshStandardMaterial;
                mats.push({
                  mat: sm,
                  origEmissive: sm.emissive.clone(),
                  origIntensity: sm.emissiveIntensity,
                });
              }
              return clonedM;
            });
          } else {
            const clonedM = mesh.material.clone();
            mesh.material = clonedM;
            if ('emissive' in clonedM) {
              const sm = clonedM as THREE.MeshStandardMaterial;
              mats.push({
                mat: sm,
                origEmissive: sm.emissive.clone(),
                origIntensity: sm.emissiveIntensity,
              });
            }
          }
        }
      }
    });

    // When built-in pedestal disc is hidden, seat the hero's boots flush at local y = 0
    if (hidePedestal) {
      c.updateMatrixWorld(true);
      const box = new THREE.Box3();
      c.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.visible) {
          let ancestorVisible = true;
          let p = obj.parent;
          while (p) {
            if (!p.visible) {
              ancestorVisible = false;
              break;
            }
            p = p.parent;
          }
          if (ancestorVisible) {
            box.expandByObject(obj);
          }
        }
      });
      if (Number.isFinite(box.min.y)) {
        c.position.y = -box.min.y;
      }
    }
    return { clonedBody: c, flashableMaterials: mats };
  }, [scene, hidePedestal]);

  // Automatic 6-Clip Blender NLA Animation State Machine:
  // Create/dispose AnimationMixer inside useEffect so React 19 StrictMode remounts cleanly.
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Record<string, THREE.AnimationAction>>({});

  useEffect(() => {
    const m = new THREE.AnimationMixer(clonedBody);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of animations) {
      map[clip.name] = m.clipAction(sanitizeRetargetedClip(clip), clonedBody);
    }
    mixerRef.current = m;
    actionsRef.current = map;

    return () => {
      m.stopAllAction();
      m.uncacheRoot(clonedBody);
      mixerRef.current = null;
      actionsRef.current = {};
    };
  }, [clonedBody, animations]);

  // Dispose cloned per-instance body materials when unmounting to prevent GPU leaks
  useEffect(() => {
    return () => {
      flashableMaterials.forEach((entry) => entry.mat.dispose());
    };
  }, [flashableMaterials]);

  const clipNames = useMemo(() => new Set(animations.map((c) => c.name)), [animations]);
  const hasBakedIdle = clipNames.has('Idle');
  const hasBakedShowcase = clipNames.has('Showcase');
  const hitClipTriggeredRef = useRef(false);

  const desiredClipName = useMemo(() => {
    if (matchOutcome === 'defeat' && clipNames.has('Defeat')) return 'Defeat';
    if (matchOutcome === 'victory' && clipNames.has('Victory')) return 'Victory';
    if (isChargingSkill && clipNames.has('CastSkill')) return 'CastSkill';
    if ((hovered || forceShowcase) && clipNames.has('Showcase')) return 'Showcase';
    if (clipNames.has('Idle')) return 'Idle';
    return null;
  }, [matchOutcome, isChargingSkill, hovered, forceShowcase, clipNames]);

  useEffect(() => {
    const m = mixerRef.current;
    const map = actionsRef.current;
    if (!m || !desiredClipName) return;
    const nextAction = map[desiredClipName];
    if (!nextAction) return;

    Object.entries(map).forEach(([name, act]) => {
      if (act && name !== desiredClipName && name !== 'Hit') {
        act.fadeOut(0.2);
      }
    });

    nextAction.reset();
    if (desiredClipName === 'Defeat') {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = true;
    } else if (desiredClipName === 'CastSkill') {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = false;
    } else {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.clampWhenFinished = false;
    }
    nextAction.fadeIn(0.2).play();
    m.update(0);
  }, [clonedBody, animations, desiredClipName]);

  const parts = useMemo(() => {
    const findExact = (name: string): THREE.Object3D | null => {
      let match: THREE.Object3D | null = null;
      clonedBody.traverse((obj) => {
        if (!match && (obj.name === name || obj.name.startsWith(`${name}.`))) {
          match = obj;
        }
      });
      return match;
    };

    return {
      legs: findExact('legs_group'),
      torso: findExact('torso_group'),
      head: findExact('head_group'),
      armR: findExact('arm_r_group'),
      armL: findExact('arm_l_group'),
      cape: findExact('cape_group'),
      sockets: {
        socket_weapon_r: findExact('socket_weapon_r'),
        socket_weapon_l: findExact('socket_weapon_l'),
        socket_armor: findExact('socket_armor'),
      },
    };
  }, [clonedBody]);

  const restPose = useMemo(
    () => ({
      legsY: parts.legs?.position.y ?? 0.1,
      torsoY: parts.torso?.position.y ?? 0.96,
      torsoRotY: parts.torso?.rotation.y ?? 0,
      armRX: parts.armR?.rotation.x ?? 0,
      armRZ: parts.armR?.rotation.z ?? 0,
      armLX: parts.armL?.rotation.x ?? 0,
      armLZ: parts.armL?.rotation.z ?? 0,
      headX: parts.head?.rotation.x ?? 0,
      capeX: parts.cape?.rotation.x ?? 0,
    }),
    [parts]
  );

  // Fallback procedural idle & showcase motion when the .glb has no embedded Idle/Showcase clips
  useFrame(({ clock }, delta) => {
    mixerRef.current?.update(Math.min(delta, 0.05));
    const t = clock.elapsedTime;
    const targetPower = showcaseActive ? 1 : 0;
    powerProgress.current = THREE.MathUtils.lerp(
      powerProgress.current,
      targetPower,
      Math.min(1, delta * 6.5)
    );
    const p = powerProgress.current;

    if (modelAnchorRef.current) {
      const ep = Math.min(1, entranceProgressRef.current + delta / 0.55);
      entranceProgressRef.current = ep;
      const eased = 1 - Math.pow(1 - ep, 3);
      modelAnchorRef.current.position.y = -0.35 * (1 - eased);
      modelAnchorRef.current.scale.setScalar(0.86 + 0.14 * eased);
    }

    if (rootRef.current) {
      rootRef.current.scale.setScalar(scale * (1 + p * 0.025));

      // Zero-setState 3D Hero Hit Reaction read straight from impulseBus ref
      const bus = impulseBus?.current;
      const curHit = bus && ownerId ? bus.heroHitElapsed[ownerId] : -1;
      if (bus && ownerId && curHit >= 0) {
        // Trigger baked Blender "Hit" clip once on frame 0 without setState!
        if (!hitClipTriggeredRef.current) {
          hitClipTriggeredRef.current = true;
          const hitAct = actionsRef.current.Hit;
          if (hitAct && !matchOutcome) {
            hitAct.reset();
            hitAct.setLoop(THREE.LoopOnce, 1);
            hitAct.clampWhenFinished = false;
            hitAct.fadeIn(0.06).play();
          }
        }

        const he = curHit + Math.min(delta, 0.05);
        bus.heroHitElapsed[ownerId] = he;

        // 150ms crimson red emissive flash across all hero armor meshes
        const flashActive = he < 0.15;
        for (const entry of flashableMaterials) {
          if (flashActive) {
            entry.mat.emissive.set('#ff1a2b');
            entry.mat.emissiveIntensity = 2.6 * (1 - he / 0.15) + 0.5;
          } else {
            entry.mat.emissive.copy(entry.origEmissive);
            entry.mat.emissiveIntensity = entry.origIntensity;
          }
        }

        // 320ms physical flinch lean backward & snap back
        if (he < 0.32) {
          const recoil = Math.sin((he / 0.32) * Math.PI);
          rootRef.current.rotation.set(
            rotation[0] - recoil * 0.28,
            rotation[1],
            rotation[2] + Math.sin(he * 52) * 0.04 * (1 - he / 0.32)
          );
          rootRef.current.position.set(position[0], position[1], position[2] - recoil * 0.24);
        } else {
          rootRef.current.rotation.set(rotation[0], rotation[1], rotation[2]);
          rootRef.current.position.set(position[0], position[1], position[2]);
          bus.heroHitElapsed[ownerId] = -1;
          hitClipTriggeredRef.current = false;
        }
      }
    }

    if (chargeRingRef.current) {
      chargeRingRef.current.rotation.z = t * 3.8;
      const pulse = 1 + Math.sin(t * 14) * 0.08;
      chargeRingRef.current.scale.set(pulse, pulse, 1);
    }

    if ((showcaseActive && hasBakedShowcase) || (!showcaseActive && hasBakedIdle)) {
      return;
    }

    // Crouch-charge stance when casting Active Skill vs slight power lift on hover showcase
    const chargeCrouch = isChargingSkill ? -0.09 : 0;
    const powerLift = (isChargingSkill ? 0 : p * (0.05 + Math.sin(t * 4.2) * 0.012)) + chargeCrouch;
    const breathScale = 1 + Math.sin(t * 2.1) * 0.007;

    if (parts.legs) parts.legs.position.y = restPose.legsY + powerLift;
    if (parts.torso) {
      parts.torso.position.y = restPose.torsoY + powerLift;
      parts.torso.scale.y = breathScale;
      parts.torso.rotation.x = isChargingSkill ? 0.24 : 0;
      parts.torso.rotation.y = restPose.torsoRotY + p * 0.13;
    }

    if (parts.armR) {
      const idleSway = Math.sin(t * 1.8) * 0.022;
      parts.armR.rotation.x = restPose.armRX + idleSway + p * (element === 'earth' ? -0.18 : -0.24);
      parts.armR.rotation.z = restPose.armRZ + p * (element === 'wind' ? -0.14 : -0.08);
    }

    if (parts.armL) {
      const idleSway = Math.cos(t * 1.8) * 0.022;
      parts.armL.rotation.x = restPose.armLX + idleSway + p * (element === 'earth' ? -0.3 : -0.2);
      parts.armL.rotation.z = restPose.armLZ + p * (element === 'earth' ? 0.08 : 0.1);
    }

    if (parts.cape) {
      parts.cape.rotation.x =
        restPose.capeX + Math.sin(t * 2.4) * 0.035 + p * (0.2 + Math.sin(t * 7.5) * 0.05);
    }

    if (parts.head) {
      parts.head.rotation.x = restPose.headX - p * 0.04;
      parts.head.rotation.y = Math.sin(t * 1.0) * 0.035 - p * 0.07;
    }
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (!hovered) {
      setHovered(true);
      sfx.playPowerShowcase(element);
      onHoverChange?.(true);
    }
    document.body.style.cursor = isTargetable ? 'crosshair' : 'pointer';
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
    }
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      setHovered(false);
      onHoverChange?.(false);
      document.body.style.cursor = 'auto';
    }, 120);
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (onClick) onClick();
    else sfx.playPowerShowcase(element);
  };

  const auraColors = ELEMENT_AURA_COLOR[element];

  return (
    <group ref={rootRef} position={position} rotation={rotation} scale={scale}>
      {/* Static invisible cylinder hitbox decouples raycasting from animated limbs */}
      <mesh
        position={[0, 1.05, 0]}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <cylinderGeometry args={[0.78, 0.84, 2.25, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <group ref={modelAnchorRef}>
        <primitive object={clonedBody} />
      </group>

      {!modelUrl && skin.integratedArmorUrl && (
        <SocketMeshAttachment
          key={`armor_${skin.id}`}
          modelUrl={skin.integratedArmorUrl}
          parentObject={parts.sockets.socket_armor}
        />
      )}

      {!modelUrl && weapon && (
        <SocketMeshAttachment
          key={`weapon_main_${skin.id}_${weapon.id}`}
          modelUrl={weapon.modelUrl}
          parentObject={parts.sockets[weapon.socketName]}
          mountRotation={weapon.mountRotation}
        />
      )}

      {!modelUrl && weapon?.offhandSocketName && (
        <SocketMeshAttachment
          key={`weapon_off_${skin.id}_${weapon.id}`}
          modelUrl={weapon.modelUrl}
          parentObject={parts.sockets[weapon.offhandSocketName]}
          mountRotation={weapon.mountRotation}
        />
      )}

      <ElementalAuraShader
        element={element}
        intensity={showcaseActive ? 1 : 0}
        isMobile={isMobile}
        groundY={hidePedestal ? 0.018 : 0.135}
      />

      {isChargingSkill && (
        <mesh ref={chargeRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <torusGeometry args={[1.05, 0.055, 10, 32]} />
          <meshBasicMaterial
            color={auraColors.primary}
            transparent
            opacity={0.92}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}

      {isTargetable && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.14, 0]}>
          <ringGeometry args={[0.85, 1.08, 32]} />
          <meshBasicMaterial color="#f43f5e" transparent opacity={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

export const HeroModelViewer: React.FC<HeroModelViewerProps> = (props) => {
  return (
    <Suspense fallback={null}>
      <HeroModelViewerInner {...props} />
    </Suspense>
  );
};

// Preload default hero skins & weapons with Draco enabled
(['ignis', 'marina', 'terra', 'aero', 'umbra'] as HeroId[]).forEach((id) => {
  const def = DEFAULT_HERO_EQUIPMENT[id];
  const skin = HERO_SKINS[def.skinId];
  if (skin) {
    useGLTF.preload(skin.bodyModelUrl, true);
    if (skin.integratedArmorUrl) useGLTF.preload(skin.integratedArmorUrl, true);
  }
  if (def.weaponId && WEAPON_CATALOG[def.weaponId]) {
    useGLTF.preload(WEAPON_CATALOG[def.weaponId].modelUrl, true);
  }
});
