import * as THREE from 'three';

export interface BaymaxRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  eyesGroup: THREE.Group;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
}

/**
 * Half-body (waist-up) 3D Baymax model adapted from the user's portfolio rig.
 * Legs are omitted so Baymax frames cleanly as a healthcare companion bust.
 */
export function createBaymaxModel(armored = false): BaymaxRig {
  const vinylMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xffffff),
  });

  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.15,
    metalness: 0.1,
  });

  const portMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
  });

  const armorMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    roughness: 0.22,
    metalness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.15,
  });

  const armorCobaltMat = new THREE.MeshPhysicalMaterial({
    color: 0x4f46e5,
    roughness: 0.28,
    metalness: 0.25,
    clearcoat: 0.7,
  });

  const armorDarkMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e1b4b,
    roughness: 0.35,
    metalness: 0.45,
    clearcoat: 0.4,
  });

  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0.88,
  });

  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.95,
  });

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 0.65,
  });

  const bodyMat = armored ? armorMat : vinylMat;
  const gloveMat = armored ? armorDarkMat : vinylMat;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 1. Torso (upper-half / waist-up framing)
  const torsoCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.001, -1.46),
    new THREE.Vector2(0.68, -1.4),
    new THREE.Vector2(1.08, -1.12),
    new THREE.Vector2(1.2, -0.72),
    new THREE.Vector2(1.13, -0.18),
    new THREE.Vector2(0.98, 0.36),
    new THREE.Vector2(0.84, 0.76),
    new THREE.Vector2(0.56, 1.06),
    new THREE.Vector2(0.001, 1.18),
  ]);
  const torsoGeo = new THREE.LatheGeometry(torsoCurve.getPoints(64), 64);
  torsoGeo.computeVertexNormals();
  const torso = new THREE.Mesh(torsoGeo, bodyMat);
  torso.scale.set(1.0, 1.0, 0.94);
  bodyGroup.add(torso);

  // 2. Torso Armor + Jetpack + Wings + Flames (optional armored mode)
  const torsoArmorGroup = new THREE.Group();
  torsoArmorGroup.visible = armored;
  bodyGroup.add(torsoArmorGroup);

  const bellyCurve = new THREE.SplineCurve([
    new THREE.Vector2(1.13, -0.82),
    new THREE.Vector2(1.22, -0.58),
    new THREE.Vector2(1.16, -0.18),
    new THREE.Vector2(1.03, 0.24),
  ]);
  const bellyArmorGeo = new THREE.LatheGeometry(bellyCurve.getPoints(24), 56);
  bellyArmorGeo.computeVertexNormals();
  const bellyArmor = new THREE.Mesh(bellyArmorGeo, armorCobaltMat);
  bellyArmor.scale.set(1.045, 1.0, 0.985);
  torsoArmorGroup.add(bellyArmor);

  const beltArmor = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 12, 48), armorDarkMat);
  beltArmor.rotation.x = Math.PI / 2;
  beltArmor.position.set(0, -0.82, 0);
  beltArmor.scale.set(1.03, 0.97, 1.0);
  torsoArmorGroup.add(beltArmor);

  const chestTrim = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.045, 12, 48), armorDarkMat);
  chestTrim.rotation.x = Math.PI / 2;
  chestTrim.position.set(0, 0.24, 0);
  chestTrim.scale.set(1.03, 0.97, 1.0);
  torsoArmorGroup.add(chestTrim);

  const jetpackBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 0.42), armorMat);
  jetpackBody.position.set(0, 0.38, -0.96);
  torsoArmorGroup.add(jetpackBody);

  const wingGeo = new THREE.BoxGeometry(1.35, 0.46, 0.08);
  const leftWing = new THREE.Mesh(wingGeo, armorMat);
  leftWing.position.set(-0.98, 0.56, -1.04);
  leftWing.rotation.set(0, 0.18, 0.26);
  const rightWing = new THREE.Mesh(wingGeo, armorMat);
  rightWing.position.set(0.98, 0.56, -1.04);
  rightWing.rotation.set(0, -0.18, -0.26);
  torsoArmorGroup.add(leftWing, rightWing);

  const flameOuterGeo = new THREE.ConeGeometry(0.2, 0.95, 18);
  const flameCoreGeo = new THREE.ConeGeometry(0.11, 0.65, 16);
  const createJetFlame = (x: number, y: number, z: number, rx = Math.PI) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.x = rx;
    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    outer.position.y = 0.45;
    const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    core.position.y = 0.32;
    g.add(outer, core);
    return g;
  };

  const backNozzleL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.22, 20), armorDarkMat);
  backNozzleL.position.set(-0.26, -0.05, -1.05);
  backNozzleL.rotation.x = -0.35;
  const backNozzleR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.22, 20), armorDarkMat);
  backNozzleR.position.set(0.26, -0.05, -1.05);
  backNozzleR.rotation.x = -0.35;
  torsoArmorGroup.add(
    backNozzleL,
    backNozzleR,
    createJetFlame(-0.26, -0.12, -1.1, Math.PI - 0.35),
    createJetFlame(0.26, -0.12, -1.1, Math.PI - 0.35)
  );

  // 3. Chest Health Port
  const portGroup = new THREE.Group();
  portGroup.position.set(0.38, 0.64, 0.75);
  portGroup.rotation.order = 'YXZ';
  portGroup.rotation.set(-0.38, 0.45, 0);
  bodyGroup.add(portGroup);

  const portRing = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.035, 32), portMat);
  portRing.rotation.x = Math.PI / 2;
  portRing.position.set(0, 0, 0.018);
  const portLed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.036, 0.025), ledMat);
  portLed.position.set(0, 0, 0.036);
  portGroup.add(portRing, portLed);

  // 4. Infused Arms & Hands (Legs omitted for half-body framing)
  const armCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.001, -0.78),
    new THREE.Vector2(0.24, -0.72),
    new THREE.Vector2(0.32, -0.45),
    new THREE.Vector2(0.3, -0.05),
    new THREE.Vector2(0.27, 0.42),
    new THREE.Vector2(0.24, 0.76),
    new THREE.Vector2(0.001, 0.88),
  ]);
  const armGeo = new THREE.LatheGeometry(armCurve.getPoints(40), 44);
  armGeo.computeVertexNormals();

  // Left Arm + 3 Curved Fingers + Thumb
  const leftArmGroup = new THREE.Group();
  leftArmGroup.position.set(-0.58, 0.78, 0.02);
  bodyGroup.add(leftArmGroup);

  const leftArmMesh = new THREE.Mesh(armGeo, bodyMat);
  leftArmMesh.position.set(-0.26, -0.6, 0.02);
  leftArmMesh.rotation.z = -0.26;
  const leftShoulderArmor = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 20), armorMat);
  leftShoulderArmor.position.set(-0.22, -0.02, 0.02);
  leftShoulderArmor.scale.set(1.18, 0.78, 1.08);
  leftShoulderArmor.visible = armored;
  const leftGauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.35, 0.62, 24), armorMat);
  leftGauntlet.position.set(-0.36, -0.88, 0.03);
  leftGauntlet.rotation.z = -0.26;
  leftGauntlet.visible = armored;
  leftArmGroup.add(leftArmMesh, leftShoulderArmor, leftGauntlet);

  const leftFistGroup = new THREE.Group();
  leftFistGroup.position.set(-0.46, -1.28, 0.04);
  leftArmGroup.add(leftFistGroup);
  leftFistGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.21, 22, 22), gloveMat));
  for (let i = -1; i <= 1; i += 1) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.1, 10, 14), gloveMat);
    finger.position.set(i * 0.075 - 0.02, -0.15, 0.08);
    finger.rotation.set(0.35, 0, -0.18);
    leftFistGroup.add(finger);
  }
  const leftThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.1, 10, 14), gloveMat);
  leftThumb.position.set(0.14, -0.11, 0.07);
  leftThumb.rotation.set(0.22, 0, 0.38);
  leftFistGroup.add(leftThumb);

  // Right Arm + Fist
  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(0.58, 0.78, 0.02);
  bodyGroup.add(rightArmGroup);

  const rightArmMesh = new THREE.Mesh(armGeo, bodyMat);
  rightArmMesh.position.set(0.26, -0.6, 0.02);
  rightArmMesh.rotation.z = 0.26;
  const rightShoulderArmor = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 20), armorMat);
  rightShoulderArmor.position.set(0.22, -0.02, 0.02);
  rightShoulderArmor.scale.set(1.18, 0.78, 1.08);
  rightShoulderArmor.visible = armored;
  const rightGauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.35, 0.62, 24), armorMat);
  rightGauntlet.position.set(0.36, -0.88, 0.03);
  rightGauntlet.rotation.z = 0.26;
  rightGauntlet.visible = armored;
  rightArmGroup.add(rightArmMesh, rightShoulderArmor, rightGauntlet);

  const rightFistGroup = new THREE.Group();
  rightFistGroup.position.set(0.46, -1.28, 0.04);
  rightArmGroup.add(rightFistGroup);
  rightFistGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 22, 22), gloveMat));
  for (let i = -1.5; i <= 1.5; i += 1) {
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 14), gloveMat);
    knuckle.position.set(i * 0.085, -0.1, 0.15);
    rightFistGroup.add(knuckle);
  }
  const rightThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.12, 10, 14), gloveMat);
  rightThumb.position.set(-0.14, -0.12, 0.06);
  rightThumb.rotation.z = -0.35;
  rightFistGroup.add(rightThumb);

  // 5. Head + Helmet Visor + Ear Pods + Eyes
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.44, 0.04);
  bodyGroup.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.48, 48, 40), bodyMat);
  headMesh.scale.set(1.32, 0.92, 1.05);
  headGroup.add(headMesh);

  const helmetVisor = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.36, 16, 24), vinylMat);
  helmetVisor.rotation.z = Math.PI / 2;
  helmetVisor.scale.set(1, 1, 0.52);
  helmetVisor.position.set(0, 0.02, 0.47);
  helmetVisor.visible = armored;
  headGroup.add(helmetVisor);

  const earPodL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), armorDarkMat);
  earPodL.rotation.z = Math.PI / 2;
  earPodL.position.set(-0.62, 0, 0);
  earPodL.visible = armored;

  const earPodR = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), armorDarkMat);
  earPodR.rotation.z = Math.PI / 2;
  earPodR.position.set(0.62, 0, 0);
  earPodR.visible = armored;
  headGroup.add(earPodL, earPodR);

  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, 0.02, 0.51);
  headGroup.add(eyesGroup);

  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 18), eyeMat);
  leftEye.position.set(-0.22, 0, 0);
  leftEye.scale.set(1, 1, 0.6);

  const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 18), eyeMat);
  rightEye.position.set(0.22, 0, 0);
  rightEye.scale.set(1, 1, 0.6);

  const eyeBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 12), eyeMat);
  eyeBridge.rotation.z = Math.PI / 2;
  eyesGroup.add(leftEye, rightEye, eyeBridge);

  return {
    root,
    bodyGroup,
    headGroup,
    eyesGroup,
    leftEye,
    rightEye,
    leftArmGroup,
    rightArmGroup,
    ledMat,
  };
}
