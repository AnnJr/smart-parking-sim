import * as THREE from 'three';
import { createSensorFieldMaterial } from './shaders.js';

/**
 * Manages 3D visual effects: GLSL RFID radar field, expanding wave rings,
 * QR/Ticket scanning laser, glowing Parking Bay target, and Lane-1 closure cones.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.waves = [];

    // 1. GLSL Shader RFID sensor ground field (Lane 1: X=-1.95, Z in [1.0, 5.5])
    const zoneGeo = new THREE.PlaneGeometry(2.75, 4.4);
    this.rfidFieldMat = createSensorFieldMaterial(0x22c55e, 1.8);
    this.rfidZonePlane = new THREE.Mesh(zoneGeo, this.rfidFieldMat);
    this.rfidZonePlane.rotation.x = -Math.PI / 2;
    this.rfidZonePlane.position.set(-1.95, 0.018, 3.25);
    this.scene.add(this.rfidZonePlane);

    // 2. GLSL Shader Parking Bay Targets distributed across both left & right parking rows
    const bayGeo = new THREE.PlaneGeometry(3.8, 2.0);
    this.parkingBayMat = createSensorFieldMaterial(0x06b6d4, 1.3);
    this.parkingBayGroup = new THREE.Group();
    this.parkingBeacons = [];

    const spotCoords = [
      { x: -5.8, z: -12.8 },
      { x: -5.8, z: -17.2 },
      { x: -5.8, z: -21.6 },
      { x: 5.8, z: -12.8 },
      { x: 5.8, z: -17.2 },
      { x: 5.8, z: -21.6 },
    ];
    this.parkingSpots = spotCoords;

    const beaconGeo = new THREE.OctahedronGeometry(0.26, 0);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

    spotCoords.forEach((sp, idx) => {
      const plane = new THREE.Mesh(bayGeo, this.parkingBayMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(sp.x, 0.02, sp.z);
      this.parkingBayGroup.add(plane);

      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(sp.x, 1.75, sp.z);
      beacon.userData.phase = idx * 0.7;
      this.parkingBayGroup.add(beacon);
      this.parkingBeacons.push(beacon);
    });
    this.scene.add(this.parkingBayGroup);

    // 3. GLSL Shader Exit Gate Beacon / Zone (Lane 3 EXIT: X=+6.25, Z=-1.6)
    const exitZoneGeo = new THREE.PlaneGeometry(2.6, 2.4);
    this.exitZoneMat = createSensorFieldMaterial(0xf97316, 1.5);
    this.exitZonePlane = new THREE.Mesh(exitZoneGeo, this.exitZoneMat);
    this.exitZonePlane.rotation.x = -Math.PI / 2;
    this.exitZonePlane.position.set(6.25, 0.018, -1.7);
    this.exitZonePlane.visible = false;
    this.scene.add(this.exitZonePlane);

    // 4. QR Scan Laser Beam + Phone Prop
    this.qrScanGroup = new THREE.Group();
    const phoneGeo = new THREE.BoxGeometry(0.11, 0.2, 0.018);
    const phoneMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
    });
    this.phoneMesh = new THREE.Mesh(phoneGeo, phoneMat);
    this.qrScanGroup.add(this.phoneMesh);

    const beamGeo = new THREE.ConeGeometry(0.26, 1.6, 16, 1, true);
    beamGeo.translate(0, -0.8, 0);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.qrScanGroup.add(this.beamMesh);
    this.qrScanGroup.visible = false;
    this.scene.add(this.qrScanGroup);

    // 5. Lane Closure Cones (Lane 1 for Mode 2, Lane 2 for Mode 1)
    function buildLaneClosure(centerX) {
      const grp = new THREE.Group();
      const coneGeo = new THREE.ConeGeometry(0.22, 0.65, 12);
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
      const stripeGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.16, 12);
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
      [-1.05, 0.0, 1.05].forEach((dx) => {
        const cx = centerX + dx;
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(cx, 0.325, 14.5);
        cone.castShadow = true;
        const stripe = new THREE.Mesh(stripeGeo, stripeMat);
        stripe.position.set(cx, 0.38, 14.5);
        grp.add(cone, stripe);
      });
      const barGeo = new THREE.BoxGeometry(2.8, 0.14, 0.08);
      const barMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
      const blockBar = new THREE.Mesh(barGeo, barMat);
      blockBar.position.set(centerX, 0.52, 14.5);
      blockBar.castShadow = true;
      grp.add(blockBar);
      grp.visible = false;
      return grp;
    }

    this.closureLane1 = buildLaneClosure(-1.95);
    this.closureLane2 = buildLaneClosure(1.95);
    this.scene.add(this.closureLane1, this.closureLane2);
  }

  spawnRFIDWave(originPos, colorHex = 0x22c55e) {
    const ringGeo = new THREE.RingGeometry(0.2, 0.34, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(originPos);
    ring.position.y = 1.25;
    ring.rotation.y = Math.PI / 4;
    this.scene.add(ring);
    this.waves.push({ mesh: ring, age: 0, maxAge: 0.65 });
  }

  showQRScan(fromPos, targetPos, timeSec) {
    this.qrScanGroup.visible = true;
    this.qrScanGroup.position.copy(fromPos);
    this.qrScanGroup.position.y += 1.25;
    this.qrScanGroup.lookAt(targetPos.x, targetPos.y + 1.1, targetPos.z);
    this.beamMesh.material.opacity = 0.22 + 0.18 * Math.sin(timeSec * 16);
  }

  hideQRScan() {
    this.qrScanGroup.visible = false;
  }

  setMode(mode /* 'smart' | 'paper' | 'compare' | 'compare_exit' */) {
    this.rfidZonePlane.visible = mode !== 'paper';
    this.closureLane1.visible = mode === 'paper';
    this.closureLane2.visible = mode === 'smart';
  }

  setStage(stage /* 'enter' | 'park' | 'exit' | 'compare' */) {
    const showPark = stage === 'park' || stage === 'enter';
    this.parkingBayGroup.visible = showPark;
    this.exitZonePlane.visible = stage === 'exit';
  }

  update(dt, timeSec) {
    this.rfidFieldMat.uniforms.uTime.value = timeSec;
    this.parkingBayMat.uniforms.uTime.value = timeSec;
    this.exitZoneMat.uniforms.uTime.value = timeSec;

    if (this.parkingBayGroup.visible) {
      for (const b of this.parkingBeacons) {
        b.rotation.y = timeSec * 1.8 + b.userData.phase;
        b.position.y = 1.75 + Math.sin(timeSec * 3.0 + b.userData.phase) * 0.18;
      }
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.age += dt;
      const t = w.age / w.maxAge;
      if (t >= 1) {
        this.scene.remove(w.mesh);
        w.mesh.geometry.dispose();
        w.mesh.material.dispose();
        this.waves.splice(i, 1);
      } else {
        const s = 1 + t * 8.5;
        w.mesh.scale.set(s, s, s);
        w.mesh.material.opacity = 0.85 * (1 - t);
      }
    }
  }
}
