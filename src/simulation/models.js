import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const AI_BODY_PALETTE = [
  0x7dd3fc, // sky blue scooter
  0xfca5a5, // coral scooter
  0x86efac, // mint scooter
  0xfde047, // pastel yellow scooter
  0xc4b5fd, // lavender scooter
  0xe2e8f0, // silver scooter
];

const AI_JACKET_PALETTE = [
  0x334155,
  0x1e3a8a,
  0x991b1b,
  0x065f46,
  0x6b21a8,
  0x92400e,
];

function enableShadows(root, cast = true, receive = true) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

export async function loadAllModels(onProgress) {
  const loader = new GLTFLoader();
  const files = {
    env: './models/parking_env.glb',
    scooter: './models/scooter_rider.glb',
    barrier: './models/barrier_gate.glb',
    kiosk: './models/scanner_kiosk.glb',
  };

  const keys = Object.keys(files);
  const progressMap = {};
  keys.forEach((k) => (progressMap[k] = 0));

  const updateTotal = () => {
    const sum = keys.reduce((acc, k) => acc + progressMap[k], 0);
    if (onProgress) onProgress(Math.round((sum / keys.length) * 100));
  };

  const loadOne = (key, url) =>
    new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          progressMap[key] = 1;
          updateTotal();
          resolve(gltf.scene);
        },
        (evt) => {
          if (evt.total > 0) {
            progressMap[key] = Math.min(1, evt.loaded / evt.total);
            updateTotal();
          }
        },
        reject
      );
    });

  const [env, scooter, barrier, kiosk] = await Promise.all([
    loadOne('env', files.env),
    loadOne('scooter', files.scooter),
    loadOne('barrier', files.barrier),
    loadOne('kiosk', files.kiosk),
  ]);

  enableShadows(env, true, true);
  // Make asphalt & ground not cast self-shadow artifacts, and hide old road_txt meshes
  env.traverse((obj) => {
    if (obj.isMesh) {
      if (
        obj.name.includes('ground') ||
        obj.name.includes('asphalt') ||
        obj.name.includes('floor') ||
        obj.name.includes('line') ||
        obj.name.includes('arrow') ||
        obj.name.includes('rfid_zone') ||
        obj.name.includes('stop_line') ||
        obj.name.includes('bay_line')
      ) {
        obj.castShadow = false;
        obj.receiveShadow = true;
      }
      if (obj.name.startsWith('road_txt_rfid') || obj.name.startsWith('road_txt_qr')) {
        obj.visible = false;
      }
    }
  });

  // Add crisp Vietnamese road markings ("QUÉT THẺ NHANH" & "THỦ CÔNG")
  function createRoadDecal(text, colorHex, x, z) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.font = '900 50px Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colorHex;
    ctx.fillText(text, c.width / 2, c.height / 2);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.94), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.016, z);
    env.add(mesh);
  }

  createRoadDecal('QUÉT THẺ NHANH', '#22c55e', -1.95, 11.8);
  createRoadDecal('THỦ CÔNG', '#3b82f6', 1.95, 11.8);

  return { env, scooter, barrier, kiosk };
}

/**
 * Wraps a cloned scooter_rider.glb in a hierarchy with leanGroup + wheel references.
 */
export function createScooterInstance(baseModel, isAI = false, variantIndex = 0) {
  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const model = baseModel.clone(true);

  if (isAI) {
    const bodyCol = AI_BODY_PALETTE[variantIndex % AI_BODY_PALETTE.length];
    const jacketCol = AI_JACKET_PALETTE[variantIndex % AI_JACKET_PALETTE.length];
    model.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => {
        const cm = m.clone();
        if (cm.name === 'CreamBody') cm.color.setHex(bodyCol);
        if (cm.name === 'JacketBeige') cm.color.setHex(jacketCol);
        return cm;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });
  }

  enableShadows(model, true, true);
  leanGroup.add(model);
  root.add(leanGroup);

  const wheelFront = model.getObjectByName('wheel_front');
  const wheelRear = model.getObjectByName('wheel_rear');

  // Interactive right arm + card/phone prop for manual swipe animation on Player
  let swipePivot = null;
  let swipeCardMesh = null;
  if (!isAI) {
    swipePivot = new THREE.Group();
    // Shoulder right position in Three.js space (Blender X=+0.18, Y=-0.12, Z=1.24 -> Three X=+0.18, Y=1.24, Z=+0.12)
    swipePivot.position.set(0.18, 1.24, 0.12);

    const armGeo = new THREE.CylinderGeometry(0.044, 0.038, 0.44, 10);
    armGeo.rotateX(Math.PI / 2);
    armGeo.translate(0, 0, -0.22);
    const armMat = new THREE.MeshStandardMaterial({ color: 0xd4bb94, roughness: 0.7 });
    const armMesh = new THREE.Mesh(armGeo, armMat);
    armMesh.castShadow = true;
    swipePivot.add(armMesh);

    const handGeo = new THREE.SphereGeometry(0.04, 10, 8);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xf2c2a1, roughness: 0.6 });
    const handMesh = new THREE.Mesh(handGeo, handMat);
    handMesh.position.set(0, 0, -0.45);
    swipePivot.add(handMesh);

    const cardGeo = new THREE.BoxGeometry(0.11, 0.17, 0.018);
    const cardMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    });
    swipeCardMesh = new THREE.Mesh(cardGeo, cardMat);
    swipeCardMesh.position.set(0, 0.04, -0.52);
    swipePivot.add(swipeCardMesh);

    swipePivot.visible = false;
    leanGroup.add(swipePivot);
  }

  return {
    root,
    leanGroup,
    wheelFront,
    wheelRear,
    swipePivot,
    swipeCardMesh,
  };
}

/**
 * Creates an interactive barrier gate from barrier_gate.glb
 */
export function createBarrierInstance(baseModel) {
  const model = baseModel.clone(true);
  enableShadows(model, true, true);
  const arm = model.getObjectByName('barrier_arm');
  let openRatio = 0; // 0 = closed, 1 = open 90 deg

  return {
    root: model,
    arm,
    get openRatio() {
      return openRatio;
    },
    setTargetOpen(isOpen, dt) {
      const target = isOpen ? 1 : 0;
      const speed = isOpen ? 5.8 : 3.4;
      openRatio += (target - openRatio) * Math.min(1, dt * speed);
      if (Math.abs(target - openRatio) < 0.005) openRatio = target;
      if (arm) {
        arm.rotation.z = openRatio * (Math.PI * 0.48);
      }
    },
    forceRatio(val) {
      openRatio = val;
      if (arm) {
        arm.rotation.z = openRatio * (Math.PI * 0.48);
      }
    },
  };
}

/**
 * Creates a scanner kiosk instance with independent screen material & lane signage
 */
export function createKioskInstance(baseModel, laneType /* 'rfid' | 'qr' */) {
  const model = baseModel.clone(true);
  enableShadows(model, true, true);

  const screenMesh = model.getObjectByName('screen_mesh');
  let screenMat = null;
  if (screenMesh && screenMesh.material) {
    screenMat = screenMesh.material.clone();
    screenMesh.material = screenMat;
  }

  const signRfid = model.getObjectByName('sign_rfid');
  const signQr = model.getObjectByName('sign_qr');

  function attachSignPlate(parentObj, text, bgHex) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 14;
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 46px Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width / 2, c.height / 2);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plateMat = new THREE.MeshBasicMaterial({ map: tex });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.28), plateMat);
    const yCenter = laneType === 'rfid' ? 2.15 : 1.76;
    // Front & back plates so visible from both sides
    const front = plate;
    front.position.set(0, yCenter, 0.088);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.28), plateMat);
    back.position.set(0, yCenter, 0.012);
    back.rotation.y = Math.PI;
    parentObj.add(front, back);
  }

  if (laneType === 'rfid') {
    if (signRfid) {
      signRfid.visible = true;
      attachSignPlate(signRfid, 'QUÉT THẺ NHANH', '#15803d');
      signRfid.position.y -= 0.18;
    }
    if (signQr) signQr.visible = false;
  } else {
    if (signRfid) signRfid.visible = false;
    if (signQr) {
      signQr.visible = true;
      attachSignPlate(signQr, 'THỦ CÔNG', '#1d4ed8');
      signQr.position.y += 0.18;
    }
  }

  const setScreenState = (state) => {
    if (!screenMat) return;
    if (state === 'ready_rfid') {
      screenMat.color.setHex(0x0ea5e9);
      screenMat.emissive.setHex(0x0284c7);
      screenMat.emissiveIntensity = 1.2;
    } else if (state === 'rfid_success') {
      screenMat.color.setHex(0x22c55e);
      screenMat.emissive.setHex(0x16a34a);
      screenMat.emissiveIntensity = 3.0;
    } else if (state === 'scanning') {
      screenMat.color.setHex(0xfacc15);
      screenMat.emissive.setHex(0xeab308);
      screenMat.emissiveIntensity = 2.4;
    } else if (state === 'error') {
      screenMat.color.setHex(0xef4444);
      screenMat.emissive.setHex(0xdc2626);
      screenMat.emissiveIntensity = 2.8;
    } else {
      screenMat.color.setHex(0x38bdf8);
      screenMat.emissive.setHex(0x0284c7);
      screenMat.emissiveIntensity = 1.2;
    }
  };

  return {
    root: model,
    screenMesh,
    signRfid,
    signQr,
    setScreenState,
  };
}

/**
 * Creates a stylized low-poly Security Attendant in blue uniform + kepi cap
 * with separated right arm (`arm_ticket`, origin at right shoulder) holding a paper ticket,
 * standing next to a small guard booth / ticket desk.
 */
export function createAttendantInstance() {
  const root = new THREE.Group();

  const matBlueUniform = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 });
  const matDarkBlue = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 });
  const matPants = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const matShoe = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xf2c2a1, roughness: 0.6 });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.7 });
  const matTicket = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.25,
    roughness: 0.5,
  });

  // Character group standing at local (0, 0, 0), facing -X (toward the road lane)
  const person = new THREE.Group();
  person.rotation.y = -Math.PI / 2;

  // Shoes & Legs
  [-0.1, 0.1].forEach((lx) => {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.2), matShoe);
    shoe.position.set(lx, 0.04, 0.03);
    shoe.castShadow = true;
    person.add(shoe);

    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.058, 0.76, 10), matPants);
    leg.position.set(lx, 0.44, 0);
    leg.castShadow = true;
    person.add(leg);
  });

  // Torso (Blue uniform shirt) + Belt
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.22), matBlueUniform);
  torso.position.set(0, 1.08, 0);
  torso.castShadow = true;
  person.add(torso);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.06, 0.23), matShoe);
  belt.position.set(0, 0.84, 0);
  person.add(belt);

  // Epaulettes (shoulder tabs)
  [-0.15, 0.15].forEach((sx) => {
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.12), matDarkBlue);
    tab.position.set(sx, 1.35, 0);
    person.add(tab);
  });

  // Left arm (relaxed at side, holding spare ticket pad)
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.48, 10), matBlueUniform);
  leftArm.position.set(-0.24, 1.08, 0.02);
  leftArm.rotation.z = 0.08;
  leftArm.castShadow = true;
  person.add(leftArm);

  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), matSkin);
  leftHand.position.set(-0.26, 0.84, 0.04);
  person.add(leftHand);

  // Right arm (`arm_ticket`) with Origin EXACTLY at right shoulder (0.24, 1.30, 0)
  const armTicket = new THREE.Group();
  armTicket.name = 'arm_ticket';
  armTicket.position.set(0.24, 1.30, 0.0);

  const rSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.48, 10), matBlueUniform);
  rSleeve.position.set(0, -0.24, 0);
  rSleeve.castShadow = true;
  armTicket.add(rSleeve);

  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), matSkin);
  rHand.position.set(0, -0.49, 0);
  armTicket.add(rHand);

  const ticketMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.012), matTicket);
  ticketMesh.position.set(0, -0.53, 0.06);
  ticketMesh.rotation.x = 0.4;
  armTicket.add(ticketMesh);

  person.add(armTicket);

  // Neck, Head & Kepi Cap
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.1, 10), matSkin);
  neck.position.set(0, 1.38, 0);
  person.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), matSkin);
  head.position.set(0, 1.50, 0);
  head.castShadow = true;
  person.add(head);

  // Kepi cap crown + brim + gold badge
  const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.128, 0.09, 14), matDarkBlue);
  capCrown.position.set(0, 1.61, -0.01);
  capCrown.rotation.x = -0.12;
  capCrown.castShadow = true;
  person.add(capCrown);

  const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.03, 14), matShoe);
  capBand.position.set(0, 1.57, 0);
  person.add(capBand);

  const capVisor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.018, 0.11), matShoe);
  capVisor.position.set(0, 1.56, 0.12);
  capVisor.rotation.x = 0.2;
  person.add(capVisor);

  const badge = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), matGold);
  badge.position.set(0, 1.60, 0.13);
  person.add(badge);

  root.add(person);

  // Small Guard Booth / Ticket Desk next to attendant
  const desk = new THREE.Group();
  desk.position.set(0.55, 0, -0.2);

  const deskBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.95, 1.15),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
  );
  deskBase.position.y = 0.475;
  deskBase.castShadow = true;
  deskBase.receiveShadow = true;
  desk.add(deskBase);

  const deskTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.08, 1.25),
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.5 })
  );
  deskTop.position.y = 0.98;
  deskTop.castShadow = true;
  desk.add(deskTop);

  // Pole + small umbrella/canopy over attendant
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 2.35, 10),
    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5, roughness: 0.4 })
  );
  pole.position.set(0.2, 1.18, 0.4);
  pole.castShadow = true;
  desk.add(pole);

  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 0.35, 6),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.6 })
  );
  canopy.position.set(-0.1, 2.38, 0.25);
  canopy.castShadow = true;
  desk.add(canopy);

  root.add(desk);

  let animTime = 0;

  return {
    root,
    armTicket,
    setHandingTicket(active, dt) {
      if (active) {
        animTime += dt;
        // Smooth reaching forward + slight up/down handoff gesture
        const reach = Math.min(1, animTime * 3.0);
        const wave = Math.sin(animTime * 4.5) * 0.14;
        armTicket.rotation.x = -reach * 1.18 + wave;
        armTicket.rotation.z = reach * 0.22;
      } else {
        animTime = 0;
        armTicket.rotation.x += (0 - armTicket.rotation.x) * Math.min(1, dt * 6.0);
        armTicket.rotation.z += (0 - armTicket.rotation.z) * Math.min(1, dt * 6.0);
      }
    },
  };
}
